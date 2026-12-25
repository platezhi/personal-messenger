import {test} from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync,readdirSync} from 'node:fs';
import worker from '../src/worker.js';
const migrationDir=new URL('../migrations/',import.meta.url),files=readdirSync(migrationDir).filter(f=>f.endsWith('.sql')).sort();
const schema=(old=false)=>files.filter(f=>!old||!f.startsWith('0023_')).map(f=>readFileSync(new URL(f,migrationDir),'utf8')).join('\n');
const id=n=>n.toString(16).padStart(32,'0');
function makeNode(label,old=false){
 const local=new DatabaseSync(':memory:');local.exec('PRAGMA foreign_keys=ON;'+schema(old));
 const db={prepare(q){let args=[];const stmt=local.prepare(q);const wrapped={bind(...a){args=a;return wrapped;},first:async()=>stmt.get(...args),all:async()=>({results:stmt.all(...args)}),run:async()=>stmt.run(...args),sync:()=>stmt.run(...args)};return wrapped;},batch:async stmts=>{local.exec('BEGIN');try{const r=stmts.map(s=>s.sync());local.exec('COMMIT');return r;}catch(e){local.exec('ROLLBACK');throw e;}}};
 const origin='https://'+label+'.callhistory.workers.dev',key=label.repeat(32);return {origin,key,env:{DB:db,OWNER_KEY:key},local};
}
const call=(n,path,body,key=n.key)=>worker.fetch(new Request(n.origin+path,{method:body===undefined?'GET':'POST',headers:{authorization:'Bearer '+key,'content-type':'application/json'},body:body===undefined?undefined:JSON.stringify(body)}),n.env);
const ok=async r=>{assert.equal(r.status,200,await r.clone().text());return r.json();};
async function pair(t,old=false){
 const a=makeNode('a'),b=makeNode('b',old),nodes=new Map([[a.origin,a],[b.origin,b]]),prior=globalThis.fetch;
 globalThis.fetch=async(url,init)=>{const n=nodes.get(new URL(url).origin);if(!n)throw Error('isolated network');return worker.fetch(new Request(url,init),n.env);};
 t.after(()=>{globalThis.fetch=prior;a.local.close();b.local.close();});
 await ok(await call(a,'/api/profile',{name:'A'}));await ok(await call(b,'/api/profile',{name:'B'}));
 const invite=await ok(await call(a,'/api/invite',{})),contact=(await ok(await call(b,'/api/connect',{link:invite.link}))).id;return {a,b,contact};
}
const send=(n,contact,callId,kind,mode='audio')=>call(n,'/api/call-send',{contact,callId,kind,mode,sdp:kind==='hangup'?'':'v=0\r\na=candidate:private-synthetic-SDP'});
const history=async n=>(await ok(await call(n,'/api/call-history'))).calls;
const find=async(n,x)=>(await history(n)).find(r=>r.callId===x);
const finish=(n,contact,callId,outcome=null,connectedMs=null)=>call(n,'/api/call-history-report',{contact,callId,event:'finished',outcome,connectedMs});
test('owner-only journal: actual offer produces one row per peer, duplicate suppressed; answer/hangup are not connection proof',async t=>{
 const {a,b,contact}=await pair(t),c=id(1);
 assert.deepEqual(await history(a),[]);assert.deepEqual(await history(b),[]);
 assert.equal((await call(a,'/api/call-history',undefined,'bad')).status,401);
 assert.equal((await call(a,'/api/call-history-clear',{confirm:true},'bad')).status,401);
 assert.equal((await finish(a,contact,id(999))).status,404);
 await ok(await send(a,contact,c,'offer','video'));await ok(await send(a,contact,c,'offer','video'));
 const out=await find(a,c),incoming=await find(b,c);assert.equal(out.direction,'out');assert.equal(incoming.direction,'in');assert.equal(out.mode,'video');assert.equal(incoming.mode,'video');assert.ok(out.signaled_at);assert.equal(incoming.connected_ms,null);
 assert.equal((await history(a)).length,1);assert.equal((await history(b)).length,1);
 assert.ok(!JSON.stringify(await history(b)).includes('private-synthetic-SDP'));assert.ok(!JSON.stringify(await history(b)).includes('workers.dev'));
 await ok(await send(b,contact,c,'answer','video'));await ok(await send(a,contact,c,'hangup','video'));
 for(const n of [a,b]){const row=await find(n,c);assert.ok(row.answered_at);assert.ok(row.ended_at);assert.equal(row.connected_at,null);assert.equal(row.connected_ms,null);assert.equal(row.outcome,null);}
 assert.equal((await finish(b,contact,c,'missed')).status,409);
 // A terminal event with no prior offer is not an actual history entry.
 await ok(await send(a,contact,id(2),'hangup'));assert.equal(await find(a,id(2)),undefined);assert.equal(await find(b,id(2)),undefined);
});
test('explicit owner observations distinguish true missed, declined, cancelled, unanswered and errors without exposing diagnostics',async t=>{
 const {a,b,contact}=await pair(t);
 for(let i=10;i<15;i++)await ok(await send(a,contact,id(i),'offer'));
 assert.equal((await finish(a,contact,id(10),'missed')).status,409);
 assert.equal((await finish(b,contact,id(10),'missed',100)).status,409);
 await ok(await finish(b,contact,id(10),'missed'));assert.equal((await find(b,id(10))).outcome,'missed');
 await ok(await finish(b,contact,id(11),'declined'));assert.equal((await find(b,id(11))).outcome,'declined');
 await ok(await finish(a,contact,id(12),'cancelled'));assert.equal((await find(a,id(12))).outcome,'cancelled');
 await ok(await finish(a,contact,id(13),'unanswered'));assert.equal((await find(a,id(13))).outcome,'unanswered');
 await ok(await finish(b,contact,id(14),'failed'));assert.equal((await find(b,id(14))).outcome,'failed');
 assert.equal((await call(b,'/api/call-history-report',{contact,callId:id(14),event:'finished',outcome:'failed',sdp:'must never store'})).status,400);
 // A later factual answer takes precedence over a speculative local timeout.
 await ok(await send(b,contact,id(13),'answer'));assert.equal((await find(a,id(13))).outcome,null);assert.ok((await find(a,id(13))).answered_at);
});
test('duration is only explicit observed connected time, bounded, monotonic, not inferred from timestamps',async t=>{
 const {a,b,contact}=await pair(t),c=id(20);await ok(await send(a,contact,c,'offer'));assert.equal((await finish(a,contact,c,null,100)).status,409);assert.equal((await call(a,'/api/call-history-report',{contact,callId:c,event:'connected'})).status,409);await ok(await send(b,contact,c,'answer'));
 a.local.prepare('UPDATE call_history SET created=? WHERE call_id=?').run(Date.now()-10000,c);
 await ok(await call(a,'/api/call-history-report',{contact,callId:c,event:'connected'}));
 await ok(await finish(a,contact,c,null,4500));await ok(await finish(a,contact,c,null,3000));
 let row=await find(a,c);assert.ok(row.connected_at);assert.equal(row.connected_ms,4500);
 await ok(await send(b,contact,c,'hangup'));assert.equal((await find(b,c)).connected_ms,null);assert.equal((await find(a,c)).connected_ms,4500);
 assert.equal((await finish(a,contact,c,null,-1)).status,400);assert.equal((await finish(a,contact,c,null,86400001)).status,400);
 await ok(await finish(a,contact,c,null,500000));row=await find(a,c);assert.ok(row.connected_ms<=Date.now()-row.created);
 assert.equal((await finish(a,contact,c,'unanswered')).status,409);
});
test('migration is additive, does not reconstruct old pending signals or old history, clear preserves messages, usage, contact and signaling',async t=>{
 const {a,b,contact}=await pair(t,true),c=id(30);
 await ok(await send(a,contact,c,'offer')); // older schema still signals successfully
 const messages=await ok(await call(a,'/api/send',{contact,id:id(31),text:'history remains'}));assert.ok(messages.delivered);
 const oldEvents=b.local.prepare('SELECT * FROM call_events').all(),oldMessages=b.local.prepare('SELECT * FROM messages').all();
 b.local.exec(readFileSync(new URL('0023_call_history.sql',migrationDir),'utf8'));
 assert.deepEqual(await history(b),[]);assert.deepEqual(b.local.prepare('SELECT * FROM call_events').all(),oldEvents);
 assert.deepEqual(b.local.prepare('SELECT * FROM messages').all(),oldMessages);
 const next=id(32);await ok(await send(a,contact,next,'offer'));await ok(await call(b,'/api/call-usage',{contact,callId:next,month:new Date().toISOString().slice(0,7),bytes:100}));
 assert.equal((await call(b,'/api/call-history-clear',{})).status,400);assert.equal((await history(b)).length,1);
 await ok(await call(b,'/api/call-history-clear',{confirm:true}));assert.deepEqual(await history(b),[]);assert.equal(b.local.prepare('SELECT count(*) n FROM call_usage').get().n,1);
 assert.deepEqual(b.local.prepare('SELECT * FROM messages').all(),oldMessages);
 assert.equal(b.local.prepare('SELECT count(*) n FROM contacts').get().n,1);
 await ok(await send(a,contact,next,'offer'));assert.deepEqual(await history(b),[]);assert.equal((await finish(b,contact,next)).status,404);
 await ok(await send(a,contact,id(33),'offer'));assert.equal((await history(b)).length,1);
});
test('physical retention limits history to 200 rows and 30 days; contact deletion cascades only its journal',async t=>{
 const {a,contact}=await pair(t),insert=a.local.prepare("INSERT INTO call_history(contact,call_id,direction,mode,created) VALUES(?,?,'out','audio',?)");
 for(let i=100;i<350;i++)insert.run(contact,id(i),Date.now()-i);insert.run(contact,id(999),Date.now()-31*86400000);
 assert.equal((await history(a)).length,200);assert.equal(a.local.prepare('SELECT count(*) n FROM call_history').get().n,200);assert.equal(await find(a,id(999)),undefined);
 await ok(await call(a,'/api/remove',{id:contact}));assert.deepEqual(await history(a),[]);
});
