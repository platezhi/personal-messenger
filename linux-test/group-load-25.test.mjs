import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import {mkdtempSync,rmSync,statSync,readdirSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {performance} from 'node:perf_hooks';
import {openSqlite} from '../linux/sqlite-adapter.mjs';
import {createRuntime,staticAssets} from '../linux/node-runtime.mjs';
import worker from '../src/worker.js';
const migrationDir=fileURLToPath(new URL('../migrations/',import.meta.url));
const publicDir=fileURLToPath(new URL('../public/',import.meta.url));
const id=n=>n.toString(16).padStart(32,'0');
const mb=n=>Math.round(n/1024/1024*100)/100;
function post(n,path,body,auth){
 return new Promise((resolve,reject)=>{
  const raw=Buffer.from(JSON.stringify(body));
  const req=http.request({hostname:'127.0.0.1',port:n.port,path,method:'POST',headers:{host:new URL(n.origin).host,authorization:'Bearer '+auth,'content-type':'application/json','content-length':raw.length}},res=>{
   const chunks=[];res.on('data',x=>chunks.push(x));res.on('error',reject);
   res.on('end',()=>resolve(new Response(Buffer.concat(chunks),{status:res.statusCode,headers:res.headers})));
  });
  req.on('error',reject);req.setTimeout(10000,()=>req.destroy(Error('local timeout')));req.end(raw);
 });
}
test('25 actual group participants: concurrent waves, lost response, offline replica, host outage and exact ordered histories',async t=>{
 const root=mkdtempSync(join(tmpdir(),'svyaz-group25-')),nodes=[],network=new Map(),assets=await staticAssets(publicDir);
 const original=globalThis.fetch,metrics={owner:{},federation:{},failed:{},federationBytes:0,ownerBytes:0},start=performance.now(),memoryStart=process.memoryUsage();
 let hostOffline=false,followerOffline=false,dropId=null,dropped=0;
 function count(bucket,k){bucket[k]=(bucket[k]||0)+1;}
 async function make(i){
  const origin='https://member-'+i+'.synthetic.workers.dev',key='synthetic-owner-'+id(i),file=join(root,'member-'+i+'.sqlite'),db=openSqlite(file);
  db.migrate(migrationDir);
  const runtime=createRuntime(worker,{origin,env:{OWNER_KEY:key,DB:db.binding,ASSETS:assets,SVYAZ_GROUPS_MVP:'1'}});
  const n={i,origin,key,db,runtime,file};nodes.push(n);network.set(origin,n);
  n.port=(await runtime.listen()).port;return n;
 }
 t.after(async()=>{globalThis.fetch=original;for(const n of nodes){await n.runtime.close();n.db.close();}rmSync(root,{recursive:true,force:true});});
 globalThis.fetch=async(url,init)=>{
  const u=new URL(url),n=network.get(u.origin);
  assert.ok(n&&u.pathname.startsWith('/federation/'),'external network forbidden');
  assert.equal(init.method,'POST');
  const body=JSON.parse(init.body),headers=new Headers(init.headers),auth=headers.get('authorization')?.replace(/^Bearer /,'');
  count(metrics.federation,u.pathname);
  metrics.federationBytes+=Buffer.byteLength(init.body);
  if((hostOffline&&n.i===0)||(followerOffline&&body.from===nodes[24]?.origin&&n.i===0)){
   count(metrics.failed,'simulated offline');throw Error('synthetic unavailable');
  }
  const response=await post(n,u.pathname,body,auth);
  metrics.federationBytes+=(await response.clone().arrayBuffer()).byteLength;
  if(!response.ok)count(metrics.failed,'federation HTTP '+response.status);
  if(dropId&&u.pathname==='/federation/groups/event'&&body.clientId===dropId&&response.ok){
   dropId=null;dropped++;count(metrics.failed,'committed response dropped');throw Error('synthetic lost ACK');
  }
  return response;
 };
 const call=async(n,path,body,expected=200)=>{
  count(metrics.owner,path);metrics.ownerBytes+=Buffer.byteLength(JSON.stringify(body));
  const r=await post(n,path,body,n.key);
  const bytes=await r.arrayBuffer();metrics.ownerBytes+=bytes.byteLength;
  const v=JSON.parse(Buffer.from(bytes).toString());
  assert.equal(r.status,expected,JSON.stringify(v));return v;
 };
 const groupCall=(n,op,body={},expected=200)=>call(n,'/api/groups/'+op,{group,...body},expected);
 const phase={};
 const mark=()=>performance.now();
 let markAt=mark();
 for(let i=0;i<25;i++)await make(i);
 const h=nodes[0];
 for(const n of nodes)await call(n,'/api/profile',{name:'Synthetic '+n.i});
 const group=(await call(h,'/api/groups/create',{title:'Synthetic load',consent:true,requestId:id(8000)})).group.id;
 for(const n of nodes.slice(1)){
  const link=(await call(h,'/api/invite',{})).link;
  const contact=(await call(n,'/api/connect',{link})).id;
  const invite=(await groupCall(h,'invite',{contact,requestId:id(8100+n.i)})).invite;
  assert.equal((await call(n,'/api/groups/accept',{invite,consent:true})).status,'active');
 }
 const startState=await groupCall(h,'state');
 assert.equal(startState.members.length,25);
 assert.equal(startState.cursor,25);
 phase.setupMs=mark()-markAt;
 const message=(n,k)=>({clientId:id(k),kind:'message',body:{text:'Synthetic text '+n.i+'/'+k},target:null});
 const send=(n,k)=>groupCall(n,'event',message(n,k));
 const committed=()=>h.db.db.prepare("SELECT seq,actor,client_id,body FROM gm_events WHERE group_id=? AND kind='message' ORDER BY seq").all(group);
 markAt=mark();
 const wave1=await Promise.all(nodes.map(n=>send(n,100+n.i)));
 // A full simultaneous burst may encounter the host's existing HTTP guard;
 // any queued send is durable and retried through the normal owner API.
 for(const n of nodes)if(wave1[n.i].status==='queued'||wave1[n.i].status==='waiting')await send(n,100+n.i);
 assert.equal(committed().length,25);
 phase.wave1Ms=mark()-markAt;
 markAt=mark();
 followerOffline=true; // only that follower's outbound group transport is unavailable
 assert.equal((await groupCall(nodes[24],'sync')).status,'queued');
 dropId=id(201);
 const wave2=await Promise.all(nodes.slice(0,24).map(n=>send(n,200+n.i)));
 assert.equal(dropped,1);
 assert.equal(wave2[1].status,'queued');
 assert.equal(committed().filter(e=>e.client_id===id(201)).length,1);
 assert.equal(nodes[1].db.db.prepare('SELECT count(*) n FROM gm_pending WHERE group_id=? AND client_id=?').get(group,id(201)).n,1);
 for(const n of nodes.slice(0,24))if(['queued','waiting'].includes(wave2[n.i].status))await send(n,200+n.i);
 assert.equal(committed().length,49);
 assert.equal(nodes[1].db.db.prepare('SELECT count(*) n FROM gm_pending WHERE group_id=?').get(group).n,0);
 phase.wave2Ms=mark()-markAt;
 markAt=mark();
 // Host unavailable: a member sends successfully to its local queue, not the host.
 hostOffline=true;
 assert.equal((await send(nodes[2],999)).status,'queued');
 assert.equal(committed().length,49);
 assert.equal(nodes[2].db.db.prepare('SELECT count(*) n FROM gm_pending WHERE group_id=?').get(group).n,1);
 hostOffline=false;
 assert.equal((await send(nodes[2],999)).status,'sent');
 assert.equal(committed().length,50);
 await send(nodes[2],999);
 assert.equal(committed().length,50);
 followerOffline=false;
 assert.equal((await send(nodes[24],224)).status,'sent');
 assert.equal(committed().length,51);
 phase.outageRecoveryMs=mark()-markAt;
 const tip=(await groupCall(h,'state')).cursor;
 assert.equal(tip,76);
 const hostOutboxBefore=h.db.db.prepare('SELECT count(*) n FROM gm_outbox WHERE group_id=?').get(group).n;
 // Catch-up through actual owner sync, not direct DB writes. Existing limit
 // 2 events/RPC; force sync is deliberately eager, not a background SLA.
 markAt=mark();
 const catchup=await Promise.all(nodes.slice(1).map(async n=>{
  const before=(await groupCall(n,'state')).cursor;
  let cursor=before,calls=0;
  while(cursor<tip){
   assert.ok(++calls<60,'bounded catch-up');
   const r=await groupCall(n,'sync');
   assert.equal(r.status,'synced',JSON.stringify(r));
   assert.ok(r.cursor>cursor && r.cursor<=cursor+2);
   cursor=r.cursor;
  }
  const ack=await groupCall(n,'sync');assert.equal(ack.cursor,tip);
  return {before,calls:calls+1};
 }));
 phase.catchupMs=mark()-markAt;
 assert.equal(h.db.db.prepare('SELECT count(*) n FROM gm_outbox WHERE group_id=?').get(group).n,0);
 assert.equal(h.db.db.prepare("SELECT count(*) n FROM gm_members WHERE group_id=? AND ack_seq=? AND status='active'").get(group,tip).n,24);
 // Read through the public owner handler's paginated state endpoint; compare
 // exact public event payloads including actor/clientId/created, excluding
 // viewer-local unread and only events the member was entitled to receive.
 async function transcript(n){
  let after=0,events=[],calls=0;
  do{
   assert.ok(++calls<10);
   const r=await groupCall(n,'state',{after});
   assert.equal(r.cursor,tip);
   events.push(...r.events.map(({unread,...event})=>event));
   if(!r.more)break;
   assert.ok(r.events.at(-1).seq>after);after=r.events.at(-1).seq;
  }while(true);
  return events;
 }
 const history=await transcript(h);
 assert.deepEqual(history.map(e=>e.seq),Array.from({length:tip},(_,i)=>i+1));
 const expectedText=history.filter(e=>e.kind==='message');
 assert.equal(expectedText.length,51);
 assert.equal(new Set(expectedText.map(e=>e.clientId)).size,51);
 for(const n of nodes.slice(1)){
  const replica=await transcript(n);
  const joined=n.db.db.prepare('SELECT joined_seq FROM gm_local WHERE group_id=?').get(group).joined_seq;
  assert.deepEqual(replica,history.filter(e=>e.seq>=joined));
  assert.deepEqual(replica.filter(e=>e.kind==='message'),expectedText);
  assert.equal(n.db.db.prepare('SELECT count(*) n FROM gm_pending WHERE group_id=?').get(group).n,0);
 }
 const check=await groupCall(h,'state');assert.equal(check.members.length,25);assert.equal(check.cursor,tip);
 // An identical host-side request returns the same committed sequence;
 // reuse that ID with different text is rejected without a new event.
 const originalHost=expectedText.find(e=>e.clientId===id(100));
 assert.equal((await send(h,100)).seq,originalHost.seq);
 const conflict=await groupCall(h,'event',{...message(h,100),body:{text:'different text'}},409);
 assert.equal(conflict.code,'group_id_conflict');
 assert.equal(committed().length,51);
 // A 26th real synthetic contender can connect as a direct contact,
 // but cannot receive an invitation into an already-full group.
 markAt=mark();
 const contender=await make(25);
 await call(contender,'/api/profile',{name:'Synthetic contender'});
 const newLink=(await call(h,'/api/invite',{})).link;
 const newContact=(await call(contender,'/api/connect',{link:newLink})).id;
 const full=await groupCall(h,'invite',{contact:newContact},409);
 assert.equal(full.code,'group_invite_denied');
 assert.equal((await groupCall(h,'state')).members.length,25);
 phase.capacityCheckMs=mark()-markAt;
 const diskBytes=readdirSync(root).filter(x=>x.includes('.sqlite')).reduce((n,x)=>n+statSync(join(root,x)).size,0);
 const dbPages=nodes.map(n=>n.db.db.prepare('PRAGMA page_count').get().page_count*n.db.db.prepare('PRAGMA page_size').get().page_size);
 const size=process.memoryUsage();
 const report={participants:25,contendersRejected:1,databases:nodes.length,committedText:expectedText.length,seq:tip,hostOutboxBefore,hostOutboxAfter:0,catchupCalls:{min:Math.min(...catchup.map(x=>x.calls)),max:Math.max(...catchup.map(x=>x.calls)),total:catchup.reduce((n,x)=>n+x.calls,0)},phaseMs:Object.fromEntries(Object.entries(phase).map(([k,v])=>[k,Math.round(v)])),elapsedMs:Math.round(mark()-start),metrics,hostDatabaseBytes:dbPages[0],allDatabaseBytes:dbPages.reduce((a,b)=>a+b,0),diskIncludingWalBytes:diskBytes,rssMiB:mb(size.rss),rssDeltaMiB:mb(size.rss-memoryStart.rss),heapUsedMiB:mb(size.heapUsed)};
 t.diagnostic(JSON.stringify(report));
});
