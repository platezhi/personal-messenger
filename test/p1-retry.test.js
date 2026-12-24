import {test} from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync,readdirSync} from 'node:fs';
import worker from '../src/worker.js';

const migrations=new URL('../migrations/',import.meta.url);
const scripts=readdirSync(migrations).filter(name=>name.endsWith('.sql')).sort();
const schema=scripts.map(name=>readFileSync(new URL(name,migrations),'utf8')).join('\n');
const sql=(n,q,...args)=>n.local.prepare(q).get(...args);
const item=(n,contact,id)=>sql(n,'SELECT * FROM messages WHERE contact=? AND id=?',contact,id);
const success=async p=>{const r=await p;assert.equal(r.status,200,await r.clone().text());return r.json();};
const call=(n,p,b)=>worker.fetch(new Request(n.origin+p,{method:b===undefined?'GET':'POST',headers:{authorization:'Bearer '+n.key,'content-type':'application/json'},body:b===undefined?undefined:JSON.stringify(b)}),n.env);
const mid=n=>n.toString(16).padStart(32,'0');

async function fixture(t){
 const nodes=new Map(),calls=[],offline=new Set(),rejectIds=new Set();
 const realFetch=globalThis.fetch,realNow=Date.now;
 let now=realNow();
 Date.now=()=>now;
 t.after(()=>{globalThis.fetch=realFetch;Date.now=realNow;for(const n of nodes.values())n.local.close();});
 function node(label){
  const origin='https://'+label+'.retry.workers.dev',key=label.repeat(32),local=new DatabaseSync(':memory:');
  local.exec(schema);
  const result={origin,key,local,env:{OWNER_KEY:key,DB:{
   prepare(q){const stmt=local.prepare(q);return {bind(...args){args=args.map(x=>x instanceof ArrayBuffer?new Uint8Array(x):x);return {first:async()=>stmt.get(...args),all:async()=>({results:stmt.all(...args)}),run:async()=>stmt.run(...args)};}}},
   batch:async statements=>Promise.all(statements.map(s=>s.run()))
  }}};
  nodes.set(origin,result);
  return result;
 }
 const a=node('a'),b=node('b'),c=node('c');
 globalThis.fetch=async(url,init)=>{
  const u=new URL(url),n=nodes.get(u.origin);
  assert.ok(n,'network must remain local');
  let messageId;
  if(u.pathname==='/federation/message')messageId=JSON.parse(init.body).messageId;
  if(u.pathname==='/federation/media-start')messageId=JSON.parse(init.body).messageId;
  if(messageId)calls.push({origin:u.origin,path:u.pathname,messageId});
  if(offline.has(u.origin))throw Error('offline');
  if(rejectIds.has(messageId))return Response.json({error:'simulated reject'},{status:409});
  return worker.fetch(new Request(url,init),n.env);
 };
 for(const n of [a,b,c])await success(call(n,'/api/profile',{name:n.key[0]}));
 async function connect(peer){
  const invite=await success(call(a,'/api/invite',{}));
  return (await success(call(peer,'/api/connect',{link:invite.link}))).id;
 }
 const ab=await connect(b),ac=await connect(c);
 return {a,b,c,ab,ac,calls,offline,rejectIds,tick(ms=1){now+=ms;},retry:()=>success(call(a,'/api/retry',{})),async cron(){
  const tasks=[];
  await worker.scheduled({},a.env,{waitUntil(p){tasks.push(p);}});
  await Promise.all(tasks);
 }};
}

async function text(f,contact,id){f.tick();return success(call(f.a,'/api/send',{contact,id,text:'test '+id}));}
async function stage(f,contact,id){
 f.tick();
 const clear=Uint8Array.of(1,2,3,4),digest=Buffer.from(await crypto.subtle.digest('SHA-256',clear)).toString('hex');
 await success(call(f.a,'/api/media-start',{contact,id,name:'test.bin',mime:'application/octet-stream',size:clear.length,digest}));
 await success(worker.fetch(new Request(f.a.origin+'/api/media-part?'+new URLSearchParams({contact,id,part:0}),{method:'POST',headers:{authorization:'Bearer '+f.a.key,'content-type':'application/octet-stream'},body:clear}),f.a.env));
}
const finish=(f,contact,id)=>success(call(f.a,'/api/media-finish',{contact,id}));

test('due text is fair across contacts, backs off repeated failures, cron resumes after expiry',async t=>{
 const f=await fixture(t);
 f.offline.add(f.b.origin);f.offline.add(f.c.origin);
 for(let n=1;n<=7;n++)assert.equal((await text(f,f.ab,mid(n))).delivered,false);
 assert.equal((await text(f,f.ac,mid(8))).delivered,false);
 f.offline.delete(f.c.origin);f.calls.length=0;
 await f.retry();
 assert.equal(item(f.a,f.ac,mid(8)).delivered,1);
 assert.equal(f.calls.length,5,'bounded to five text attempts in one tick');
 const first=item(f.a,f.ab,mid(1));
 assert.equal(first.retry_attempts,1);assert.equal(first.retry_after,Date.now()+30000);
 await f.retry();
 const count=f.calls.length;
 await f.retry();
 assert.equal(f.calls.length,count,'failures cannot be retried before backoff');
 assert.equal(f.calls.filter(x=>x.origin===f.b.origin).length,7);
 f.tick(30000);await f.retry();
 const second=item(f.a,f.ab,mid(1));
 assert.equal(second.retry_attempts,2);assert.equal(second.retry_after,Date.now()+60000);
 f.offline.delete(f.b.origin);
 f.tick(60000);
 await f.cron();await f.cron();
 assert.equal(sql(f.a,'SELECT COUNT(*) AS n FROM messages WHERE direction=\'out\' AND delivered=0').n,0);
 assert.equal(sql(f.b,'SELECT COUNT(*) AS n FROM messages WHERE contact=?',f.ab).n,7);
});

test('a rejected text backs off without preventing later items in the same chat; overlapping retries dedupe claims',async t=>{
 const f=await fixture(t);
 f.offline.add(f.b.origin);
 for(let n=1;n<=6;n++)await text(f,f.ab,mid(n));
 f.offline.delete(f.b.origin);f.rejectIds.add(mid(1));f.calls.length=0;
 await Promise.all([f.retry(),f.retry()]);
 await f.retry();
 for(let n=2;n<=6;n++)assert.equal(item(f.a,f.ab,mid(n)).delivered,1);
 assert.equal(item(f.a,f.ab,mid(1)).delivered,0);
 for(let n=1;n<=6;n++)assert.equal(f.calls.filter(x=>x.messageId===mid(n)).length,1,'one claim per queued ID');
 assert.equal(sql(f.b,'SELECT COUNT(*) AS n FROM messages WHERE contact=?',f.ab).n,5);
});

test('media retries rotate contacts, defer a stalled attachment and continue later media in the same chat',async t=>{
 const f=await fixture(t);
 for(let n=1;n<=3;n++)await stage(f,f.ab,mid(n));
 await stage(f,f.ac,mid(4));
 f.offline.add(f.b.origin);f.offline.add(f.c.origin);
 for(let n=1;n<=3;n++)assert.equal((await finish(f,f.ab,mid(n))).delivered,false);
 assert.equal((await finish(f,f.ac,mid(4))).delivered,false);
 f.offline.delete(f.c.origin);f.calls.length=0;
 await f.retry();
 assert.equal(f.calls.length,1);assert.equal(f.calls[0].messageId,mid(1));
 await f.retry();
 assert.equal(item(f.a,f.ac,mid(4)).delivered,1,'a reachable second contact is selected ahead of more older media for first contact');
 assert.equal(f.calls.length,2);
 f.offline.delete(f.b.origin);f.rejectIds.add(mid(1));
 await f.retry();await f.retry();
 assert.equal(item(f.a,f.ab,mid(2)).delivered,1);assert.equal(item(f.a,f.ab,mid(3)).delivered,1);
 const count=f.calls.length;
 await f.retry();
 assert.equal(f.calls.length,count,'the failed media does not spin');
 f.tick(30000);await f.retry();
 assert.equal(item(f.a,f.ab,mid(1)).retry_attempts,2);
 assert.equal(item(f.a,f.ab,mid(1)).retry_after,Date.now()+60000);
 f.rejectIds.delete(mid(1));f.tick(60000);await f.retry();
 assert.equal(item(f.a,f.ab,mid(1)).delivered,1);
});

test('queued plaintext and media in a locally protected chat stay in history without blocking unrelated messages',async t=>{
 const f=await fixture(t);
 await stage(f,f.ab,mid(10));
 f.offline.add(f.b.origin);f.offline.add(f.c.origin);
 for(let n=1;n<=6;n++)await text(f,f.ab,mid(n));
 await finish(f,f.ab,mid(10));
 await text(f,f.ac,mid(11));
 await stageAfterRecovery();
 async function stageAfterRecovery(){
  f.offline.delete(f.c.origin);
  await stage(f,f.ac,mid(12));
  f.offline.add(f.c.origin);
  await finish(f,f.ac,mid(12));
  f.offline.delete(f.c.origin);
 }
 f.a.local.prepare('INSERT INTO e2ee_keys(contact,secure) VALUES(?,1)').run(f.ab);
 f.calls.length=0;
 await f.retry();
 assert.equal(item(f.a,f.ac,mid(11)).delivered,1);
 assert.equal(item(f.a,f.ac,mid(12)).delivered,1);
 assert.equal(f.calls.filter(x=>x.origin===f.b.origin).length,0);
 for(const n of [1,2,3,4,5,6,10])assert.equal(item(f.a,f.ab,mid(n)).delivered,0);
});

test('additive retry migration preserves prior message, media and contact history with immediate due defaults',()=>{
 const db=new DatabaseSync(':memory:');
 try{
  const retry='0012_retry_queue.sql';
  db.exec(scripts.filter(n=>n!==retry).map(n=>readFileSync(new URL(n,migrations),'utf8')).join('\n'));
  const contact=mid(1),id=mid(2);
  db.prepare('INSERT INTO contacts(id,secret,peer,created) VALUES(?,?,?,?)').run(contact,'s'.repeat(64),'https://a.retry.workers.dev',1);
  db.prepare("INSERT INTO messages(contact,id,direction,body,created) VALUES(?,?,'out','hello',?)").run(contact,id,2);
  db.exec(readFileSync(new URL(retry,migrations),'utf8'));
  const m=db.prepare('SELECT body,created,delivered,retry_after,retry_attempts FROM messages WHERE id=?').get(id);
  assert.deepEqual({...m},{body:'hello',created:2,delivered:0,retry_after:0,retry_attempts:0});
  const c=db.prepare('SELECT retry_text_last,retry_media_last FROM contacts WHERE id=?').get(contact);
  assert.deepEqual({...c},{retry_text_last:0,retry_media_last:0});
 }finally{db.close();}
});
