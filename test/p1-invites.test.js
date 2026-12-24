import {test} from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync,readdirSync} from 'node:fs';
import worker from '../src/worker.js';

const migrations=new URL('../migrations/',import.meta.url);
const schema=readdirSync(migrations).filter(x=>x.endsWith('.sql')).sort().map(x=>readFileSync(new URL(x,migrations),'utf8')).join('\n');
function makeNode(name){
 const local=new DatabaseSync(':memory:');local.exec(schema);
 const db={prepare(q){const s=local.prepare(q);return {bind(...args){return {first:async()=>s.get(...args),all:async()=>({results:s.all(...args)}),run:async()=>s.run(...args)};}}},batch:async ss=>Promise.all(ss.map(s=>s.run()))};
 return {origin:'https://'+name+'.invite.workers.dev',key:name.repeat(32),env:{DB:db,OWNER_KEY:name.repeat(32)},local};
}
const call=(n,path,data)=>worker.fetch(new Request(n.origin+path,{method:data===undefined?'GET':'POST',headers:{authorization:'Bearer '+n.key,'content-type':'application/json'},body:data===undefined?undefined:JSON.stringify(data)}),n.env);
const body=async r=>{assert.equal(r.status,200,await r.clone().text());return r.json();};
const makeBarrier=()=>{let arrivals=0,release;const promise=new Promise(r=>release=r);return async()=>{if(++arrivals===2)release();await promise;};};
async function setup(...names){
 const ns=names.map(makeNode);
 for(const [i,n] of ns.entries())await body(await call(n,'/api/profile',{name:'Node '+i}));
 return ns;
}
function active(n){return n.local.prepare('SELECT id,secret,peer FROM contacts WHERE peer IS NOT NULL ORDER BY id').all().map(r=>({...r}));}
function linkParts(link){const u=new URL(link);const [id,secret]=u.hash.slice(8).split('.');return {peer:u.origin,id,secret};}
function mockFetch(ns,hook){
 const nodes=new Map(ns.map(n=>[n.origin,n]));const dispatch=async (url,init)=>{
  const u=new URL(url),n=nodes.get(u.origin);assert.ok(n,'unexpected external request');
  return worker.fetch(new Request(url,init),n.env);
 };
 const original=globalThis.fetch;
 globalThis.fetch=async(url,init)=>hook?hook(url,init,dispatch):dispatch(url,init);
 return ()=>{globalThis.fetch=original;for(const n of ns)n.local.close();};
}
async function checkTraffic(a,b,id){
 const mid='f'.repeat(32),reply='e'.repeat(32);
 assert.equal((await body(await call(a,'/api/send',{contact:id,id:mid,text:'Hello B'}))).delivered,true);
 assert.equal((await body(await call(b,'/api/send',{contact:id,id:reply,text:'Hello A'}))).delivered,true);
 assert.equal((await body(await call(a,'/api/messages?contact='+id))).messages.length,2);
 assert.equal((await body(await call(b,'/api/messages?contact='+id))).messages.length,2);
}

test('simultaneous cross invitations choose one shared ID and secret independent of arrival order',async()=>{
 for(const reverse of [false,true]){
  const [a,b]=await setup('a','b');
  const before=makeBarrier(),after=makeBarrier();
  const finish=mockFetch([a,b],async (url,init,dispatch)=>{
   if(new URL(url).pathname!=='/federation/accept')return dispatch(url,init);
   await before();if(reverse===(new URL(url).origin===a.origin))await new Promise(r=>setTimeout(r,5));
   const result=await dispatch(url,init);await after();return result;
  });
  try{
   const ai=await body(await call(a,'/api/invite',{})),bi=await body(await call(b,'/api/invite',{}));
   const winner=[linkParts(ai.link),linkParts(bi.link)].sort((x,y)=>x.id.localeCompare(y.id))[0];
   const result=await Promise.all([call(a,'/api/connect',{link:bi.link}),call(b,'/api/connect',{link:ai.link})]);
   for(const r of result)assert.equal((await body(r)).id,winner.id);
   assert.deepEqual(active(a),[{id:winner.id,secret:winner.secret,peer:b.origin}]);
   assert.deepEqual(active(b),[{id:winner.id,secret:winner.secret,peer:a.origin}]);
   // Re-accepting an alternate invitation never replaces the established ID.
   assert.equal((await body(await call(a,'/api/connect',{link:bi.link}))).id,winner.id);
   await checkTraffic(a,b,winner.id);
   const newLink=await body(await call(a,'/api/invite',{}));
   assert.equal((await body(await call(b,'/api/connect',{link:newLink.link}))).id,winner.id);
   assert.equal((await body(await call(b,'/api/messages?contact='+winner.id))).messages.length,2);
  }finally{finish();}
 }
});

test('cross invitation with legacy caller gives upgraded outgoing attempt priority',async()=>{
 const [upgraded,legacy]=await setup('u','l');
 const before=makeBarrier(),after=makeBarrier();
 const finish=mockFetch([upgraded,legacy],async(url,init,dispatch)=>{
  if(new URL(url).pathname!=='/federation/accept')return dispatch(url,init);
  await before();
  // Emulate 1.9.0 acceptance: legacy node has no outbound claim and ignores
  // the new capability field. For upgraded recipient use real worker.fetch.
  let response;
  if(new URL(url).origin===legacy.origin){
   const q=JSON.parse(init.body),c=legacy.local.prepare('SELECT * FROM contacts WHERE id=?').get(q.id);
   assert.equal(c.secret,init.headers.authorization.slice(7));
   legacy.local.prepare('UPDATE contacts SET peer=?,name=? WHERE id=? AND peer IS NULL AND NOT EXISTS (SELECT 1 FROM contacts WHERE peer=? AND id<>?)').run(q.from,q.name,q.id,q.from,q.id);
   response=legacy.local.prepare('SELECT peer FROM contacts WHERE id=?').get(q.id)?.peer===q.from?Response.json({name:'Legacy'}):new Response(null,{status:409});
  }else response=await dispatch(url,init);
  await after();return response;
 });
 try{
  const ui=await body(await call(upgraded,'/api/invite',{})),li=await body(await call(legacy,'/api/invite',{}));
  const {id,secret}=linkParts(ui.link);
  // Legacy outgoing request does not send crossInvite and holds no claim.
  const legacyConnect=(async()=>{
   const result=await fetch(upgraded.origin+'/federation/accept',{method:'POST',headers:{'content-type':'application/json',authorization:'Bearer '+secret},body:JSON.stringify({id,from:legacy.origin,name:'Legacy'})});
   return result.status;
  })();
  const upgradedConnect=call(upgraded,'/api/connect',{link:li.link});
  const [oldStatus,newResult]=await Promise.all([legacyConnect,upgradedConnect]);
  const winner=linkParts(li.link);
  assert.equal(oldStatus,409);
  assert.equal((await body(newResult)).id,winner.id);
  assert.deepEqual(active(upgraded),[{id:winner.id,secret:winner.secret,peer:legacy.origin}]);
  assert.deepEqual(active(legacy),[{id:winner.id,secret:winner.secret,peer:upgraded.origin}]);
  await checkTraffic(upgraded,legacy,winner.id);
 }finally{finish();}
});

test('network interruption retains short claim; rejected invite does not block another valid invite',async()=>{
 const [a,b]=await setup('x','y');
 let offline=true;
 const finish=mockFetch([a,b],(url,init,dispatch)=>{if(offline&&new URL(url).pathname==='/federation/accept')throw Error('offline');return dispatch(url,init);});
 try{
  const i1=await body(await call(b,'/api/invite',{}));
  assert.equal((await call(a,'/api/connect',{link:i1.link})).status,502);
  assert.equal(a.local.prepare('SELECT count(*) AS n FROM invitation_attempts').get().n,1);
  assert.equal(active(a).length,0);
  // Expiry releases owner from the failed attempt; no contact or chat is deleted.
  a.local.prepare('UPDATE invitation_attempts SET expires=0').run();
  await body(await call(b,'/api/revoke-invite',{id:i1.id}));offline=false;
  assert.equal((await call(a,'/api/connect',{link:i1.link})).status,502);
  assert.equal(a.local.prepare('SELECT count(*) AS n FROM invitation_attempts').get().n,0);
  const i2=await body(await call(b,'/api/invite',{}));
  assert.equal((await body(await call(a,'/api/connect',{link:i2.link}))).id,i2.id);
  await checkTraffic(a,b,i2.id);
 }finally{finish();}
});
