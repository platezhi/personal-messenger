import './ui-locale-fixture.js';
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync,readdirSync} from 'node:fs';
import worker from '../src/worker.js';

const migrations=new URL('../migrations/',import.meta.url);
const schema=readdirSync(migrations).filter(x=>x.endsWith('.sql')).sort().map(x=>readFileSync(new URL(x,migrations),'utf8')).join('\n');
const app=readFileSync(new URL('../public/app.js',import.meta.url),'utf8');
const fakeId=n=>n.toString(16).padStart(32,'0');
function makeNode(name){
 const local=new DatabaseSync(':memory:');local.exec(schema);
 const db={prepare(q){const stmt=local.prepare(q);return {bind(...args){args=args.map(x=>x instanceof ArrayBuffer?new Uint8Array(x):x);return {first:async()=>stmt.get(...args),all:async()=>({results:stmt.all(...args)}),run:async()=>stmt.run(...args)};}}},batch:async ss=>Promise.all(ss.map(s=>s.run()))};
 return {origin:'https://'+name+'.repair.workers.dev',key:name.repeat(32),env:{DB:db,OWNER_KEY:name.repeat(32)},local};
}
const call=(n,path,data,key=n.key)=>worker.fetch(new Request(n.origin+path,{method:data===undefined?'GET':'POST',headers:{authorization:'Bearer '+key,'content-type':'application/json'},body:data===undefined?undefined:JSON.stringify(data)}),n.env);
const body=async r=>{assert.equal(r.status,200,await r.clone().text());return r.json();};
const linkParts=link=>{const u=new URL(link),[id,secret]=u.hash.slice(8).split('.');return {id,secret,peer:u.origin};};
const contact=(n,id)=>n.local.prepare('SELECT * FROM contacts WHERE id=?').get(id);
const getRows=(n,table,id)=>n.local.prepare('SELECT * FROM '+table+' WHERE contact=? ORDER BY rowid').all(id);
const active=n=>n.local.prepare('SELECT id,secret,peer FROM contacts WHERE peer IS NOT NULL AND archived=0 ORDER BY id').all().map(r=>({...r}));
const allOld=n=>n.local.prepare('SELECT count(*) n FROM contacts WHERE archived=1').get().n;
const outbound=(n,id)=>n.local.prepare('SELECT count(*) n FROM messages WHERE contact=? AND direction=\'out\' AND delivered=0').get(id).n;
function wire(a,b){
 const nodes=new Map([[a.origin,a],[b.origin,b]]),old=globalThis.fetch,events=[];
 let hook=null;
 const dispatch=(url,init)=>{const dest=nodes.get(new URL(url).origin);assert.ok(dest,'Unexpected external request');return worker.fetch(new Request(url,init),dest.env);};
 globalThis.fetch=async(url,init)=>{const u=new URL(url),data=typeof init.body==='string'?JSON.parse(init.body):null;events.push({target:u.origin,path:u.pathname,id:data?.id});return hook?hook(url,init,dispatch):dispatch(url,init);};
 return {events,setHook:f=>hook=f,close:()=>{globalThis.fetch=old;a.local.close();b.local.close();}};
}
async function setupBroken(){
 const a=makeNode('a'),b=makeNode('b'),w=wire(a,b);
 await body(await call(a,'/api/profile',{name:'A'}));await body(await call(b,'/api/profile',{name:'B'}));
 const ai=await body(await call(a,'/api/invite',{})),bi=await body(await call(b,'/api/invite',{}));
 // Recreate persisted historical 1.9.0 race: each accepted the remote's request
 // onto its own invitation ID; neither outgoing insert won.
 a.local.prepare('UPDATE contacts SET peer=?,name=? WHERE id=?').run(b.origin,'B',ai.id);
 b.local.prepare('UPDATE contacts SET peer=?,name=? WHERE id=?').run(a.origin,'A',bi.id);
 assert.notEqual(ai.id,bi.id);
 for(const [node,id,tag] of [[a,ai.id,'A'],[b,bi.id,'B']]){
  node.local.prepare("INSERT INTO messages(contact,id,direction,body,created,delivered) VALUES(?,?, 'in',?,?,1)").run(id,fakeId(1),'Old incoming '+tag,100);
  node.local.prepare("INSERT INTO messages(contact,id,direction,body,created,delivered) VALUES(?,?, 'out',?,?,0)").run(id,fakeId(2),'Old pending '+tag,200);
 }
 return {a,b,ai,bi,w};
}
async function traffic(a,b,id){
 assert.equal((await body(await call(a,'/api/send',{contact:id,id:fakeId(21),text:'Hello B'}))).delivered,true);
 assert.equal((await body(await call(b,'/api/send',{contact:id,id:fakeId(22),text:'Hello A'}))).delivered,true);
 assert.equal((await body(await call(a,'/api/messages?contact='+id))).messages.length,2);
 assert.equal((await body(await call(b,'/api/messages?contact='+id))).messages.length,2);
}
test('historical split pair survives old links; read-only diagnosis, explicit repair, no archive egress',async()=>{
 const {a,b,ai,bi,w}=await setupBroken();
 try{
  const beforeA=getRows(a,'messages',ai.id),beforeB=getRows(b,'messages',bi.id);
  assert.equal((await body(await call(a,'/api/connect',{link:bi.link}))).id,ai.id);
  assert.equal((await body(await call(b,'/api/connect',{link:ai.link}))).id,bi.id);
  assert.equal((await body(await call(a,'/api/reconnect-check',{contact:ai.id}))).status,'unverified');
  assert.equal((await body(await call(a,'/api/reconnect-check',{contact:ai.id,oldLink:bi.link}))).status,'different-id');
  assert.equal(allOld(a)+allOld(b),0);
  assert.equal((await call(a,'/api/reconnect-invite',{contact:ai.id})).status,400);
  const fresh=await body(await call(a,'/api/reconnect-invite',{contact:ai.id,confirm:true}));
  assert.notEqual(fresh.id,ai.id);assert.notEqual(fresh.id,bi.id);
  assert.equal(allOld(a)+allOld(b),0);
  // Fresh secret possession and a forged from field cannot archive the issuer.
  const forged=await call(a,'/federation/reconnect',{id:fresh.id,from:b.origin,name:'Fake',confirm:true,requireSecure:false},linkParts(fresh.link).secret);
  assert.equal(forged.status,409);assert.equal(allOld(a)+allOld(b),0);
  assert.equal((await call(a,'/federation/accept',{id:fresh.id,from:b.origin,name:'B'},linkParts(fresh.link).secret)).status,409);
  assert.equal((await call(b,'/api/reconnect-accept',{contact:bi.id,link:fresh.link})).status,400);
  // Ordinary link acceptance never mutates the old pair or bypasses approval.
  assert.equal((await body(await call(b,'/api/connect',{link:fresh.link}))).id,bi.id);
  assert.equal(allOld(a)+allOld(b),0);
  assert.equal((await body(await call(b,'/api/reconnect-accept',{contact:bi.id,link:fresh.link,confirm:true}))).id,fresh.id);
  assert.equal(allOld(a),1);assert.equal(allOld(b),1);
  const secret=linkParts(fresh.link).secret;
  assert.deepEqual(active(a),[{id:fresh.id,secret,peer:b.origin}]);assert.deepEqual(active(b),[{id:fresh.id,secret,peer:a.origin}]);
  assert.equal(contact(a,ai.id).secret,linkParts(ai.link).secret);assert.equal(contact(b,bi.id).secret,linkParts(bi.link).secret);
  assert.deepEqual(getRows(a,'messages',ai.id),beforeA);assert.deepEqual(getRows(b,'messages',bi.id),beforeB);
  assert.equal((await body(await call(a,'/api/messages?contact='+ai.id))).messages.length,2);
  assert.equal((await body(await call(b,'/api/messages?contact='+bi.id))).messages.length,2);
  assert.equal((await body(await call(a,'/api/state'))).contacts.find(c=>c.id===ai.id).archived,1);
  // Archive can't send or delete, never becomes the current peer candidate.
  assert.equal((await call(a,'/api/send',{contact:ai.id,id:fakeId(9),text:'No'})).status,409);
  assert.equal((await call(a,'/api/call-send',{contact:ai.id})).status,409);
  assert.equal((await call(a,'/api/media-start',{contact:ai.id,id:fakeId(9)})).status,409);
  assert.equal((await call(a,'/api/chat-cleanup',{contact:ai.id,kind:'all',confirm:true})).status,409);
  assert.equal((await call(a,'/api/remove',{id:ai.id})).status,409);
  assert.equal((await call(a,'/federation/message',{id:ai.id,from:b.origin,messageId:fakeId(8),text:'No'},linkParts(ai.link).secret)).status,409);
  const start=w.events.length;await body(await call(a,'/api/retry',{}));await body(await call(b,'/api/retry',{}));
  assert.ok(w.events.slice(start).every(x=>x.id!==ai.id&&x.id!==bi.id),'retry and profile/read sync cannot use archive credentials');
  assert.equal(outbound(a,ai.id),1);assert.equal(outbound(b,bi.id),1);
  assert.equal((await body(await call(a,'/api/connect',{link:bi.link}))).id,fresh.id);
  assert.equal((await body(await call(b,'/api/connect',{link:ai.link}))).id,fresh.id);
  assert.equal((await body(await call(b,'/api/reconnect-accept',{contact:bi.id,link:fresh.link,confirm:true}))).id,fresh.id);
  await traffic(a,b,fresh.id);
 }finally{w.close();}
});

test('healthy, offline and legacy-unsupported probes are distinct, never archive',async()=>{
 const a=makeNode('c'),b=makeNode('d'),w=wire(a,b);
 try{
  await body(await call(a,'/api/profile',{name:'A'}));await body(await call(b,'/api/profile',{name:'B'}));
  const i=await body(await call(a,'/api/invite',{}));await body(await call(b,'/api/connect',{link:i.link}));
  assert.equal((await body(await call(a,'/api/reconnect-check',{contact:i.id}))).status,'matched');
  assert.equal((await call(a,'/api/reconnect-invite',{contact:i.id,confirm:true})).status,409);
  w.setHook((url,init,dispatch)=>new URL(url).pathname==='/federation/pair-check'?new Response(null,{status:404}):dispatch(url,init));
  assert.equal((await body(await call(a,'/api/reconnect-check',{contact:i.id}))).status,'upgrade-needed');
  assert.equal((await call(a,'/api/reconnect-invite',{contact:i.id,confirm:true})).status,409);
  // Legacy peer's normal messaging remains compatible.
  await traffic(a,b,i.id);
  w.setHook(()=>{throw Error('offline');});
  assert.equal((await body(await call(a,'/api/reconnect-check',{contact:i.id}))).status,'unknown');
  assert.equal((await call(a,'/api/reconnect-invite',{contact:i.id,confirm:true})).status,409);
  assert.equal(allOld(a)+allOld(b),0);
 }finally{w.close();}
});

test('response lost after issuer repair: repeat exact fresh link safely finishes the other archive',async()=>{
 const {a,b,ai,bi,w}=await setupBroken();
 try{
  const fresh=await body(await call(a,'/api/reconnect-invite',{contact:ai.id,confirm:true}));
  let dropped=false;w.setHook(async(url,init,dispatch)=>{const response=await dispatch(url,init);if(new URL(url).pathname==='/federation/reconnect'&&response.ok&&!dropped){dropped=true;throw Error('response lost');}return response;});
  assert.equal((await call(b,'/api/reconnect-accept',{contact:bi.id,link:fresh.link,confirm:true})).status,502);
  assert.ok(dropped);assert.equal(allOld(a),1);assert.equal(allOld(b),0);
  assert.equal(contact(b,bi.id).archived,0);
  b.local.prepare('UPDATE invitation_attempts SET expires=0').run();w.setHook(null);
  assert.equal((await body(await call(b,'/api/reconnect-accept',{contact:bi.id,link:fresh.link,confirm:true}))).id,fresh.id);
  assert.equal(allOld(a),1);assert.equal(allOld(b),1);await traffic(a,b,fresh.id);
 }finally{w.close();}
});

test('protected historical archives keep exact old crypto pairs and new chat starts fail-closed',async()=>{
 const {a,b,ai,bi,w}=await setupBroken();
 const client=new Function(app.slice(app.indexOf('// E2EE v1:'),app.indexOf('// Local notification preferences'))+'\nreturn {generateE2eeRecord,encryptE2ee,decryptE2ee};')();
 try{
  const archives=[];
  for(const [node,old] of [[a,ai.id],[b,bi.id]]){
   const own=await client.generateE2eeRecord(old),peer=await client.generateE2eeRecord(old);own.verified.push(peer.publicKey);peer.verified.push(own.publicKey);
   node.local.prepare('INSERT INTO e2ee_keys(contact,local_public,remote_public,secure,confirmed_local,confirmed_remote) VALUES(?,?,?,1,?,?)').run(old,own.publicKey,peer.publicKey,own.publicKey,peer.publicKey);
   const text=await client.encryptE2ee(old,fakeId(3),'historical protected text',peer,own.publicKey);
   node.local.prepare("INSERT INTO messages(contact,id,direction,body,created,delivered) VALUES(?,?, 'in',?,?,1)").run(old,fakeId(3),text,300);
   archives.push({node,old,own,snapshot:getRows(node,'e2ee_keys',old)});
  }
  const fresh=await body(await call(a,'/api/reconnect-invite',{contact:ai.id,confirm:true}));
  await body(await call(b,'/api/reconnect-accept',{contact:bi.id,link:fresh.link,confirm:true}));
  for(const {node,old,own,snapshot} of archives){
   assert.deepEqual(getRows(node,'e2ee_keys',old),snapshot);
   const m=(await body(await call(node,'/api/messages?contact='+old))).messages.find(x=>x.id===fakeId(3));
   assert.equal(await client.decryptE2ee(old,m,own),'historical protected text');
   assert.equal((await call(node,'/api/send',{contact:fresh.id,id:fakeId(15),text:'plaintext not allowed'})).status,409);
   const e=node.local.prepare('SELECT * FROM e2ee_keys WHERE contact=?').get(fresh.id);
   assert.equal(e.secure,1);assert.equal(e.local_public,null);assert.equal(e.remote_public,null);
   assert.equal((await call(node,'/api/e2ee-announce',{contact:old,publicKey:own.publicKey,replace:true})).status,409);
  }
  const ra=await client.generateE2eeRecord(fresh.id),rb=await client.generateE2eeRecord(fresh.id);
  await body(await call(a,'/api/e2ee-announce',{contact:fresh.id,publicKey:ra.publicKey}));
  await body(await call(b,'/api/e2ee-announce',{contact:fresh.id,publicKey:rb.publicKey}));
  await body(await call(a,'/api/e2ee-confirm',{contact:fresh.id,local:ra.publicKey,remote:rb.publicKey}));
  await body(await call(b,'/api/e2ee-confirm',{contact:fresh.id,local:rb.publicKey,remote:ra.publicKey}));
  ra.verified.push(rb.publicKey);rb.verified.push(ra.publicKey);
  for(const [sender,receiver,own,peer,i] of [[a,b,ra,rb,10],[b,a,rb,ra,11]]){
   const id=fakeId(i),clear='new encrypted '+i,text=await client.encryptE2ee(fresh.id,id,clear,own,peer.publicKey);
   assert.equal((await body(await call(sender,'/api/send',{contact:fresh.id,id,text}))).delivered,true);
   const message=(await body(await call(receiver,'/api/messages?contact='+fresh.id))).messages.find(x=>x.id===id);
   assert.equal(await client.decryptE2ee(fresh.id,message,peer),clear);
  }
 }finally{w.close();}
});

test('repair UI keeps detection read-only, asks for explicit confirmation before both writes and prioritizes live chat',async()=>{
 const calls=[],modalState={title:'',items:[]},c={id:fakeId(1),peer:'https://b.repair.workers.dev'};
 const link=c.peer+'/#invite='+fakeId(2)+'.'+'a'.repeat(64);
 const deps={
  modal:(title,...items)=>{modalState.title=title;modalState.items=items;},node:(tag,text)=>({tag,text,setAttribute(){}}),btn:(text,fn)=>({text,fn}),
  api:async(path,b)=>{calls.push({path,b});if(path==='reconnect-check')return {status:'unverified'};return {id:fakeId(2),link};},
  $:id=>id==='modal'?{open:true}:{textContent:modalState.title},modalBack:()=>{},validInvite:l=>l,linkBox:l=>[{text:l}],refresh:async()=>{},closeModal:()=>{},contacts:[],select:()=>{},toast:()=>{}
 };
 const start=app.indexOf('async function showRepairConnection('),end=app.indexOf('function showContactProfile(',start);
 const ui=new Function(...Object.keys(deps),app.slice(start,end)+'\nreturn showRepairConnection;')(...Object.values(deps));
 const press=text=>modalState.items.find(x=>x.text===text).fn();
 await ui(c);assert.deepEqual(calls.map(x=>x.path),['reconnect-check']);
 press('Создать новую ссылку восстановления');assert.equal(calls.length,1);await press('Подтверждаю создание');assert.deepEqual(calls.map(x=>x.path),['reconnect-check','reconnect-invite']);assert.equal(calls.at(-1).b.confirm,true);
 await ui(c);modalState.items.find(x=>x.placeholder==='Новая ссылка восстановления от собеседника').value=link;
 press('Принять новую ссылку восстановления');assert.notEqual(calls.at(-1).path,'reconnect-accept');await press('Подтверждаю восстановление');assert.equal(calls.at(-1).path,'reconnect-accept');assert.equal(calls.at(-1).b.confirm,true);
 const sort=new Function(app.slice(app.indexOf('function contactConnections('),app.indexOf('function uniqueContactCards('))+'\nreturn contactConnections;')();
 assert.equal(sort([{id:'old',peer:c.peer,archived:1,last_message_at:100},{id:'new',peer:c.peer,archived:0,last_message_at:0}],c.peer)[0].id,'new');
});

test('simultaneous fresh repairs arbitrate safely; the losing invitation never replaces archives',async()=>{
 const {a,b,ai,bi,w}=await setupBroken();
 try{
  const ar=await body(await call(a,'/api/reconnect-invite',{contact:ai.id,confirm:true})),br=await body(await call(b,'/api/reconnect-invite',{contact:bi.id,confirm:true}));
  let entered=0,release;const gate=new Promise(r=>release=r);
  w.setHook(async(url,init,dispatch)=>{if(new URL(url).pathname==='/federation/reconnect'){if(++entered===2)release();await gate;}return dispatch(url,init);});
  const responses=await Promise.all([call(a,'/api/reconnect-accept',{contact:ai.id,link:br.link,confirm:true}),call(b,'/api/reconnect-accept',{contact:bi.id,link:ar.link,confirm:true})]);
  assert.ok(responses.some(r=>r.status===200));assert.ok(responses.every(r=>[200,409].includes(r.status)));
  assert.equal(allOld(a),1);assert.equal(allOld(b),1);
  const winner=[linkParts(ar.link),linkParts(br.link)].sort((x,y)=>x.id.localeCompare(y.id))[0];
  assert.deepEqual(active(a),[{id:winner.id,secret:winner.secret,peer:b.origin}]);
  assert.deepEqual(active(b),[{id:winner.id,secret:winner.secret,peer:a.origin}]);
  w.setHook(null);await traffic(a,b,winner.id);
 }finally{w.close();}
});

test('P2 integration: old incoming deletion markers survive archival and cannot mask fresh pair IDs',async()=>{
 const {a,b,ai,bi,w}=await setupBroken();
 try{
  const messageId=fakeId(1),oldSecret=linkParts(ai.link).secret;
  await body(await call(a,'/api/chat-cleanup',{contact:ai.id,kind:'text',from:100,to:101,confirm:true}));
  assert.ok(a.local.prepare('SELECT 1 FROM deleted_message_ids WHERE contact=? AND id=?').get(ai.id,messageId));
  const oldPart=()=>worker.fetch(new Request(a.origin+'/federation/media-part?'+new URLSearchParams({id:ai.id,from:b.origin,messageId,part:'0'}),{method:'POST',headers:{authorization:'Bearer '+oldSecret,'content-type':'application/octet-stream'},body:Uint8Array.of(0)}),a.env);
  assert.deepEqual(await body(await oldPart()),{ok:true}); // Active tombstone remains idempotent.
  const fresh=await body(await call(a,'/api/reconnect-invite',{contact:ai.id,confirm:true}));
  await body(await call(b,'/api/reconnect-accept',{contact:bi.id,link:fresh.link,confirm:true}));
  assert.equal((await oldPart()).status,403); // Archives never acknowledge new federation parts.
  assert.ok(a.local.prepare('SELECT 1 FROM deleted_message_ids WHERE contact=? AND id=?').get(ai.id,messageId));
  assert.equal(a.local.prepare('SELECT 1 FROM messages WHERE contact=? AND id=?').get(ai.id,messageId),undefined);
  assert.equal((await body(await call(b,'/api/send',{contact:fresh.id,id:messageId,text:'New pair, same message ID'}))).delivered,true);
  assert.equal((await body(await call(a,'/api/messages?contact='+fresh.id))).messages[0].body,'New pair, same message ID');
  assert.equal(a.local.prepare('SELECT 1 FROM deleted_message_ids WHERE contact=? AND id=?').get(fresh.id,messageId),undefined);
 }finally{w.close();}
});
