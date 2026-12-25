import {test} from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync,readdirSync} from 'node:fs';
import worker from '../src/worker.js';
const dir=new URL('../migrations/',import.meta.url),schema=readdirSync(dir).sort().map(f=>readFileSync(new URL(f,dir),'utf8')).join('\n');
const cid=n=>n.toString(16).padStart(32,'0');
function makeNode(label,initialSchema=schema){
 const local=new DatabaseSync(':memory:');local.exec(initialSchema);
 const db={prepare(q){let args=[];const stmt=local.prepare(q);const wrapped={bind(...a){args=a;return wrapped;},first:async()=>stmt.get(...args),all:async()=>({results:stmt.all(...args)}),run:async()=>stmt.run(...args),sync:()=>stmt.run(...args)};return wrapped;},batch:async stmts=>{local.exec('BEGIN');try{const result=stmts.map(s=>s.sync());local.exec('COMMIT');return result;}catch(e){local.exec('ROLLBACK');throw e;}}};
 const origin='https://'+label+'.calltest.workers.dev',key=label.repeat(32),env={DB:db,OWNER_KEY:key};return {origin,key,env,local};
}
const call=(n,path,body,key=n.key)=>worker.fetch(new Request(n.origin+path,{method:body===undefined?'GET':'POST',headers:{authorization:'Bearer '+key,'content-type':'application/json'},body:body===undefined?undefined:JSON.stringify(body)}),n.env);
const ok=async r=>{assert.equal(r.status,200,await r.clone().text());return r.json();};
async function pair(t){
 const a=makeNode('a'),b=makeNode('b'),nodes=new Map([[a.origin,a],[b.origin,b]]),orig=globalThis.fetch;
 globalThis.fetch=async(url,init)=>{const n=nodes.get(new URL(url).origin);if(!n)throw Error('isolated network');return worker.fetch(new Request(url,init),n.env);};
 t.after(()=>{globalThis.fetch=orig;a.local.close();b.local.close();});
 await ok(await call(a,'/api/profile',{name:'A'}));await ok(await call(b,'/api/profile',{name:'B'}));
 const invite=await ok(await call(a,'/api/invite',{})),contact=(await ok(await call(b,'/api/connect',{link:invite.link}))).id;
 return {a,b,contact};
}
const send=(n,contact,callId,kind,mode='audio')=>call(n,'/api/call-send',{contact,callId,kind,mode,sdp:kind==='hangup'?'':'v=0\r\na=candidate:synthetic'});
const events=async n=>(await ok(await call(n,'/api/call-events'))).events;
const ack=(n,contact,callId,kind)=>call(n,'/api/call-ack',{contact,callId,kind});

test('stage 1 worker: ACK scrubs SDP, duplicate offer and answer stay suppressed, old query sees only pending',async t=>{
 const {a,b,contact}=await pair(t),id=cid(1);
 await ok(await send(a,contact,id,'offer'));await ok(await send(a,contact,id,'offer'));
 assert.equal((await events(b)).length,1);
 await ok(await ack(b,contact,id,'offer'));await ok(await ack(b,contact,id,'offer'));
 assert.equal((await events(b)).length,0);
 const marker=b.local.prepare('SELECT * FROM call_event_markers').get();assert.equal(marker.kind,'offer');assert.equal(marker.sdp,undefined);assert.equal(b.local.prepare('SELECT count(*) n FROM call_events').get().n,0);
 await ok(await send(a,contact,id,'offer'));assert.equal((await events(b)).length,0);
 await ok(await send(b,contact,id,'answer'));await ok(await ack(a,contact,id,'answer'));await ok(await send(b,contact,id,'answer'));assert.equal((await events(a)).length,0);
 await ok(await send(a,contact,id,'hangup'));assert.equal((await events(b))[0].kind,'hangup');await ok(await ack(b,contact,id,'hangup'));
 await ok(await send(a,contact,id,'hangup'));assert.equal((await events(b)).length,0);
 const late=await send(a,contact,id,'offer');assert.equal(late.status,502);assert.equal((await late.json()).call_code,'SIGNAL-CLOSED');
 // Old worker's original query still returns no acknowledged marker.
 assert.equal(b.local.prepare('SELECT count(*) n FROM call_events WHERE created>?').get(Date.now()-90000).n,0);
 // Retention expired only after 90s; new request physically deletes old rows.
 b.local.prepare('UPDATE call_event_markers SET created=?').run(Date.now()-91000);
 await ok(await send(a,contact,cid(2),'offer'));assert.equal(b.local.prepare('SELECT count(*) n FROM call_event_markers').get().n,0);
});

test('stage 1 worker: hangup before offer, mixed pending events and race leave terminal marker, no stale SDP',async t=>{
 const {a,b,contact}=await pair(t),id=cid(3);
 await ok(await send(a,contact,id,'hangup'));
 assert.equal((await send(a,contact,id,'offer')).status,502);assert.deepEqual((await events(b)).map(e=>e.kind),['hangup']);
 await ok(await ack(b,contact,id,'hangup'));
 assert.equal((await send(a,contact,id,'answer')).status,502);assert.equal((await events(b)).length,0);
 const id2=cid(4);await ok(await send(a,contact,id2,'offer'));await ok(await send(a,contact,id2,'hangup'));
 assert.deepEqual((await events(b)).map(e=>e.kind),['hangup']);assert.equal(b.local.prepare("SELECT count(*) n FROM call_events WHERE call_id=? AND sdp<>''").get(id2).n,0);
 await ok(await ack(b,contact,id2,'hangup'));
 const id3=cid(5);await Promise.all([send(a,contact,id3,'offer'),send(a,contact,id3,'hangup')]);
 assert.deepEqual((await events(b)).filter(e=>e.callId===id3).map(e=>e.kind),['hangup']);
 assert.equal((await send(a,contact,id3,'offer')).status,502);
});

test('stage 1 worker: hangup still works under pending cap, invalid peer isolated, TTL and additive old schema',async t=>{
 const {a,b,contact}=await pair(t);
 for(let i=10;i<40;i++)await ok(await send(a,contact,cid(i),'offer'));
 const excess=await send(a,contact,cid(40),'offer');assert.equal((await excess.json()).call_code,'SIGNAL-BUSY');
 await ok(await send(a,contact,cid(10),'hangup'));assert.equal((await events(b)).find(e=>e.callId===cid(10)).kind,'hangup');
 const bad=await call(b,'/federation/call',{id:contact,from:a.origin,callId:cid(41),mode:'audio',kind:'offer',sdp:'v=0'},'0'.repeat(64));assert.equal(bad.status,403);
 b.local.prepare('UPDATE call_events SET created=?').run(Date.now()-91000);assert.equal((await events(b)).length,0);
 await ok(await send(a,contact,cid(42),'offer'));assert.equal(b.local.prepare('SELECT count(*) n FROM call_events').get().n,1);
 // A pre-stage worker INSERT with the six original columns still succeeds.
 b.local.prepare('INSERT INTO call_events(contact,call_id,kind,mode,sdp,created) VALUES(?,?,?,?,?,?)').run(contact,cid(43),'offer','video','v=0',Date.now());
 assert.ok((await events(b)).some(x=>x.callId===cid(43)));
});

test('1.9.8 existing migration 0022 then late reserved 0018 preserves history, pending SDP, sync revision and old trigger semantics',async t=>{
 const already=readdirSync(dir).filter(f=>f.endsWith('.sql')&&!f.startsWith('0018_')).sort();
 const n=makeNode('late',already.map(f=>readFileSync(new URL(f,dir),'utf8')).join('\n'));t.after(()=>n.local.close());
 assert.ok(already.includes('0022_sync_revision.sql'));
 await ok(await call(n,'/api/profile',{name:'Legacy fixture'}));
 const contact=cid(200),callId=cid(201),messageId=cid(202);
 n.local.prepare('INSERT INTO contacts(id,secret,peer,name,created) VALUES(?,?,?,?,?)').run(contact,'a'.repeat(64),'https://old.synthetic.workers.dev','Old',Date.now());
 n.local.prepare("INSERT INTO messages(contact,id,direction,body,created,delivered) VALUES(?,?,'in',?,?,1)").run(contact,messageId,'existing history',Date.now());
 n.local.prepare('INSERT INTO call_events(contact,call_id,kind,mode,sdp,created) VALUES(?,?,?,?,?,?)').run(contact,callId,'offer','video','v=0',Date.now());
 const before=await ok(await call(n,'/api/sync')),history=n.local.prepare('SELECT * FROM messages').all();
 n.local.exec(readFileSync(new URL('0018_call_event_lifecycle.sql',dir),'utf8'));
 const after=await ok(await call(n,'/api/sync'));assert.equal(after.token,before.token);
 assert.deepEqual(n.local.prepare('SELECT * FROM messages').all(),history);
 assert.deepEqual((await events(n)).map(e=>e.kind),['offer']);
 await ok(await ack(n,contact,callId,'offer'));
 assert.equal((await events(n)).length,0);assert.equal(n.local.prepare('SELECT count(*) n FROM call_event_markers').get().n,1);
 const next=await ok(await call(n,'/api/sync'));assert.ok(next.revision>after.revision);
 assert.deepEqual(n.local.prepare('SELECT * FROM messages').all(),history);
});
