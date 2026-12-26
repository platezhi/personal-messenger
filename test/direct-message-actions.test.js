import {test} from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync,readdirSync} from 'node:fs';
import worker from '../src/worker.js';
const dir=new URL('../migrations/',import.meta.url),files=readdirSync(dir).filter(x=>x.endsWith('.sql')).sort(),id=n=>n.toString(16).padStart(32,'0'),key='a'.repeat(32),peer='https://peer.fixture.workers.dev',origin='https://owner.fixture.workers.dev',secret='b'.repeat(64);
function fixture(t,old=false){
 const local=new DatabaseSync(':memory:');local.exec('PRAGMA foreign_keys=ON;'+files.filter(x=>!old||!x.startsWith('0043_')).map(x=>readFileSync(new URL(x,dir),'utf8')).join('\n'));
 const db={prepare(q){let a=[];const stmt=()=>local.prepare(q),w={bind(...x){a=x;return w;},first:async()=>stmt().get(...a),all:async()=>({results:stmt().all(...a)}),run:async()=>stmt().run(...a),sync:()=>stmt().run(...a)};return w;},batch:async stmts=>{local.exec('BEGIN');try{const results=stmts.map(s=>s.sync());local.exec('COMMIT');return results;}catch(e){local.exec('ROLLBACK');throw e;}}};
 const env={DB:db,OWNER_KEY:key};t.after(()=>local.close());
 local.prepare('INSERT INTO settings(id,name,origin) VALUES(1,?,?)').run('Owner',origin);
 for(const c of [1,2,3])local.prepare('INSERT INTO contacts(id,secret,peer,name,created,archived) VALUES(?,?,?,?,?,?)').run(id(c),secret,peer,'Contact '+c,100,c===3?1:0);
 const msg=(c,n,d,body,delivered=1)=>local.prepare('INSERT INTO messages(contact,id,direction,body,created,delivered) VALUES(?,?,?,?,?,?)').run(id(c),id(n),d,body,100+n,delivered);
 msg(1,10,'out','original outgoing');msg(1,11,'in','incoming');msg(1,12,'out','pending',0);msg(1,13,'out','GPT (Owner): generated');msg(1,14,'in','media label');msg(2,10,'in','other contact');msg(3,10,'out','archive');
 local.prepare('INSERT INTO media_items(contact,id,direction,name,mime,size,digest,created,complete) VALUES(?,?,?,?,?,?,?,?,1)').run(id(1),id(14),'in','voice.mp4','audio/mp4',3,'c'.repeat(64),114);
 local.prepare('INSERT INTO media_parts(contact,id,part,digest,data) VALUES(?,?,?,?,?)').run(id(1),id(14),0,'c'.repeat(64),new Uint8Array([1,2,3]));
 let count=0;const original=globalThis.fetch;globalThis.fetch=async()=>{count++;throw Error('No external request permitted');};t.after(()=>{globalThis.fetch=original;assert.equal(count,0);});
 return {local,env,msg};
}
const request=(n,path,body,auth=key)=>worker.fetch(new Request(origin+path,{method:body===undefined?'GET':'POST',headers:{Authorization:'Bearer '+auth,'Content-Type':'application/json'},...(body===undefined?{}:{body:JSON.stringify(body)})}),n.env);
const act=(n,action,i,extra={},auth=key)=>request(n,'/api/message-local',{action,scope:'local',confirm:true,contact:id(1),id:id(i),...extra},auth);
const ok=async r=>{assert.equal(r.status,200,await r.clone().text());return r.json();};
test('explicit local delete is owner-scoped, preserves other contact and peer, removes media parts and tombstones incoming/outgoing retries',async t=>{
 const n=fixture(t);
 assert.equal((await act(n,'delete',11,{},'bad')).status,401);
 assert.equal((await act(n,'delete',11,{confirm:false})).status,400);assert.equal((await act(n,'delete',11,{scope:'remote'})).status,400);assert.equal((await act(n,'delete',10,{contact:id(3)})).status,409);
 assert.equal((await act(n,'delete',12)).status,409);
 await ok(await act(n,'delete',11));await ok(await act(n,'delete',11));await ok(await act(n,'delete',10));await ok(await act(n,'delete',14));
 assert.deepEqual(n.local.prepare('SELECT id FROM deleted_message_ids WHERE contact=? ORDER BY id').all(id(1)).map(x=>x.id),[id(10),id(11),id(14)]);
 assert.equal(n.local.prepare('SELECT count(*) n FROM media_parts').get().n,0);assert.equal(n.local.prepare('SELECT count(*) n FROM media_items').get().n,0);
 assert.equal(n.local.prepare('SELECT body FROM messages WHERE contact=? AND id=?').get(id(2),id(10)).body,'other contact');
 assert.equal(n.local.prepare('SELECT count(*) n FROM messages WHERE contact=? AND id IN (?,?,?)').get(id(1),id(10),id(11),id(14)).n,0);
 assert.equal((await request(n,'/api/send',{contact:id(1),id:id(10),text:'original outgoing'})).status,409);
 const replay=await request(n,'/federation/message',{id:id(1),from:peer,messageId:id(11),text:'incoming',created:111},secret);assert.equal(replay.status,200);assert.equal(n.local.prepare('SELECT count(*) n FROM messages WHERE id=?').get(id(11)).n,0);
});
test('local edit is delivered own text only with stale expected body; persistent local marker/search/old wire and no remote call',async t=>{
 const n=fixture(t),body={expected:'original outgoing',text:'edited locally'};
 for(const [i,extra] of [[11,body],[12,body],[13,{expected:'GPT (Owner): generated',text:'edited'}],[14,{expected:'media label',text:'edited'}],[10,{expected:'stale',text:'edited'}]])assert.equal((await act(n,'edit',i,extra)).status,409);
 const r=await ok(await act(n,'edit',10,body));assert.ok(Number.isSafeInteger(r.editedAt));assert.equal(r.scope,'local');
 const dup=await ok(await act(n,'edit',10,body));assert.equal(dup.editedAt,r.editedAt);
 const page=await ok(await request(n,'/api/messages?contact='+id(1))),m=page.messages.find(x=>x.id===id(10));assert.equal(m.body,'edited locally');assert.equal(m.local_edited_at,r.editedAt);assert.ok(!Object.hasOwn(m,'retry_after')&&!Object.hasOwn(m,'contact'));
 assert.equal((await ok(await request(n,'/api/search?q=edited&contact='+id(1)))).results[0].id,id(10));
 assert.equal((await ok(await request(n,'/api/search?q=original&contact='+id(1)))).results.length,0);
 assert.equal((await act(n,'edit',10,{expected:'original outgoing',text:'second edit'})).status,409);
});
test('older schema retains local delete and messages API, edit unavailable until migration, runtime guard prevents outgoing resurrection',async t=>{
 const n=fixture(t,true);const page=await ok(await request(n,'/api/messages?contact='+id(1)));assert.ok(!Object.hasOwn(page.messages[0],'local_edited_at'));
 assert.equal((await act(n,'edit',10,{expected:'original outgoing',text:'edited'})).status,503);
 await ok(await act(n,'delete',10));assert.equal((await request(n,'/api/send',{contact:id(1),id:id(10),text:'original outgoing'})).status,409);
 assert.equal(n.local.prepare('SELECT count(*) n FROM messages WHERE contact=? AND id=?').get(id(1),id(10)).n,0);
});
