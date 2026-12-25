import {test} from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync,readdirSync} from 'node:fs';
import {createHash,createHmac} from 'node:crypto';
import worker from '../src/worker.js';
import {RECEIVER_LIMITS,pruneReceiverEvents} from '../src/receiver.js';
const dir=new URL('../migrations/',import.meta.url),files=readdirSync(dir).filter(x=>x.endsWith('.sql')).sort(),schema=files.map(x=>readFileSync(new URL(x,dir),'utf8')).join('\n');
const origin='https://receiver.synthetic.workers.dev',owner='synthetic-owner-secret-only-'.repeat(2);
const eventId=n=>n.toString(16).padStart(32,'0');
const payload=(text='Synthetic notification',kind='notification')=>JSON.stringify({v:1,kind,title:'Fixture',text});
const nowSeconds=()=>String(Math.floor(Date.now()/1000));
function makeNode(enabled=true){
 const local=new DatabaseSync(':memory:');local.exec(schema);
 let hook=null;
 const db={prepare(q){const stmt=local.prepare(q);return {bind(...args){return {first:async()=>stmt.get(...args),all:async()=>({results:stmt.all(...args)}),run:async()=>{if(hook&&q.includes('INSERT OR IGNORE INTO receiver_events')){const f=hook;hook=null;f(local);}return stmt.run(...args);}};}}}};
 return {local,env:{OWNER_KEY:owner,ENABLE_API_RECEIVER:enabled?'1':'0',DB:db,ASSETS:{fetch(){throw Error('Unexpected assets request');}}},hook:f=>hook=f,close:()=>local.close()};
}
const call=(n,path,b,auth=owner)=>worker.fetch(new Request(origin+'/api/receiver/'+path,{method:b===undefined?'GET':'POST',headers:{Authorization:'Bearer '+auth,'Content-Type':'application/json'},body:b===undefined?undefined:JSON.stringify(b)}),n.env);
const state=(n,auth=owner)=>worker.fetch(new Request(origin+'/api/state',{headers:{Authorization:'Bearer '+auth}}),n.env);
async function result(res,status){assert.equal(res.status,status,await res.clone().text());return res.json();}
async function create(n,name='Source',allowedKind='both',blockedTerms=[]){return result(await call(n,'create',{name,allowedKind,blockedTerms}),201);}
function sign(source,id,raw,time=nowSeconds(),path=source.path,secret=source.secret){
 const digest=createHash('sha256').update(raw).digest('hex');
 return createHmac('sha256',Buffer.from(secret,'hex')).update(['svyaz-api-receiver-v1','POST',origin,path,time,id,digest].join('\n')).digest('hex');
}
function ingress(n,source,id,raw,opts={}){
 const time=opts.time??nowSeconds(),path=opts.path??source.path;
 const h={'Content-Type':'application/json','X-Svyaz-Time':time,'X-Svyaz-Event':id,'X-Svyaz-Signature':opts.signature??sign(source,id,raw,time,path,opts.secret??source.secret),...opts.headers};
 const method=opts.method||'POST';
 return worker.fetch(new Request(origin+path+(opts.query||''),{method,headers:h,...(method==='POST'?{body:opts.stream||raw,duplex:'half'}:{})}),n.env);
}
const count=n=>n.local.prepare('SELECT count(*) n FROM receiver_events').get().n;
const feed=async(n,src=null)=>(await result(await call(n,'feed'+(src?'?source='+src:'')),200)).events;
test('feature off fails closed even without D1, owner API requires existing OWNER_KEY, state is additive only if enabled',async()=>{
 const off=makeNode(false);try{
  assert.equal(Object.hasOwn(await result(await state(off),200),'receiver_enabled'),false);
  assert.equal((await call(off,'sources')).status,404);
  assert.equal((await call(off,'sources',undefined,'bad')).status,401);
  assert.equal((await worker.fetch(new Request(origin+'/ingress/v1/'+eventId(1),{method:'POST'}),{ENABLE_API_RECEIVER:'0',get DB(){return off.env.DB;}})).status,404);
  off.env.ENABLE_API_RECEIVER='1';assert.equal((await result(await state(off),200)).receiver_enabled,true);
  assert.equal((await call(off,'create',{name:'Bad',allowedKind:'both',blockedTerms:[]},'bad')).status,401);
  assert.equal((await call(off,'sources',undefined,'wrong')).status,401);
  assert.equal((await call(off,'sources')).status,200);
 }finally{off.close();}
});
test('per-source keys, no stored plain secret, owner metadata no secret or generation, source limit atomic',async()=>{
 const n=makeNode();try{
  const a=await create(n,'A'),b=await create(n,'B');assert.notEqual(a.secret,b.secret);assert.notEqual(a.id,b.id);assert.match(a.secret,/^[a-f0-9]{64}$/);assert.equal(a.path,'/ingress/v1/'+a.id);assert.ok(!a.path.includes(a.secret));
  const config=await result(await call(n,'sources'),200);assert.equal(config.sources.length,2);assert.ok(!JSON.stringify(config).includes(a.secret));assert.ok(config.sources.every(s=>!Object.hasOwn(s,'generation')));
  const rows=n.local.prepare('SELECT * FROM receiver_sources').all();assert.ok(!JSON.stringify(rows).includes(a.secret));
  const more=await Promise.all(Array.from({length:10},(_,i)=>call(n,'create',{name:'Extra '+i,allowedKind:'both',blockedTerms:[]})));
  assert.equal(more.filter(r=>r.status===201).length,8);assert.equal(more.filter(r=>r.status===409).length,2);
  assert.equal((await call(n,'create',{name:'X',allowedKind:'email',blockedTerms:[]})).status,400);
 }finally{n.close();}
});
test('HMAC exact bytes, path, event ID and timestamp; malformed/oversize/method/query fail independently',async()=>{
 const n=makeNode();try{
  const a=await create(n),b=await create(n),raw=payload(),id=eventId(1);
  assert.equal((await ingress(n,a,id,raw,{secret:b.secret})).status,403);
  assert.equal((await ingress(n,a,id,raw+' ',{signature:sign(a,id,raw)})).status,403);
  assert.equal((await ingress(n,b,id,raw,{signature:sign(a,id,raw)})).status,403);const otherOrigin='https://cloned.synthetic.workers.dev';const signedHeaders={'Content-Type':'application/json','X-Svyaz-Time':nowSeconds(),'X-Svyaz-Event':id};signedHeaders['X-Svyaz-Signature']=sign(a,id,raw,signedHeaders['X-Svyaz-Time']);assert.equal((await worker.fetch(new Request(otherOrigin+a.path,{method:'POST',headers:signedHeaders,body:raw}),n.env)).status,403);
  assert.equal((await ingress(n,a,eventId(2),raw,{signature:sign(a,id,raw)})).status,403);
  for(const time of [String(Math.floor(Date.now()/1000)-301),String(Math.floor(Date.now()/1000)+301),'bad'])assert.equal((await ingress(n,a,id,raw,{time})).status,403);
  assert.equal((await ingress(n,a,id,raw,{method:'GET'})).status,405);
  assert.equal((await ingress(n,a,id,raw,{query:'?secret=no'})).status,404);
  assert.equal((await ingress(n,a,id,raw,{headers:{'Content-Type':'text/plain'}})).status,415);
  assert.equal((await ingress(n,a,id,raw,{headers:{'Content-Encoding':'gzip'}})).status,415);
  for(const invalid of ['{bad','{"v":1,"kind":"message","kind":"notification","text":"x"}','{"v":1,"kind":"message","text":"x","te\\u0078t":"y"}',JSON.stringify([]),JSON.stringify({v:1,kind:'email',text:'x'}),JSON.stringify({v:1,kind:'message',text:'x',url:'https://other.invalid'}),JSON.stringify({v:1,kind:'message',text:'x'.repeat(2001)}),JSON.stringify({v:1,kind:'message',title:'x'.repeat(121),text:'x'}),JSON.stringify({v:1,kind:'message',text:'\u0000'})])assert.equal((await ingress(n,a,id,invalid)).status,400);
  const tooBig='x'.repeat(RECEIVER_LIMITS.bodyBytes+1);
  assert.equal((await ingress(n,a,id,tooBig,{headers:{'Content-Length':String(tooBig.length)}})).status,413);
  const stream=new ReadableStream({start(c){c.enqueue(new Uint8Array(12000));c.enqueue(new Uint8Array(5000));c.close();}});
  assert.equal((await ingress(n,a,id,tooBig,{stream})).status,413);
  assert.equal(count(n),0);assert.equal((await ingress(n,a,id,raw)).status,202);
 }finally{n.close();}
});
test('idempotency, distinct sources, conflict, concurrent retries, no personal data modification or outbound fetch',async()=>{
 const n=makeNode();const beforeFetch=globalThis.fetch;let outgoing=0;globalThis.fetch=async()=>{outgoing++;throw Error('No outbound network permitted');};
 try{
  const cid='c'.repeat(32);n.local.prepare('INSERT INTO contacts(id,peer,secret,name,created) VALUES(?,?,?,?,?)').run(cid,'https://peer.synthetic.workers.dev','e'.repeat(64),'Personal',1);
  const original=await result(await state(n),200),a=await create(n,'A'),b=await create(n,'B'),raw=payload('<script>alert(1)</script>'),id=eventId(1);
  const replies=await Promise.all(Array.from({length:12},()=>ingress(n,a,id,raw)));
  assert.equal(replies.filter(r=>r.status===202).length,1);assert.equal(replies.filter(r=>r.status===200).length,11);assert.equal(count(n),1);
  assert.equal((await ingress(n,a,id,payload('different'))).status,409);
  assert.equal((await ingress(n,b,id,raw)).status,202);assert.equal(count(n),2);
  const again=await result(await ingress(n,a,id,raw),200);assert.deepEqual(again,{ok:true,duplicate:true});
  const conflict=await Promise.all([ingress(n,a,eventId(2),payload('one')),ingress(n,a,eventId(2),payload('two'))]);
  assert.deepEqual(conflict.map(r=>r.status).sort(),[202,409]);
  const displayed=await feed(n,a.id);assert.ok(displayed.some(e=>e.body==='<script>alert(1)</script>'));assert.ok(displayed.every(e=>e.source_id===a.id&&e.source_name==='A'));
  assert.deepEqual((await result(await state(n),200)).contacts,original.contacts);
  assert.equal(n.local.prepare('SELECT count(*) n FROM messages').get().n,0);assert.equal(n.local.prepare('SELECT count(*) n FROM e2ee_keys').get().n,0);
  const ctx=await worker.fetch(new Request(origin+'/api/gpt-context',{method:'POST',headers:{Authorization:'Bearer '+owner,'Content-Type':'application/json'},body:JSON.stringify({contact:cid,prompt:'Synthetic'})}),n.env);
  assert.equal(ctx.status,200);assert.ok(!(await ctx.text()).includes('<script>'));assert.equal(outgoing,0);
 }finally{globalThis.fetch=beforeFetch;n.close();}
});
test('filter tombstones, explicit clear preserves replay defense and content privacy, retention pruning',async()=>{
 const n=makeNode();try{
  const a=await create(n,'A','notification',['Blocked']),id=eventId(1),raw=payload('BLOCKED');
  assert.deepEqual(await result(await ingress(n,a,id,raw),202),{ok:true,duplicate:false});assert.equal((await feed(n)).length,0);
  assert.deepEqual(await result(await ingress(n,a,id,raw),200),{ok:true,duplicate:true});
  assert.equal((await ingress(n,a,eventId(2),payload('Normal message','message'))).status,202);assert.equal(n.local.prepare('SELECT outcome FROM receiver_events WHERE event_id=?').get(eventId(2)).outcome,'filtered');assert.equal((await result(await call(n,'sources'),200)).sources[0].filteredCount,2);
  const keep=payload('Short secret text');assert.equal((await ingress(n,a,eventId(3),keep)).status,202);assert.equal((await feed(n)).length,1);
  assert.equal((await call(n,'clear',{id:a.id,confirm:false})).status,400);
  assert.equal((await result(await call(n,'clear',{id:a.id,confirm:true}),200)).cleared,1);
  assert.equal((await feed(n)).length,0);
  const saved=n.local.prepare('SELECT * FROM receiver_events WHERE event_id=?').get(eventId(3));assert.equal(saved.body,null);assert.equal(saved.title,null);assert.notEqual(saved.digest,createHash('sha256').update(keep).digest('hex'));
  assert.equal((await ingress(n,a,eventId(3),keep)).status,200);assert.equal((await ingress(n,a,eventId(3),payload('changed'))).status,409);assert.equal((await feed(n)).length,0);
  assert.equal((await call(n,'configure',{id:a.id,name:'A',allowedKind:'both',blockedTerms:[]})).status,200);
  assert.equal((await ingress(n,a,id,raw)).status,200);assert.equal((await feed(n)).length,0);
  n.local.prepare('UPDATE receiver_events SET received_at=? WHERE event_id=?').run(Date.now()-RECEIVER_LIMITS.retentionMs-1000,id);
  await pruneReceiverEvents(n.env.DB);assert.equal(n.local.prepare('SELECT count(*) n FROM receiver_events WHERE event_id=?').get(id).n,0);
 }finally{n.close();}
});
test('rotate and revoke separately, races against rotation/configuration fail closed, deletion only after revoke',async()=>{
 const n=makeNode();try{
  const a=await create(n),id=eventId(1),raw=payload();assert.equal((await ingress(n,a,id,raw)).status,202);
  assert.equal((await call(n,'delete',{id:a.id,confirm:true})).status,409);
  const rotated=await result(await call(n,'rotate',{id:a.id,confirm:true}),200);assert.notEqual(rotated.secret,a.secret);assert.equal(rotated.id,a.id);
  assert.equal((await ingress(n,a,eventId(2),raw)).status,403);assert.equal((await ingress(n,rotated,id,raw)).status,200);
  n.hook(db=>db.prepare('UPDATE receiver_sources SET generation=?,revision=revision+1 WHERE id=?').run('d'.repeat(64),a.id));
  assert.equal((await ingress(n,rotated,eventId(2),raw)).status,403);assert.equal(count(n),1);
  const current=await result(await call(n,'rotate',{id:a.id,confirm:true}),200);
  n.hook(db=>db.prepare('UPDATE receiver_sources SET revision=revision+1,allowed_kind=? WHERE id=?').run('message',a.id));
  assert.equal((await ingress(n,current,eventId(3),raw)).status,409);
  assert.equal((await ingress(n,current,eventId(3),raw)).status,202);assert.equal(n.local.prepare('SELECT outcome FROM receiver_events WHERE event_id=?').get(eventId(3)).outcome,'filtered');
  assert.equal((await call(n,'revoke',{id:a.id,confirm:false})).status,400);
  assert.equal((await call(n,'revoke',{id:a.id,confirm:true})).status,200);
  assert.equal((await ingress(n,current,eventId(4),raw)).status,403);
  assert.equal((await call(n,'delete',{id:a.id,confirm:true})).status,200);assert.equal(count(n),0);
  const newSource=await create(n);assert.notEqual(newSource.id,a.id);assert.equal((await ingress(n,current,eventId(4),raw)).status,403);
 }finally{n.close();}
});
test('atomic hour quota applies even to filtered items; exact duplicate does not consume another slot',async()=>{
 const n=makeNode();try{
  const a=await create(n,'A','message'),raw=payload('filtered notification');
  const rs=await Promise.all(Array.from({length:RECEIVER_LIMITS.sourceHour+5},(_,i)=>ingress(n,a,eventId(i+1),raw)));
  assert.equal(rs.filter(r=>r.status===202).length,RECEIVER_LIMITS.sourceHour);assert.equal(rs.filter(r=>r.status===429).length,5);assert.equal(count(n),60);
  const row=n.local.prepare('SELECT event_id FROM receiver_events LIMIT 1').get();assert.equal((await ingress(n,a,row.event_id,raw)).status,200);assert.equal((await feed(n)).length,0);
 }finally{n.close();}
});
function seed(n,source,num,receivedAt,start=1000){
 const insert=n.local.prepare("INSERT INTO receiver_events(source_id,event_id,digest,kind,title,body,outcome,visible,received_at) VALUES(?,?,?,'message',NULL,NULL,'filtered',0,?)");
 n.local.exec('BEGIN');try{for(let i=0;i<num;i++)insert.run(source,eventId(start+i),'1'.repeat(64),receivedAt);n.local.exec('COMMIT');}catch(e){n.local.exec('ROLLBACK');throw e;}
}
test('source daily, global daily and hard total row ceilings, expired rows pruned before acceptance',async()=>{
 const a=makeNode();try{
  const s=await create(a);seed(a,s.id,199,Date.now()-7200000);assert.equal((await ingress(a,s,eventId(1),payload())).status,202);assert.equal((await ingress(a,s,eventId(2),payload())).status,429);
 }finally{a.close();}
 const b=makeNode();try{
  const s=await create(b),t=await create(b),u=await create(b),v=await create(b);
  seed(b,t.id,200,Date.now()-7200000);seed(b,u.id,200,Date.now()-7200000);seed(b,v.id,99,Date.now()-7200000);
  assert.equal((await ingress(b,s,eventId(1),payload())).status,202);assert.equal((await ingress(b,s,eventId(2),payload())).status,429);
 }finally{b.close();}
 const c=makeNode();try{
  const s=await create(c),t=await create(c);seed(c,t.id,2000,Date.now()-2*86400000);
  assert.equal((await ingress(c,s,eventId(1),payload())).status,429);assert.equal(count(c),2000);
  c.local.prepare('UPDATE receiver_events SET received_at=? WHERE source_id=?').run(Date.now()-RECEIVER_LIMITS.retentionMs-1,t.id);
  assert.equal((await ingress(c,s,eventId(1),payload())).status,202);assert.equal(count(c),1);
 }finally{c.close();}
});

test('source filter catalog advertises only signed-received evidence and never changes group or AI gates',async()=>{
 const n=makeNode();try{
  const s=await create(n,'Synthetic source');
  let item=(await result(await call(n,'sources'),200)).sources[0];assert.equal(item.lastReceived,0);assert.equal(item.active,true);
  assert.equal((await ingress(n,s,eventId(1),payload())).status,202);
  item=(await result(await call(n,'sources'),200)).sources[0];assert.ok(item.lastReceived>0);
  assert.equal((await call(n,'revoke',{id:s.id,confirm:true})).status,200);item=(await result(await call(n,'sources'),200)).sources[0];assert.equal(item.active,false);
  const headers={Authorization:'Bearer '+owner,'Content-Type':'application/json'};
  assert.equal((await worker.fetch(new Request(origin+'/api/ai-dialogs/list',{headers}),n.env)).status,404);
  assert.equal((await worker.fetch(new Request(origin+'/api/groups/list',{method:'POST',headers,body:'{}'}),n.env)).status,404);
  assert.equal(n.local.prepare('SELECT count(*) n FROM ai_dialog_turns').get().n,0);
  assert.equal(n.local.prepare('SELECT count(*) n FROM gm_groups').get().n,0);
 }finally{n.close();}
});

test('IoT signed battery/leak events, owner-only urgency, categories, type filters, mute and filtered privacy',async()=>{
 const n=makeNode();try{
  const device=await result(await call(n,'create',{name:'Датчик',allowedKind:'both',blockedTerms:['ignore'],category:'device',deliveryMode:'priority',priorityTerms:['Протечка']}),201);
  const service=await result(await call(n,'create',{name:'CRM',allowedKind:'both',blockedTerms:[],category:'service',deliveryMode:'muted',priorityTerms:[]}),201);
  assert.equal((await ingress(n,device,eventId(1),payload('Батарея 15%'))).status,202);
  assert.equal((await ingress(n,device,eventId(2),payload('Протечка'))).status,202);
  assert.equal((await ingress(n,device,eventId(3),payload('Протечка ignore'))).status,202);
  assert.equal((await ingress(n,service,eventId(2),payload('Счёт','message'))).status,202);
  assert.equal((await ingress(n,service,eventId(3),JSON.stringify({v:1,kind:'notification',text:'urgent',priority:'urgent'}))).status,400);
  const urgent=(await result(await call(n,'feed?category=device&kind=notification&priority=urgent&unread=1'),200)).events;
  assert.equal(urgent.length,1);assert.equal(urgent[0].body,'Протечка');assert.equal(urgent[0].read_at,null);
  const normal=(await result(await call(n,'feed?source='+device.id+'&priority=normal'),200)).events;assert.equal(normal[0].body,'Батарея 15%');
  assert.equal((await result(await call(n,'feed?mode=muted'),200)).events[0].body,'Счёт');
  for(const q of ['category=bad','category=device&category=service','kind=both','priority=high','unread=0','mode=push','unknown=1'])assert.equal((await call(n,'feed?'+q)).status,400);
  const sources=(await result(await call(n,'sources'),200)).sources;
  assert.equal(sources.find(s=>s.id===device.id).unreadCount,2);assert.equal(sources.find(s=>s.id===device.id).urgentCount,1);
  const tomb=n.local.prepare('SELECT title,body,priority,visible FROM receiver_events WHERE source_id=? AND event_id=?').get(device.id,eventId(3));
  assert.deepEqual({...tomb},{title:null,body:null,priority:'normal',visible:0});
  assert.equal((await call(n,'summary',undefined,'bad')).status,401);
  const digest=(await result(await call(n,'summary'),200)).summary;
  assert.equal(digest.find(x=>x.source_id===device.id).count,2);assert.equal(digest.find(x=>x.source_id===device.id).urgent_count,1);
  assert.ok(!JSON.stringify(digest).includes('Протечка'));
 }finally{n.close();}
});

test('mark shown read is explicit, scoped by source and IDs, idempotent, and never consumes a later event',async()=>{
 const n=makeNode();try{
  const a=await create(n,'A'),b=await create(n,'B');
  for(const s of [a,b])assert.equal((await ingress(n,s,eventId(1),payload())).status,202);
  const shown=(await feed(n,a.id)).map(x=>x.event_id);
  assert.equal((await ingress(n,a,eventId(2),payload('arrives later'))).status,202);
  assert.equal((await call(n,'mark-read',{id:a.id,eventIds:shown},'bad')).status,401);
  assert.equal((await call(n,'mark-read',{id:a.id,eventIds:[shown[0],shown[0]]})).status,400);
  assert.equal((await result(await call(n,'mark-read',{id:a.id,eventIds:shown}),200)).marked,1);
  assert.equal((await result(await call(n,'mark-read',{id:a.id,eventIds:shown}),200)).marked,0);
  const unread=(await result(await call(n,'feed?unread=1'),200)).events;
  assert.deepEqual(unread.map(e=>[e.source_id,e.event_id]).sort(),[[a.id,eventId(2)],[b.id,eventId(1)]].sort());
  assert.equal((await result(await call(n,'clear',{id:a.id,confirm:true}),200)).cleared,2);
  assert.equal(n.local.prepare('SELECT count(*) n FROM receiver_events WHERE source_id=? AND read_at IS NOT NULL').get(a.id).n,0);
  assert.equal((await ingress(n,a,eventId(1),payload())).status,200);assert.equal((await feed(n,a.id)).length,0);
 }finally{n.close();}
});

test('configuration category/mode/terms are bounded, legacy configure keeps preferences, new rules guard revision',async()=>{
 const n=makeNode();try{
  const base={name:'Device',allowedKind:'both',blockedTerms:[]};
  for(const attrs of [{category:'arbitrary'},{deliveryMode:'push'},{priorityTerms:['x'.repeat(41)]},{priorityTerms:['']},{priorityTerms:'leak'}])assert.equal((await call(n,'create',{...base,...attrs})).status,400);
  const s=await result(await call(n,'create',{...base,category:'device',deliveryMode:'digest',priorityTerms:['Battery']}),201);
  await result(await call(n,'configure',{...base,id:s.id}),200);
  let row=(await result(await call(n,'sources'),200)).sources[0];
  assert.equal(row.category,'device');assert.equal(row.deliveryMode,'digest');assert.deepEqual(row.priorityTerms,['battery']);
  n.hook(db=>db.prepare('UPDATE receiver_sources SET revision=revision+1,priority_terms=? WHERE id=?').run('["leak"]',s.id));
  assert.equal((await ingress(n,s,eventId(1),payload('battery'))).status,409);
  assert.equal((await ingress(n,s,eventId(1),payload('battery'))).status,202);
  assert.equal((await feed(n,s.id))[0].priority,'normal');
 }finally{n.close();}
});

test('late 0027 preserves installed 0026 events, source HMAC inputs and dedupe; old visible history starts read',()=>{
 const db=new DatabaseSync(':memory:');try{
  db.exec(files.filter(x=>!x.startsWith('0027_')).map(x=>readFileSync(new URL(x,dir),'utf8')).join('\n'));
  const sid=eventId(1),eid=eventId(2),time=Date.now();
  db.prepare('INSERT INTO receiver_sources(id,name,generation,active,allowed_kind,blocked_terms,created,changed) VALUES(?,?,?,?,?,?,?,?)').run(sid,'Legacy','a'.repeat(64),1,'both','[]',time,time);
  db.prepare('INSERT INTO receiver_events(source_id,event_id,digest,kind,title,body,outcome,visible,received_at) VALUES(?,?,?,?,?,?,?,?,?)').run(sid,eid,'b'.repeat(64),'message','Old','Legacy event','accepted',1,time);
  db.exec(readFileSync(new URL('0027_receiver_inbox_preferences.sql',dir),'utf8'));
  const source=db.prepare('SELECT * FROM receiver_sources').get(),event=db.prepare('SELECT * FROM receiver_events').get();
  assert.equal(source.category,'service');assert.equal(source.delivery_mode,'quiet');assert.equal(source.generation,'a'.repeat(64));assert.equal(source.revision,0);
  assert.equal(event.read_at,time);assert.equal(event.digest,'b'.repeat(64));assert.equal(event.body,'Legacy event');assert.equal(event.priority,'normal');
 }finally{db.close();}
});

test('QA: the copied notification example silently filters on a message-only configured source',async()=>{
 const n=makeNode();try{
  const a=await create(n,'QA','message');
  const raw='{"v":1,"kind":"notification","title":"Test","text":"Synthetic event"}';
  assert.deepEqual(await result(await ingress(n,a,eventId(1),raw),202),{ok:true,duplicate:false});
  assert.equal((await feed(n,a.id)).length,0);
  assert.equal((await result(await call(n,'sources'),200)).sources[0].lastReceived,0);
  assert.equal((await result(await call(n,'sources'),200)).sources[0].filteredCount,1);
  const matching=raw.replace('"notification"','"message"');
  assert.equal((await ingress(n,a,eventId(2),matching)).status,202);
  assert.equal((await feed(n,a.id)).length,1);
 }finally{n.close();}
});
