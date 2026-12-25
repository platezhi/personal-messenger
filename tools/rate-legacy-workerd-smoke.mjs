// Local-only mixed-version compatibility, real Workerd + D1; no remote traffic.
// Requires exact legacy revisions in local git object store and local Wrangler.
import assert from 'node:assert/strict';
import {execFileSync,spawnSync} from 'node:child_process';
import {existsSync,mkdtempSync,readdirSync,readFileSync,rmSync,mkdirSync} from 'node:fs';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {join} from 'node:path';
import {Miniflare,Log,LogLevel,convertV4MiniflareOptions} from 'miniflare';
const root=fileURLToPath(new URL('../',import.meta.url)),legacyRepo=process.env.RATE_LEGACY_REPO||root,tmp=mkdtempSync(join(root,'.rate-legacy-'));
const revisions={
 current:null,
 '1935':'2f80a8d572087a03eb0965a640741854c81340a9',
 '1922':'5ef45c435f3f80437b235c9334c0d2a9ce95fa40',
 '177':'2aa735331857cf3e78a2aef21980a626f413d5a3',
 '171':'90e01edf79e3d73258fd08069039ea360f2d9a8f'
};
const roots={current:root},nodes=new Map(),byOrigin=new Map(),wire=[],runtimeLogs=[];
let nseq=0,seq=0;
const id=()=> (++seq).toString(16).padStart(32,'0');
const keyHash=async bytes=>Buffer.from(await crypto.subtle.digest('SHA-256',bytes)).toString('hex');
function parse(sql){
 const p=spawnSync('python',['-c',"import sqlite3,sys,json\na=[];buf=''\nfor line in sys.stdin:\n buf+=line\n if sqlite3.complete_statement(buf):a.append(buf);buf=''\nif buf.strip() and not all(x.strip().startswith('--') for x in buf.splitlines() if x.strip()):raise Exception('incomplete migration')\nprint(json.dumps(a))"],{input:sql,encoding:'utf8'});assert.equal(p.status,0,p.stderr);return JSON.parse(p.stdout);
}
const bindings={LOGIN_FAILURE_RATE:12,FED_SOURCE_RATE:180,FED_CONTACT_RATE:40,FED_MEDIA_RATE:600};
async function node(label,version,enabled=false){
 const number=++nseq,origin='https://'+label+'.rate-legacy.workers.dev',key=(number.toString(16)).repeat(32),dir=roots[version],files=['src/worker.js','src/receiver.js','public/office-artifacts.js'].filter(f=>existsSync(join(dir,f)));
 const ratelimits=Object.fromEntries(Object.entries(bindings).map(([name,limit],i)=>[name,{namespace_id:String(10000+number*10+i),simple:{limit,period:60}}]));
 const mf=new Miniflare(convertV4MiniflareOptions({log:new Log(LogLevel.NONE),handleStructuredLogs:x=>runtimeLogs.push(x),telemetry:{enabled:false},cf:false,logRequests:false,workers:[{
  name:'synthetic-'+label,unsafeRegisterWorker:false,modulesRoot:dir,modules:files.map(f=>({type:'ESModule',path:join(dir,f),contents:readFileSync(join(dir,f),'utf8')})),compatibilityDate:'2026-12-01',compatibilityFlags:['global_fetch_strictly_public','fetch_redirect_error'],
  bindings:{OWNER_KEY:key,...(enabled?{RATE_LIMIT_MVP_ENABLED:'1',RATE_LIMIT_MVP_KEY:'fixture-rate-only-'+number+'-'.repeat(40)}:{})},...(enabled?{ratelimits}:{}),d1Databases:{DB:'legacy-'+label},
  outboundService:async incoming=>{
   const u=new URL(incoming.url),target=byOrigin.get(u.origin);if(!target)throw Error('blocked external request');
   const contentType=incoming.headers.get('content-type')||'',body=incoming.method==='GET'||incoming.method==='HEAD'?undefined:contentType.startsWith('application/octet-stream')?await incoming.arrayBuffer():await incoming.text();
   // Only path/type/status are retained. Never record body, query, auth or secrets.
   const headers=new Headers(incoming.headers);headers.set('CF-Connecting-IP','2a06:98c0:3600::103');
   const response=await target.mf.dispatchFetch(u.href,{method:incoming.method,headers,body,redirect:'error'});
   wire.push({from:label,to:target.label,path:u.pathname,type:contentType,status:response.status});
   return response;
  }
 }]}));
 const result={mf,origin,key,label,version,enabled};nodes.set(label,result);byOrigin.set(origin,result);
 const db=await mf.getD1Database('DB');result.db=db;
 const md=join(dir,'migrations'),sql=readdirSync(md).filter(f=>f.endsWith('.sql')).sort().map(f=>readFileSync(join(md,f),'utf8')).join('\n');
 for(const stmt of parse(sql))await db.prepare(stmt).run();
 await ok(await request(result,'/api/profile',{name:label.toUpperCase()}),label+' profile');
 return result;
}
function request(n,path,body,auth=n.key,options={}){
 const binary=body instanceof Uint8Array;
 return n.mf.dispatchFetch(n.origin+path,{method:body===undefined?'GET':'POST',headers:{Authorization:'Bearer '+auth,'Content-Type':binary?'application/octet-stream':'application/json',...options.headers},body:body===undefined?undefined:binary?body:JSON.stringify(body)});
}
async function ok(r,label='operation'){assert.equal(r.status,200,label+': '+r.status+' '+(await r.clone().text()).slice(0,180));return r.json();}
async function messages(n,contact){return (await ok(await request(n,'/api/messages?contact='+contact),n.label+' messages')).messages;}
const part=(n,contact,mid,i,bytes)=>request(n,'/api/media-part?'+new URLSearchParams({contact,id:mid,part:i}),bytes);
async function connect(a,b){
 const invite=await ok(await request(a,'/api/invite',{}),a.label+' invite');
 assert.equal((await ok(await request(b,'/api/connect',{link:invite.link}),b.label+' accept '+a.label)).id,invite.id);
 return invite.id;
}
async function text(a,b,contact,tag){
 const mid=id();const sent=await ok(await request(a,'/api/send',{contact,id:mid,text:'synthetic '+tag}),a.label+' send '+b.label);
 assert.equal(sent.delivered,true,a.label+' deliver '+b.label);assert.ok((await messages(b,contact)).some(m=>m.id===mid&&m.body==='synthetic '+tag));
 await ok(await request(b,'/api/read',{contact,through:Date.now(),messageIds:[mid]}),b.label+' read');
 let receipt=(await messages(a,contact)).find(m=>m.id===mid);for(let i=0;!receipt?.peer_read_at&&i<80;i++){await new Promise(r=>setTimeout(r,100));receipt=(await messages(a,contact)).find(m=>m.id===mid);}assert.ok(receipt?.peer_read_at,a.label+' receipt '+b.label);
 return mid;
}
async function media(a,b,contact){
 const mid=id(),raw=new Uint8Array(512*1024+11);raw[0]=11;raw[raw.length-1]=27;const meta={contact,id:mid,name:'synthetic.bin',mime:'application/octet-stream',size:raw.length,digest:await keyHash(raw)};
 const start=await ok(await request(a,'/api/media-start',meta),a.label+' media-start '+b.label);assert.equal(start.partBytes,512*1024);
 await ok(await part(a,contact,mid,0,raw.slice(0,start.partBytes)),a.label+' media-part0');
 await ok(await part(a,contact,mid,0,raw.slice(0,start.partBytes)),a.label+' duplicate part0');
 await ok(await part(a,contact,mid,1,raw.slice(start.partBytes)),a.label+' media-part1');
 const result=await ok(await request(a,'/api/media-finish',{contact,id:mid}),a.label+' media-finish '+b.label);assert.equal(result.complete,true);let delivered=result.delivered;for(let i=0;!delivered&&i<80;i++){await new Promise(r=>setTimeout(r,100));delivered=(await a.db.prepare('SELECT delivered FROM messages WHERE contact=? AND id=?').bind(contact,mid).first())?.delivered===1;}if(!delivered)console.log('media wire status',wire.slice(-12));assert.equal(delivered,true,a.label+' attachment delivered');
 const download=await request(b,'/api/media?contact='+contact+'&id='+mid);assert.equal(download.status,200,b.label+' download');assert.deepEqual(new Uint8Array(await download.arrayBuffer()),raw);
}
async function signal(a,b,contact){
 const callId=id(),sdp='v=0\r\na=candidate:synthetic-no-media';
 const op=async(n,kind)=>ok(await request(n,'/api/call-send',{contact,callId,kind,mode:'audio',sdp:kind==='hangup'?'':sdp}),n.label+' signal '+kind);
 const seen=async(n,kind)=>{const d=await ok(await request(n,'/api/call-events'),n.label+' call events');assert.ok(d.events.some(x=>x.callId===callId&&x.kind===kind));await ok(await request(n,'/api/call-ack',{contact,callId,kind}),n.label+' call ack');};
 await op(a,'offer');await seen(b,'offer');await op(b,'answer');await seen(a,'answer');await op(a,'hangup');await seen(b,'hangup');
}
try{
 for(const [version,rev] of Object.entries(revisions))if(rev){
  const dir=join(tmp,version);mkdirSync(dir);const archive=execFileSync('git',['archive',rev],{cwd:legacyRepo,maxBuffer:30*1024*1024});
  const p=spawnSync('tar',['-x','-C',dir],{input:archive});assert.equal(p.status,0,String(p.stderr));roots[version]=dir;
 }
 const on=await node('on','current',true),off=await node('off','current'),a=await node('legacy35','1935'),b=await node('legacy22','1922'),c=await node('legacy17','177'),d=await node('legacy171','171');
 const pairs=new Map();
 for(const [j,newer] of [on,off].entries())for(const [i,older] of [a,b,c,d].entries()){
  const contact=(i+j)%2?await connect(newer,older):await connect(older,newer);pairs.set(newer.label+older.label,contact);
  await text(older,newer,contact,'old-to-new');await text(newer,older,contact,'new-to-old');
  await media(older,newer,contact);await media(newer,older,contact);
  const supportsCalls=['1935','1922'].includes(older.version);
  if(supportsCalls){await signal(older,newer,contact);await signal(newer,older,contact);}
  else{
   const result=await request(newer,'/api/call-send',{contact,callId:id(),kind:'offer',mode:'audio',sdp:'v=0'});
   assert.notEqual(result.status,200,'old peer without call route must not report success');
   assert.ok(wire.some(x=>x.from===newer.label&&x.to===older.label&&x.path==='/federation/call'&&x.status===404));
  }
  const probe=await ok(await request(newer,'/api/reconnect-check',{contact}),newer.label+' reconnect-check '+older.label);
  assert.equal(probe.status,supportsCalls?'matched':'upgrade-needed');
  console.log('PASS',newer.label,older.version,'accept, bidirectional text/read/media, '+(supportsCalls?'call and healthy reconnect':'old call route absent, reconnect upgrade-needed'));
 }
 // Recreate historical split pairing with two exact 1.9.35/1.9.22 peers.
 const repair=await node('repair','current',true);
 for(const older of [a,b]){
  const ai=await ok(await request(repair,'/api/invite',{})),bi=await ok(await request(older,'/api/invite',{}));
  await repair.db.prepare('UPDATE contacts SET peer=?,name=? WHERE id=?').bind(older.origin,'Legacy',ai.id).run();
  await older.db.prepare('UPDATE contacts SET peer=?,name=? WHERE id=?').bind(repair.origin,'Repair',bi.id).run();
  const oldA=id(),oldB=id();
  await repair.db.prepare("INSERT INTO messages(contact,id,direction,body,created,delivered) VALUES(?,?,'in','old synthetic A',100,1)").bind(ai.id,oldA).run();
  await older.db.prepare("INSERT INTO messages(contact,id,direction,body,created,delivered) VALUES(?,?,'in','old synthetic B',100,1)").bind(bi.id,oldB).run();
  // Exercise both directions of /reconnect and /reconnect-verify, including old issuer calling the new verifier.
  const [issuer,issuerID,recipient,recipientID]=older.version==='1935'?[repair,ai.id,older,bi.id]:[older,bi.id,repair,ai.id];
  const fresh=await ok(await request(issuer,'/api/reconnect-invite',{contact:issuerID,confirm:true}),issuer.label+' repair invite');
  assert.equal((await ok(await request(recipient,'/api/reconnect-accept',{contact:recipientID,link:fresh.link,confirm:true}),recipient.label+' repair accept')).id,fresh.id);
  assert.equal((await repair.db.prepare('SELECT archived FROM contacts WHERE id=?').bind(ai.id).first()).archived,1);
  assert.equal((await older.db.prepare('SELECT archived FROM contacts WHERE id=?').bind(bi.id).first()).archived,1);
  assert.ok((await messages(repair,ai.id)).some(m=>m.id===oldA));assert.ok((await messages(older,bi.id)).some(m=>m.id===oldB));
  await text(older,repair,fresh.id,'after repair');console.log('PASS actual reconnect legacy',older.version);
 }
 // Legacy media transport uses the same JSON/binary types. Test common
 // parameters on authenticated peer request; reject invalid lengths/types off too.
 for(const newer of [on,off]){
  const contact=pairs.get(newer.label+c.label),key=(await c.db.prepare('SELECT secret FROM contacts WHERE id=?').bind(contact).first()).secret;
  const d={id:contact,from:c.origin,messageId:id(),text:'charset legacy'};
  await ok(await request(newer,'/federation/message',d,key,{headers:{'Content-Type':'application/json; charset=utf-8'}}),'legacy charset');
  const bad=await request(newer,'/federation/message',{...d,messageId:id()},key,{headers:{'Content-Type':'text/plain'}});
  assert.equal(bad.status,400);
  assert.equal((await request(newer,'/federation/not-found',d,key)).status,404);
  assert.equal((await request(newer,'/federation/message',d,'bad')).status,403);
 }
 // Exhaust a contact allowance on enabled node only, keep another contact and
 // the other category working, with no source/global bucket for synthetic peers.
 const ci=pairs.get(on.label+c.label),ck=(await c.db.prepare('SELECT secret FROM contacts WHERE id=?').bind(ci).first()).secret;
 let capped=false;
 for(let i=0;i<50;i++){
  const r=await request(on,'/federation/message',{id:ci,from:c.origin,messageId:id(),text:'synthetic rate probe'},ck);
  if(r.status===429){assert.equal(r.headers.get('Retry-After'),'60');capped=true;break;}assert.equal(r.status,200);
 }
 assert.ok(capped,'local rate limiter must actually be active');
 await ok(await request(on,'/federation/media-capabilities',{id:ci,from:c.origin},ck),'independent media category');
 await text(a,on,pairs.get(on.label+a.label),'other contact after limited');
 await text(c,off,pairs.get(off.label+c.label),'flag off not limited');
 assert.ok(wire.every(e=>e.type.startsWith(e.path==='/federation/media-part'?'application/octet-stream':'application/json')));
 assert.ok(!JSON.stringify(runtimeLogs).includes('synthetic-no-media'));
 console.log('PASS actual local Workerd+D1 mixed versions, active native rate binding / disabled gate, no real calls/resources.');
}finally{await Promise.allSettled([...nodes.values()].map(n=>n.mf.dispose()));rmSync(tmp,{recursive:true,force:true});}
