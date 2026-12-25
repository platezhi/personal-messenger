import './ui-locale-fixture.js';
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync,readdirSync} from 'node:fs';
import worker from '../src/worker.js';

const code=readFileSync(new URL('../public/app.js',import.meta.url),'utf8');
const from=code.indexOf('// Session-only message cache'),to=code.indexOf('const deployUrl=',from);
assert.ok(from>=0&&to>from);
const source=code.slice(from,to);
const owner='o'.repeat(32),cid='a'.repeat(32),peer='https://peer.cache.workers.dev';
const messageId=n=>n.toString(16).padStart(32,'0');
const row=(n,created=n)=>({id:messageId(n),created,body:'message '+n,direction:'in'});
const sequence=(first,last)=>Array.from({length:last-first+1},(_,i)=>messageId(first+i));
const ids=entry=>entry.items.map(m=>m.id);
const contact=()=>({id:cid,peer,history_revision:0,e2ee_secure:0});
function client(api,contacts=[contact()],decorate=async(_,rows)=>rows){
 return new Function('api','contacts','decorateE2eeMessages','key','active',source+'\nreturn {fetchCachedChat,fetchOlderChat,chatCache,chatFetches,clearChatCache,setKey:v=>key=v,setActive:v=>active=v};')(api,contacts,decorate,owner,cid);
}
function fixture(t){
 const local=new DatabaseSync(':memory:');t.after(()=>local.close());
 const dir=new URL('../migrations/',import.meta.url);
 for(const name of readdirSync(dir).filter(x=>x.endsWith('.sql')).sort())local.exec(readFileSync(new URL(name,dir),'utf8'));
 local.prepare('INSERT INTO contacts(id,secret,peer,name,created) VALUES (?,?,?,?,?)').run(cid,'b'.repeat(64),peer,'Peer',1);
 const insert=local.prepare('INSERT INTO messages(contact,id,direction,body,created,delivered) VALUES(?,?,?,?,?,1)');
 const env={OWNER_KEY:owner,DB:{prepare(q){const stmt=local.prepare(q);return {bind(...args){return {first:async()=>stmt.get(...args),all:async()=>({results:stmt.all(...args)}),run:async()=>stmt.run(...args)};}}}}};
 const calls=[];
 const api=async path=>{
  calls.push(path);
  const res=await worker.fetch(new Request('https://self.cache.workers.dev/api/'+path,{headers:{authorization:'Bearer '+owner}}),env);
  assert.equal(res.status,200,await res.clone().text());return res.json();
 };
 const seed=(first,last,created=n=>n)=>{for(let n=first;n<=last;n++)insert.run(cid,messageId(n),'in','message '+n,created(n));};
 return {api,calls,seed};
}

test('P1 cache: 20 cached + 80 new = all 100, no hidden interval',async t=>{
 const {api,calls,seed}=fixture(t),c=client(api);
 seed(1,20);assert.deepEqual(ids(await c.fetchCachedChat(cid)),sequence(1,20));
 seed(21,100);const result=await c.fetchCachedChat(cid);
 assert.deepEqual(ids(result),sequence(1,100));assert.equal(result.more,false);
 assert.equal(calls.length,3);assert.match(calls[2],new RegExp('&before=41&beforeId='+messageId(41)+'$'));
});

test('P1 cache: same-timestamp burst crosses multiple composite-cursor pages exactly once',async t=>{
 const {api,calls,seed}=fixture(t),c=client(api),same=()=>1234;
 seed(1,20,same);await c.fetchCachedChat(cid);
 seed(21,140,same);const result=await c.fetchCachedChat(cid);
 assert.deepEqual(ids(result),sequence(1,140));assert.equal(result.more,false);
 assert.equal(calls.length,4);
 assert.match(calls[2],new RegExp('&before=1234&beforeId='+messageId(81)+'$'));
 assert.match(calls[3],new RegExp('&before=1234&beforeId='+messageId(21)+'$'));
});

test('P1 cache: bounded reconnect catch-up exposes older history through paging',async t=>{
 const {api,calls,seed}=fixture(t),c=client(api);
 seed(1,20);await c.fetchCachedChat(cid);seed(21,470);
 const count=calls.length,recent=await c.fetchCachedChat(cid);
 assert.equal(calls.length-count,5);assert.deepEqual(ids(recent),sequence(171,470));assert.equal(recent.more,true);
 const unchanged=await c.fetchCachedChat(cid);assert.equal(unchanged,recent);
 const older=await c.fetchOlderChat(cid);assert.deepEqual(ids(older),sequence(71,470));assert.equal(older.more,true);
 const all=await c.fetchOlderChat(cid);assert.deepEqual(ids(all),sequence(1,470));assert.equal(all.more,false);
 assert.equal(await c.fetchCachedChat(cid),all);
});

test('P1 cache: a paged catch-up invalidated by history revision cannot overwrite fresh cache',async()=>{
 const contacts=[contact()];let stage=0,release,entered,enteredPage=new Promise(r=>entered=r);
 const c=client(async path=>{
  if(stage===0)return {messages:[row(1)],more:false};
  if(stage===1&&!path.includes('&before='))return {messages:[row(100)],more:true};
  if(stage===1){entered();return new Promise(r=>release=r);}
  return {messages:[row(100)],more:false};
 },contacts);
 await c.fetchCachedChat(cid);stage=1;
 const old=c.fetchCachedChat(cid);await enteredPage;
 contacts[0].history_revision++;stage=2;
 const fresh=await c.fetchCachedChat(cid);assert.deepEqual(ids(fresh),sequence(100,100));
 release({messages:[row(1)],more:false});
 assert.equal(await old,null);assert.equal(c.chatCache.get(cid),fresh);
});

test('P1 cache: cleared session or explicit chat invalidation ignores in-flight page',async()=>{
 let release,entered,enteredPage=new Promise(r=>entered=r),slow=true;
 const c=client(async()=>{if(slow){entered();return new Promise(r=>release=r);}return {messages:[row(2)],more:false};});
 const previous=c.fetchCachedChat(cid);await enteredPage;
 c.clearChatCache();c.setKey('other');c.setKey(owner);slow=false;
 const current=await c.fetchCachedChat(cid);
 release({messages:[row(1)],more:false});assert.equal(await previous,null);assert.equal(c.chatCache.get(cid),current);
 // Mirrors cleanup/remove invalidating a chat's cache and pending fetch while its response is outstanding.
 enteredPage=new Promise(r=>entered=r);slow=true;
 const removed=c.fetchCachedChat(cid);await enteredPage;
 c.chatCache.delete(cid);c.chatFetches.delete(cid);
 release({messages:[row(99)],more:false});assert.equal(await removed,null);assert.equal(c.chatCache.has(cid),false);
});

test('P1 cache: load older clicked during refresh uses new contiguous boundary',async t=>{
 const {api,seed,calls}=fixture(t);let release,entered,enteredPage=new Promise(r=>entered=r),hold=false;
 const c=client(async path=>{const d=await api(path);if(hold&&!path.includes('&before=')){hold=false;entered();await new Promise(r=>release=r);}return d;});
 seed(1,90);assert.deepEqual(ids(await c.fetchCachedChat(cid)),sequence(31,90));seed(91,180);
 hold=true;const poll=c.fetchCachedChat(cid);await enteredPage;
 const older=c.fetchOlderChat(cid);release();
 assert.deepEqual(ids(await poll),sequence(31,180));
 const result=await older;assert.deepEqual(ids(result),sequence(1,180));assert.equal(result.more,false);
 assert.match(calls.at(-1),new RegExp('&before=31&beforeId='+messageId(31)+'$'));
});

test('P1 cache: stalled cursor is not accepted as a complete history',async()=>{
 let stage=0;
 const c=client(async()=>stage===0?{messages:[row(1)],more:false}:{messages:[row(100)],more:true});
 const saved=await c.fetchCachedChat(cid);stage=1;
 await assert.rejects(c.fetchCachedChat(cid),/последовательно загрузить/);
 assert.equal(c.chatCache.get(cid),saved);
});
