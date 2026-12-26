import {test} from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync,readdirSync} from 'node:fs';
import worker from '../src/worker.js';
const dir=new URL('../migrations/',import.meta.url),files=readdirSync(dir).filter(f=>f.endsWith('.sql')).sort();
const cid='a'.repeat(32),peer='https://agent.fixture.workers.dev',owner='o'.repeat(32),origin='https://owner.fixture.workers.dev',anchor=Date.UTC(2031,2,15,11,56,52);
function fixture(old=false){
 const db=new DatabaseSync(':memory:');db.exec(files.filter(f=>!old||!f.startsWith('0037_')).map(f=>readFileSync(new URL(f,dir),'utf8')).join('\n'));
 db.prepare('INSERT INTO settings(id,name,origin) VALUES(1,?,?)').run('Fixture',origin);
 db.prepare('INSERT INTO contacts(id,secret,peer,name,created) VALUES(?,?,?,?,?)').run(cid,'f'.repeat(64),peer,'Agent',1);
 const D={prepare(q){const stmt=db.prepare(q);return{bind(...args){return{first:async()=>stmt.get(...args),all:async()=>({results:stmt.all(...args)}),run:async()=>stmt.run(...args)}}}}};
 return {db,call:(path,body,key=owner)=>worker.fetch(new Request(origin+path,{method:body===undefined?'GET':'POST',headers:{authorization:'Bearer '+key,'content-type':'application/json'},body:body===undefined?undefined:JSON.stringify(body)}),{DB:D,OWNER_KEY:owner})};
}
const row={contact:cid,peer,marked:true,anchor,period:30,revision:null};
async function ok(res){assert.equal(res.status,200,await res.clone().text());return res.json();}
test('owner-only agent schedule persisted and sync invalidated; cross-device reads, CAS, tombstone, peer mismatch, archive',async()=>{
 const f=fixture();assert.equal((await f.call('/api/contact-agent-check',row,'wrong')).status,401);
 assert.equal((await f.call('/api/contact-agent-check',{...row,peer:'https://other.fixture.workers.dev'})).status,409);
 assert.equal((await f.call('/api/contact-agent-check',{...row,period:-1})).status,400);
 assert.equal((await f.call('/api/contact-agent-check',{...row,marked:false})).status,400);
 const before=await ok(await f.call('/api/sync'));const {check}=await ok(await f.call('/api/contact-agent-check',row));
 assert.equal(check.anchor,anchor);assert.equal(check.period,30);assert.equal(check.marked,1);assert.match(check.revision,/^[a-f0-9]{32}$/);
 assert.notEqual((await ok(await f.call('/api/sync'))).token,before.token);
 assert.deepEqual((await ok(await f.call('/api/state'))).agent_checks,[{...check,latest_created:null,latest_direction:null,latest_delivered:null}]);
 f.db.prepare('INSERT INTO messages(contact,id,direction,body,created,delivered) VALUES(?,?,?,?,?,?)').run(cid,'b'.repeat(32),'out','private fixture',anchor-60000,1);const snap=(await ok(await f.call('/api/state'))).agent_checks[0];assert.equal(snap.latest_created,anchor-60000);assert.equal(snap.latest_direction,'out');assert.equal(snap.latest_delivered,1);assert.doesNotMatch(JSON.stringify(snap),/private fixture/);
 assert.equal((await f.call('/api/contact-agent-check',row)).status,409);
 const {check:cleared}=await ok(await f.call('/api/contact-agent-check',{...row,marked:false,anchor:null,period:0,revision:check.revision}));
 assert.equal(cleared.marked,0);assert.equal((await f.call('/api/contact-agent-check',{...row,revision:check.revision})).status,409);
 assert.equal((await f.call('/api/contact-agent-check',row)).status,409);
 assert.deepEqual((await ok(await f.call('/api/state'))).agent_checks,[{...cleared,latest_created:null,latest_direction:null,latest_delivered:null}]);
 f.db.prepare('UPDATE contacts SET archived=1 WHERE id=?').run(cid);
 assert.equal((await f.call('/api/contact-agent-check',{...row,revision:cleared.revision})).status,409);
 assert.deepEqual((await ok(await f.call('/api/state'))).agent_checks,[]);
 f.db.close();
});
test('old schema state still works and mutation is unavailable until additive migration',async()=>{
 const f=fixture(true);assert.equal((await ok(await f.call('/api/state'))).agent_checks,null);assert.equal((await f.call('/api/contact-agent-check',row)).status,503);
 f.db.exec(readFileSync(new URL('0037_contact_agent_checks.sql',dir),'utf8'));
 assert.deepEqual((await ok(await f.call('/api/state'))).agent_checks,[]);assert.equal((await ok(await f.call('/api/contact-agent-check',row))).check.marked,1);f.db.close();
});


test('federated profile cannot set or receive a private agent marker, even with valid peer secret',async()=>{
 const f=fixture();const forged={id:cid,from:peer,profile:{name:'Agent',avatar:null,version:2,marked:true,anchor,period:30,agent_checks:[row]}};
 const reply=await f.call('/federation/profile',forged,'f'.repeat(64));assert.equal(reply.status,200,await reply.clone().text());assert.doesNotMatch(JSON.stringify(await reply.json()),/agent_checks|anchor|marked/);
 assert.deepEqual((await ok(await f.call('/api/state'))).agent_checks,[]);
 const {check}=await ok(await f.call('/api/contact-agent-check',row));
 const reply2=await f.call('/federation/profile',{...forged,profile:{...forged.profile,version:3,marked:false}},'f'.repeat(64));assert.equal(reply2.status,200);assert.equal((await ok(await f.call('/api/state'))).agent_checks[0].revision,check.revision);
 f.db.close();
});
