import './ui-locale-fixture.js';
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync,readdirSync} from 'node:fs';
import worker from '../src/worker.js';

const migrationsDir=new URL('../migrations/',import.meta.url);
const migrations=readdirSync(migrationsDir).sort().map(file=>({file,sql:readFileSync(new URL(file,migrationsDir),'utf8')}));
const readinessMigration=migrations.find(x=>x.file==='0014_e2ee_readiness.sql');
const app=readFileSync(new URL('../public/app.js',import.meta.url),'utf8');
const client=new Function(app.slice(app.indexOf('// E2EE v1:'),app.indexOf('// Local notification preferences'))+'\nreturn {generateE2eeRecord,encryptE2ee,decryptE2ee,readinessLabel};')();
const id=n=>n.toString(16).padStart(32,'0');
function makeNode(label,oldSchema=false){
 const local=new DatabaseSync(':memory:');for(const m of migrations)if(!oldSchema||m!==readinessMigration)local.exec(m.sql);
 const DB={prepare(q){const stmt=local.prepare(q);return {bind(...args){args=args.map(x=>x instanceof ArrayBuffer?new Uint8Array(x):x);return {first:async()=>stmt.get(...args),all:async()=>({results:stmt.all(...args)}),run:async()=>stmt.run(...args)};}}},batch:async statements=>Promise.all(statements.map(x=>x.run()))};
 const origin='https://'+label+'.test.workers.dev',key=label.repeat(32);
 return {origin,key,local,env:{DB,OWNER_KEY:key}};
}
const request=(n,path,data,key=n.key)=>worker.fetch(new Request(n.origin+path,{method:data===undefined?'GET':'POST',headers:{authorization:'Bearer '+key,'content-type':'application/json'},body:data===undefined?undefined:JSON.stringify(data)}),n.env);
const ok=async r=>{assert.equal(r.status,200,await r.clone().text());return r.json();};
async function pair(t){
 const a=makeNode('a'),b=makeNode('b'),nodes=new Map([[a.origin,a],[b.origin,b]]),fetch0=globalThis.fetch,offline=new Set(),legacy=new Set(),hooks={};
 globalThis.fetch=async(url,init)=>{
  const u=new URL(url),n=nodes.get(u.origin);
  if(!n||offline.has(n.origin))throw Error('offline or external fetch');
  if(legacy.has(n.origin)&&u.pathname==='/federation/e2ee-ready')return new Response('not found',{status:404});
  if(hooks.before)await hooks.before(u,init);
  const response=await worker.fetch(new Request(url,init),n.env);
  if(hooks.after)await hooks.after(u,init);
  return response;
 };
 t.after(()=>{globalThis.fetch=fetch0;a.local.close();b.local.close();});
 await ok(await request(a,'/api/profile',{name:'A'}));await ok(await request(b,'/api/profile',{name:'B'}));
 const invite=await ok(await request(a,'/api/invite',{}));
 const {id:contact}=await ok(await request(b,'/api/connect',{link:invite.link}));
 const ra=await client.generateE2eeRecord(contact),rb=await client.generateE2eeRecord(contact);
 await ok(await request(a,'/api/e2ee-announce',{contact,publicKey:ra.publicKey}));
 await ok(await request(b,'/api/e2ee-announce',{contact,publicKey:rb.publicKey}));
 return {a,b,contact,ra,rb,offline,legacy,hooks};
}
const state=async(n,c)=>ok(await request(n,'/api/e2ee-state?contact='+c));
const confirm=async(n,c,r,remote)=>{r.verified.push(remote.publicKey);return ok(await request(n,'/api/e2ee-confirm',{contact:c,local:r.publicKey,remote:remote.publicKey}));};
const send=async(n,c,i,text)=>ok(await request(n,'/api/send',{contact:c,id:id(i),text}));
const encrypted=async(c,i,r,remote)=>client.encryptE2ee(c,id(i),'secret '+i,r,remote.publicKey);
const incoming=async(n,c)=> (await ok(await request(n,'/api/messages?contact='+c))).messages;
const allow=async(n,c,r,remote,allow)=>request(n,'/api/e2ee-legacy',{contact:c,local:r.publicKey,remote:remote.publicKey,allow});

test('P1 E2EE: one-sided confirmation queues ciphertext, mutual current-pair proof enables delivery',async t=>{
 const {a,b,contact,ra,rb}=await pair(t);
 const justA=await confirm(a,contact,ra,rb);
 assert.equal(justA.local_confirmed,true);assert.equal(justA.peer_ready,false);assert.equal(justA.peer_status,'waiting');
 assert.equal((await state(b,contact)).local_confirmed,false);
 assert.match(client.readinessLabel(justA),/ожидаем подтверждение/);
 // One-sided encrypted attempt must not reach the receiver; no plaintext downgrade.
 const text=await encrypted(contact,1,ra,rb);
 assert.equal((await send(a,contact,1,text)).delivered,false);
 assert.equal((await incoming(b,contact)).length,0);
 assert.equal((await request(a,'/api/send',{contact,id:id(2),text:'clear'})).status,409);
 assert.equal((await send(b,contact,3,'clear reply')).delivered,false);
 assert.equal((await incoming(a,contact)).filter(m=>m.direction==='in').length,0);
 const secret=a.local.prepare('SELECT secret FROM contacts WHERE id=?').get(contact).secret;
 // Even a legacy sender that dispatches before readiness cannot make an
 // upgraded recipient accept an undecryptable current-pair message.
 const wrong=await request(b,'/federation/message',{id:contact,from:a.origin,messageId:id(1),text},secret);
 assert.equal(wrong.status,409);
 assert.equal((await request(b,'/federation/e2ee-ready',{id:contact,from:a.origin,local:ra.publicKey,remote:rb.publicKey},'0'.repeat(64))).status,403);
 assert.equal((await request(b,'/federation/e2ee-ready',{id:contact,from:'https://other.test.workers.dev',local:ra.publicKey,remote:rb.publicKey},secret)).status,403);
 const both=await confirm(b,contact,rb,ra);
 assert.equal(both.peer_ready,true);assert.equal((await state(a,contact)).peer_ready,true);
 assert.match(client.readinessLabel(both),/обеими сторонами/);
 // Retry same ID without duplicate; the ciphertext can now be decrypted.
 assert.equal((await send(a,contact,1,text)).delivered,true);
 let list=await incoming(b,contact);assert.equal(list.filter(m=>m.direction==='in').length,1);
 const message=list.find(m=>m.id===id(1));assert.equal(await client.decryptE2ee(contact,message,rb),'secret 1');
 assert.equal((await send(a,contact,1,text)).delivered,true);
 assert.equal((await incoming(b,contact)).filter(m=>m.direction==='in').length,1);
});

test('P1 E2EE: key rotation invalidates confirmations, preserves history and rejects stale readiness',async t=>{
 const {a,b,contact,ra,rb,hooks,offline}=await pair(t);
 await confirm(a,contact,ra,rb);await confirm(b,contact,rb,ra);
 const saved=await encrypted(contact,10,ra,rb);assert.equal((await send(a,contact,10,saved)).delivered,true);
 const oldMessage=(await incoming(b,contact)).find(m=>m.id===id(10));
 // Rotate after the readiness reply but before dispatch. Even a previously
 // positive readiness observation cannot authorize sending to changed keys.
 const rb2=await client.generateE2eeRecord(contact);
 let rotated=false;
 hooks.after=async u=>{
  if(u.origin===b.origin&&u.pathname==='/federation/e2ee-ready'&&!rotated){
   rotated=true;await ok(await request(b,'/api/e2ee-announce',{contact,publicKey:rb2.publicKey,replace:true}));
  }
 };
 const pending=await encrypted(contact,11,ra,rb);
 assert.equal((await send(a,contact,11,pending)).delivered,false);hooks.after=null;
 assert.equal(rotated,true);assert.equal((await incoming(b,contact)).some(m=>m.id===id(11)),false);
 let aState=await state(a,contact);assert.equal(aState.secure,1);assert.equal(aState.local_confirmed,false);assert.equal(aState.peer_ready,false);
 assert.equal((await state(b,contact)).local_confirmed,false);
 assert.equal((await request(a,'/api/send',{contact,id:id(12),text:'clear'})).status,409);
 assert.equal((await request(a,'/api/send',{contact,id:id(13),text:pending})).status,409);
 assert.equal(await client.decryptE2ee(contact,oldMessage,rb),'secret 10');
 // Returning to the original key also requires fresh confirmation, not
 // resurrection of a stale matching pair.
 await ok(await request(b,'/api/e2ee-announce',{contact,publicKey:rb.publicKey,replace:true}));
 assert.equal((await state(a,contact)).local_confirmed,false);assert.equal((await state(b,contact)).local_confirmed,false);
 await confirm(a,contact,ra,rb);await confirm(b,contact,rb,ra);
 offline.add(b.origin);assert.equal((await state(a,contact)).peer_status,'unreachable');
 const text=await encrypted(contact,14,ra,rb);assert.equal((await send(a,contact,14,text)).delivered,false);
 offline.delete(b.origin);assert.equal((await send(a,contact,14,text)).delivered,true);
});

test('P1 E2EE: legacy peers stay plaintext-compatible until local confirmation; encrypted fallback is explicit and revocable',async t=>{
 const {a,b,contact,ra,rb,legacy}=await pair(t);legacy.add(b.origin);
 assert.equal((await send(a,contact,20,'normal text')).delivered,true);
 const st=await confirm(a,contact,ra,rb);assert.equal(st.peer_status,'upgrade-needed');assert.equal(st.peer_ready,false);assert.equal(st.legacy_allowed,false);
 const text=await encrypted(contact,21,ra,rb);assert.equal((await send(a,contact,21,text)).delivered,false);
 await confirm(b,contact,rb,ra);
 assert.equal((await send(a,contact,21,text)).delivered,false);
 let s=await ok(await allow(a,contact,ra,rb,true));assert.equal(s.legacy_allowed,true);assert.equal(s.peer_ready,false);
 assert.match(client.readinessLabel(s),/взаимная готовность неизвестна/);
 assert.equal((await send(a,contact,21,text)).delivered,true);
 assert.equal((await request(a,'/api/send',{contact,id:id(22),text:'plaintext'})).status,409);
 // Revoking immediately disables fallback while old peer remains unsupported.
 s=await ok(await allow(a,contact,ra,rb,false));assert.equal(s.legacy_allowed,false);
 const text2=await encrypted(contact,23,ra,rb);assert.equal((await send(a,contact,23,text2)).delivered,false);
 // Enabling fallback cannot bypass a new peer's current-pair confirmation.
 legacy.delete(b.origin);assert.equal((await state(a,contact)).peer_ready,true);
 assert.equal((await allow(a,contact,ra,rb,true)).status,409);
 assert.equal((await send(a,contact,23,text2)).delivered,true);
 legacy.add(b.origin);await ok(await allow(a,contact,ra,rb,true));
 const rb2=await client.generateE2eeRecord(contact);await ok(await request(b,'/api/e2ee-announce',{contact,publicKey:rb2.publicKey,replace:true}));
 assert.equal((await state(a,contact)).legacy_allowed,false);
});

test('P1 E2EE migration preserves old secure latch and history but requires confirmation of exact pair',async t=>{
 const a=makeNode('a',true);t.after(()=>a.local.close());
 const contact=id(30),ra=await client.generateE2eeRecord(contact),rb=await client.generateE2eeRecord(contact);ra.verified.push(rb.publicKey);rb.verified.push(ra.publicKey);
 a.local.prepare('INSERT INTO settings(id,name,origin) VALUES(1,?,?)').run('A',a.origin);
 a.local.prepare('INSERT INTO contacts(id,secret,peer,name,created) VALUES(?,?,?,?,?)').run(contact,'1'.repeat(64),'https://b.test.workers.dev','B',1);
 a.local.prepare('INSERT INTO e2ee_keys(contact,local_public,remote_public,secure) VALUES(?,?,?,1)').run(contact,ra.publicKey,rb.publicKey);
 const text=await encrypted(contact,31,rb,ra);
 a.local.prepare('INSERT INTO messages(contact,id,direction,body,created,delivered) VALUES(?,?,?,?,?,?)').run(contact,id(31),'in',text,1,1);
 a.local.exec(readinessMigration.sql);
 const s=await state(a,contact);assert.equal(s.secure,1);assert.equal(s.local_confirmed,false);assert.equal(s.peer_ready,false);
 assert.equal((await request(a,'/api/send',{contact,id:id(32),text:'no downgrade'})).status,409);
 const list=await incoming(a,contact);assert.equal(list.length,1);assert.equal(await client.decryptE2ee(contact,list[0],ra),'secret 31');
});

test('ordinary and mutually verified E2EE Unicode emoji are preserved end to end, including ZWJ and modifiers',async t=>{
 const {a,b,contact,ra,rb}=await pair(t);
 const text='👩🏽‍💻 🧑🏻‍🚀 🏳️‍🌈 ❤️ 🇷🇺 😄 👨‍👩‍👦';
 assert.equal((await send(a,contact,200,text)).delivered,true);
 assert.equal((await incoming(b,contact)).find(m=>m.id===id(200)).body,text);
 await confirm(a,contact,ra,rb);await confirm(b,contact,rb,ra);
 const cipher=await client.encryptE2ee(contact,id(201),text,ra,rb.publicKey);
 assert.equal((await send(a,contact,201,cipher)).delivered,true);
 const remote=(await incoming(b,contact)).find(m=>m.id===id(201));assert.equal(await client.decryptE2ee(contact,remote,rb),text);
});
