// Explicit local-only Workerd/D1 smoke, no WebRTC connections or real calls.
// Requires local Wrangler/Miniflare and the exact baseline git object.
import assert from 'node:assert/strict';
import {spawnSync,execFileSync} from 'node:child_process';
import {readFileSync,readdirSync,mkdtempSync,writeFileSync,rmSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {join} from 'node:path';
import {Miniflare,Log,LogLevel,convertV4MiniflareOptions} from 'miniflare';
const baseline='be71f7d442467f01f8a91dc4a4a5ac635dd830fb';
const dir=new URL('../migrations/',import.meta.url);
const scratch=mkdtempSync(join(fileURLToPath(new URL('../',import.meta.url)),'.svyaz-calls-smoke-')),oldPath=join(scratch,'old-worker.mjs');
writeFileSync(oldPath,execFileSync('git',['show',baseline+':src/worker.js'],{cwd:fileURLToPath(new URL('../',import.meta.url))}));
function parse(source){
 const p=spawnSync('python',['-c',"import sqlite3,sys,json\na=[];buf=''\nfor line in sys.stdin:\n buf+=line\n if sqlite3.complete_statement(buf): a.append(buf);buf=''\nif buf.strip() and not all(x.strip().startswith('--') for x in buf.splitlines() if x.strip()): raise ValueError('incomplete')\nprint(json.dumps(a))"],{input:source,encoding:'utf8'});
 assert.equal(p.status,0,p.stderr);return JSON.parse(p.stdout);
}
const late=['0018_call_event_lifecycle.sql','0023_call_history.sql'];
const base=parse(readdirSync(dir).filter(f=>f.endsWith('.sql')&&!late.includes(f)).sort().map(f=>readFileSync(new URL(f,dir),'utf8')).join('\n'));
const nodes=new Map(),requests=[],logs=[],id=n=>n.toString(16).padStart(32,'0');
const ok=async(r,status=200)=>{assert.equal(r.status,status,await r.clone().text());return r.json();};
const request=(n,path,body,key=n.key)=>n.mf.dispatchFetch(n.origin+path,{method:body===undefined?'GET':'POST',headers:{Authorization:'Bearer '+key,'Content-Type':'application/json'},body:body===undefined?undefined:JSON.stringify(body)});
const signal=(n,contact,callId,kind,mode='audio')=>request(n,'/api/call-send',{contact,callId,kind,mode,sdp:kind==='hangup'?'':'v=0\r\na=candidate:synthetic-private-sdp'});
const events=async n=>(await ok(await request(n,'/api/call-events'))).events;
const history=async n=>(await ok(await request(n,'/api/call-history'))).calls;
const ack=(n,contact,callId,kind)=>request(n,'/api/call-ack',{contact,callId,kind});
const report=(n,contact,callId,extra)=>request(n,'/api/call-history-report',{contact,callId,...extra});
try{
 for(const letter of ['a','b','c']){
  const origin='https://'+letter+'.calls-workerd.workers.dev',key=letter.repeat(32),old=letter==='b';
  const mf=new Miniflare(convertV4MiniflareOptions({log:new Log(LogLevel.NONE),handleStructuredLogs:entry=>logs.push(entry),telemetry:{enabled:false},cf:false,logRequests:false,workers:[{
   name:'synthetic-'+letter,unsafeRegisterWorker:false,...(old?{modules:true,scriptPath:oldPath}:{modulesRoot:fileURLToPath(new URL('../',import.meta.url)),modules:[{type:'ESModule',path:'src/worker.js'},{type:'ESModule',path:'src/receiver.js'},{type:'ESModule',path:'public/office-artifacts.js'}]}),compatibilityDate:'2026-12-01',compatibilityFlags:['global_fetch_strictly_public','fetch_redirect_error'],
   bindings:{OWNER_KEY:key},d1Databases:{DB:'calls-smoke-'+letter},
   outboundService:async incoming=>{
    const url=new URL(incoming.url),target=nodes.get(url.origin);if(!target)throw Error('blocked network outside local synthetic peers');
    const body=incoming.method==='GET'||incoming.method==='HEAD'?undefined:await incoming.text();
    requests.push({url:url.href});return target.mf.dispatchFetch(url.href,{method:incoming.method,headers:incoming.headers,body,redirect:'error'});
   }
  }]}));nodes.set(origin,{mf,origin,key,old});
 }
 const [a,b,c]=[...nodes.values()];
 for(const n of nodes.values()){
  n.db=await n.mf.getD1Database('DB');for(const statement of base)await n.db.prepare(statement).run();await ok(await request(n,'/api/profile',{name:n.origin[8].toUpperCase()}));
 }
 async function connect(x,y){const link=(await ok(await request(x,'/api/invite',{}))).link;return (await ok(await request(y,'/api/connect',{link}))).id;}
 const ab=await connect(a,b),ac=await connect(a,c);
 await ok(await request(a,'/api/send',{contact:ab,id:id(1),text:'Existing chat'}));
 // Pre-existing signaling is old pending material, not reconstructed as history.
 await a.db.prepare("INSERT INTO call_events(contact,call_id,kind,mode,sdp,created) VALUES(?,?,'offer','audio','v=0 old-pending',?)").bind(ab,id(2),Date.now()).run();
 const before=await ok(await request(a,'/api/sync')),messages=await a.db.prepare('SELECT * FROM messages').all();
 for(const n of [a,c])for(const migration of late)for(const statement of parse(readFileSync(new URL(migration,dir),'utf8')))await n.db.prepare(statement).run();
 assert.equal((await ok(await request(a,'/api/sync?since='+before.token))).unchanged,true);
 assert.deepEqual((await a.db.prepare('SELECT * FROM messages').all()).results,messages.results);
 assert.deepEqual(await history(a),[]);assert.equal((await events(a)).find(x=>x.callId===id(2)).sdp,'v=0 old-pending');
 await ok(await ack(a,ab,id(2),'offer'));assert.equal((await events(a)).length,0);assert.deepEqual(await history(a),[]);
 assert.notEqual((await ok(await request(a,'/api/sync'))).token,before.token);
 assert.equal((await request(a,'/api/call-history',undefined,'wrong')).status,401);
 assert.equal((await request(b,'/api/call-history')).status,405);
 // Mixed versions: exact legacy worker can still exchange the original wire shape.
 const mixed=id(3);await ok(await signal(a,ab,mixed,'offer','video'));assert.equal((await events(b)).find(x=>x.callId===mixed).kind,'offer');await ok(await ack(b,ab,mixed,'offer'));
 await ok(await signal(b,ab,mixed,'answer','video'));assert.equal((await events(a)).find(x=>x.callId===mixed).kind,'answer');await ok(await ack(a,ab,mixed,'answer'));await ok(await signal(b,ab,mixed,'answer','video'));assert.equal((await events(a)).length,0);
 await ok(await signal(b,ab,mixed,'hangup','video'));await ok(await ack(a,ab,mixed,'hangup'));assert.equal((await events(a)).length,0);
 const oldPeerRecord=(await history(a)).find(x=>x.callId===mixed);assert.ok(oldPeerRecord.answered_at&&oldPeerRecord.ended_at);assert.equal(oldPeerRecord.connected_ms,null);
 // Both new workers: terminal ordering, actual answer, duration only from an observation.
 const fresh=id(4);await ok(await signal(a,ac,fresh,'offer'));await ok(await ack(c,ac,fresh,'offer'));await ok(await signal(a,ac,fresh,'offer'));
 assert.equal((await events(c)).length,0);
 assert.equal((await report(a,ac,fresh,{event:'connected'})).status,409);
 await ok(await signal(c,ac,fresh,'answer'));await ok(await ack(a,ac,fresh,'answer'));
 await ok(await report(a,ac,fresh,{event:'connected'}));await a.db.prepare('UPDATE call_history SET created=created-10000 WHERE call_id=?').bind(fresh).run();
 await ok(await report(a,ac,fresh,{event:'finished',connectedMs:4500}));await ok(await signal(a,ac,fresh,'hangup'));await ok(await ack(c,ac,fresh,'hangup'));
 assert.equal((await history(a)).find(x=>x.callId===fresh).connected_ms,4500);
 assert.equal((await history(c)).find(x=>x.callId===fresh).connected_ms,null);
 assert.equal((await signal(a,ac,fresh,'offer')).status,502);
 const race=id(5);await Promise.all([signal(a,ac,race,'offer'),signal(a,ac,race,'hangup')]);assert.deepEqual((await events(c)).filter(x=>x.callId===race).map(x=>x.kind),['hangup']);
 await ok(await ack(c,ac,race,'hangup'));
 const missed=id(6);await ok(await signal(a,ac,missed,'offer'));await ok(await report(c,ac,missed,{event:'finished',outcome:'missed'}));assert.equal((await history(c)).find(x=>x.callId===missed).outcome,'missed');
 assert.equal((await report(a,ac,missed,{event:'finished',outcome:'missed'})).status,409);
 for(const n of [a,c]){
  const schema=(await n.db.prepare("SELECT name FROM pragma_table_info('call_history')").all()).results.map(r=>r.name);
  assert.deepEqual(schema,['contact','call_id','direction','mode','created','signaled_at','answered_at','connected_at','ended_at','connected_ms','outcome']);
  assert.ok(!JSON.stringify(await history(n)).includes('synthetic-private-sdp'));
  assert.ok(!JSON.stringify((await n.db.prepare('SELECT * FROM call_event_markers').all()).results).includes('synthetic-private-sdp'));
  assert.equal((await n.db.prepare("SELECT count(*) n FROM call_events WHERE kind='answer' AND sdp<>''").first()).n,0);
 }
 assert.equal((await request(a,'/api/call-history-clear',{confirm:false})).status,400);
 await ok(await request(a,'/api/call-history-clear',{confirm:true}));assert.deepEqual(await history(a),[]);assert.ok((await history(c)).length>0);
 assert.deepEqual((await a.db.prepare('SELECT * FROM messages').all()).results,messages.results);
 assert.ok(requests.every(x=>nodes.has(new URL(x.url).origin)));
 assert.ok(!JSON.stringify(logs).includes('synthetic-private-sdp'));
 console.log('PASS real Workerd+D1: 0018 and 0023 applied after 0022 with previous chat/pending signaling, no reconstructed history; exact old main ↔ new and new ↔ new signaling; concurrent terminal ordering, ACK scrubs SDP, metadata-only history, confirmed observations, owner-only auth and clear isolation; no TURN/media/live network.');
}finally{await Promise.allSettled([...nodes.values()].map(n=>n.mf.dispose()));rmSync(scratch,{recursive:true,force:true});}
