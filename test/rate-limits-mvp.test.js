import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createHash,createHmac} from 'node:crypto';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync,readdirSync} from 'node:fs';
import worker from '../src/worker.js';
import {translateServerError} from '../public/i18n.js';
const migrations=new URL('../migrations/',import.meta.url);
const schema=readdirSync(migrations).filter(x=>x.endsWith('.sql')).sort().map(x=>readFileSync(new URL(x,migrations),'utf8')).join('\n');
const owner='fixture-owner-key-'.repeat(3), rateKey='fixture-test-only-hmac-'.repeat(3);
const peer='https://one.example.workers.dev',peer2='https://two.example.workers.dev',origin='https://receiver.example.workers.dev';
const cid='a'.repeat(32),cid2='b'.repeat(32),secret='1'.repeat(64),secret2='2'.repeat(64);
const id=n=>n.toString(16).padStart(32,'0');
const direct='203.0.113.7',shared='2a06:98c0:3600::103',PART=512*1024;
const defaults={LOGIN_FAILURE_RATE:12,FED_SOURCE_RATE:180,FED_CONTACT_RATE:300,FED_MEDIA_RATE:600};
function limiter(limit){
 let counts=new Map(),calls=[];
 return {calls,counts,clear(){counts.clear();},async limit({key}){calls.push(key);const n=(counts.get(key)||0)+1;counts.set(key,n);return {success:n<=limit};}};
}
function fixture(t,overrides={}){
 const local=new DatabaseSync(':memory:');local.exec(schema);t.after(()=>local.close());
 let reads=0,writes=0;
 const db={prepare(q){const stmt=local.prepare(q);return {bind(...args){args=args.map(x=>x instanceof ArrayBuffer?new Uint8Array(x):x);return {first:async()=>{reads++;return stmt.get(...args);},all:async()=>{reads++;return {results:stmt.all(...args)};},run:async()=>{writes++;return stmt.run(...args);}};}}},batch:async statements=>Promise.all(statements.map(s=>s.run()))};
 const env={OWNER_KEY:owner,DB:db,RATE_LIMIT_MVP_ENABLED:'1',RATE_LIMIT_MVP_KEY:rateKey};
 for(const [k,n] of Object.entries({...defaults,...overrides}))env[k]=limiter(n);
 local.prepare('INSERT INTO settings(id,name,origin) VALUES(1,?,?)').run('Receiver',origin);
 for(const [c,s,p] of [[cid,secret,peer],[cid2,secret2,peer2]])local.prepare('INSERT INTO contacts(id,secret,peer,name,created) VALUES(?,?,?,?,?)').run(c,s,p,'Contact',Date.now());
 function request(path,{key=secret,body,ip=shared,cf=true,headers={},method=body===undefined?'GET':'POST',raw=false}={}){
  const reqHeaders={...(key===null?{}:{authorization:'Bearer '+key}),'content-type':'application/json',...(ip===null?{}:{'cf-connecting-ip':ip}),...headers};
  const r=new Request(origin+path,{method,headers:reqHeaders,body:body===undefined?undefined:raw?body:JSON.stringify(body)});
  if(cf)Object.defineProperty(r,'cf',{value:{colo:'TEST'}});
  return worker.fetch(r,env);
 }
 const message=(n,options={},overrides={})=>request('/federation/message',{body:{id:cid,from:peer,messageId:id(n),text:'fixture '+n,...overrides},...options});
 return {local,env,request,message,reads:()=>reads,writes:()=>writes};
}
const success=async p=>{const r=await p;assert.equal(r.status,200,await r.clone().text());return r.json();};
function limited(r){assert.equal(r.status,429);assert.equal(r.headers.get('Retry-After'),'60');assert.equal(r.headers.get('Cache-Control'),'no-store');}
test('owner failures share opaque direct-source bucket, XFF cannot rotate it, correct owner and another source unaffected',async t=>{
 const f=fixture(t,{LOGIN_FAILURE_RATE:3});
 const results=await Promise.all(Array.from({length:12},(_,i)=>f.request('/api/state',{key:i?'bad-'+i:null,ip:direct,headers:{'x-forwarded-for':'198.51.100.'+i,'x-real-ip':'192.0.2.'+i}})));
 assert.equal(results.filter(r=>r.status===401).length,3);results.filter(r=>r.status!==401).forEach(limited);
 assert.equal(f.reads(),0);assert.equal(f.writes(),0);
 const keys=f.env.LOGIN_FAILURE_RATE.calls;
 assert.equal(new Set(keys).size,1);assert.match(keys[0],/^[0-9a-f]{64}$/);
 assert.notEqual(keys[0],rateKey);assert.ok(!keys[0].includes(direct));assert.ok(!keys[0].includes(owner));
 assert.equal((await f.request('/api/state',{key:'wrong',ip:'203.0.113.8'})).status,401);
 await success(f.request('/api/state',{key:owner,ip:direct}));
 assert.equal(f.env.LOGIN_FAILURE_RATE.calls.length,13);
 assert.equal(f.env.FED_SOURCE_RATE.calls.length,0);
});
test('malformed/oversized/no-bearer federation requests never reach D1 or create limiter or database keys',async t=>{
 const f=fixture(t);
 const huge=new Uint8Array(PART+1);
 const cases=[
  f.request('/federation/message',{key:null,body:'{',raw:true}),
  f.request('/federation/message',{key:'bad',body:'x'.repeat(25000),raw:true}),
  f.request('/federation/not-found',{body:{id:cid,from:peer}}),
  f.request('/federation/message',{body:'{}',raw:true}),
  f.request('/federation/message',{body:'{"x":"'+ 'x'.repeat(24001)+'"}',raw:true}),
  f.request('/federation/message',{body:{id:cid,from:peer},headers:{'content-length':'24001'}}),
  f.message(1,{}, {id:'not-an-id'}),
  f.message(1,{}, {from:'https://malicious.example.com'}),
  f.request('/federation/media-part?'+new URLSearchParams({id:cid,messageId:id(1),from:peer,part:8}),{body:Uint8Array.of(1),raw:true,headers:{'content-type':'application/octet-stream'}}),
  f.request('/federation/media-part?'+new URLSearchParams({id:cid,messageId:id(1),from:peer,part:0}),{body:huge,raw:true,headers:{'content-type':'application/octet-stream','content-length':String(huge.length)}})
 ];
 const results=await Promise.all(cases);
 assert.ok(results.every(r=>[400,403,404,413].includes(r.status)));
 assert.equal(results[5].status,413);assert.equal(results[9].status,413);
 assert.equal(f.reads(),0);assert.equal(f.writes(),0);
 assert.equal(f.env.FED_CONTACT_RATE.calls.length,0);assert.equal(f.env.FED_MEDIA_RATE.calls.length,0);
});
test('direct valid-shaped guesses are source-limited before D1 even with fake from/id/key; other source and authentic Worker unaffected',async t=>{
 const f=fixture(t,{FED_SOURCE_RATE:4});
 const responses=await Promise.all(Array.from({length:20},(_,i)=>f.message(i,{ip:direct,key:id(i).repeat(2),headers:{'x-forwarded-for':'198.51.100.'+i}},{id:id(100+i),from:i%2?peer:peer2})));
 assert.equal(responses.filter(r=>r.status===403).length,4);responses.filter(r=>r.status!==403).forEach(limited);
 assert.equal(f.reads(),4);assert.equal(f.writes(),0);assert.equal(f.env.FED_CONTACT_RATE.calls.length,0);
 assert.equal(new Set(f.env.FED_SOURCE_RATE.calls).size,1);
 await success(f.message(21,{ip:'203.0.113.8'}));
 await success(f.message(22,{ip:shared}));
 assert.equal(f.local.prepare('SELECT COUNT(*) n FROM messages').get().n,2);
});
test('missing Cloudflare context, forwarding headers, shared and alternate IPv6 spelling, or CF-Worker cannot poison one shared source bucket',async t=>{
 const f=fixture(t,{FED_SOURCE_RATE:0,LOGIN_FAILURE_RATE:0});
 const requests=[{ip:shared},{ip:'2A06:98C0:3600:0:0:0:0:0103'},{ip:direct,headers:{'cf-worker':'fixture.workers.dev'}},{ip:direct,cf:false},{ip:null,headers:{'x-forwarded-for':direct}},{ip:'one,two'},{ip:direct,headers:{'cf-ew-via':'1'}}];
 for(const options of requests){
  assert.equal((await f.message(1,{...options,key:'9'.repeat(64)})).status,403);
  assert.equal((await f.request('/api/state',{...options,key:'invalid'})).status,401);
 }
 assert.equal(f.env.FED_SOURCE_RATE.calls.length,0);assert.equal(f.env.LOGIN_FAILURE_RATE.calls.length,0);
 await success(f.message(2));assert.equal(f.env.FED_CONTACT_RATE.calls.length,1);
});
test('only authenticated correct contact/from can spend its isolated budget; media and unrelated contacts remain independent',async t=>{
 const f=fixture(t,{FED_CONTACT_RATE:2});
 for(let i=0;i<10;i++){
  assert.equal((await f.message(i,{key:'9'.repeat(64)})).status,403);
  assert.equal((await f.message(i,{}, {from:peer2})).status,403);
 }
 assert.equal(f.env.FED_CONTACT_RATE.calls.length,0);
 const responses=await Promise.all([f.message(101),f.message(102),f.message(103),f.message(104)]);
 assert.equal(responses.filter(r=>r.status===200).length,2);responses.filter(r=>r.status!==200).forEach(limited);
 await success(f.message(105,{key:secret2},{id:cid2,from:peer2}));
 await success(f.request('/federation/media-capabilities',{body:{id:cid,from:peer}}));
 assert.equal(new Set(f.env.FED_CONTACT_RATE.calls).size,2);
 assert.notEqual(f.env.FED_CONTACT_RATE.calls[0],f.env.FED_MEDIA_RATE.calls[0]);
 assert.equal(f.local.prepare('SELECT COUNT(*) n FROM messages').get().n,3);
 f.env.FED_CONTACT_RATE.clear();
 const saved=f.local.prepare('SELECT id,body FROM messages WHERE contact=? LIMIT 1').get(cid);
 await success(f.request('/federation/message',{body:{id:cid,from:peer,messageId:saved.id,text:saved.body}}));
 assert.equal(f.local.prepare('SELECT COUNT(*) n FROM messages').get().n,3);
});
test('normal burst, full 4 MiB multipart, duplicate chunks and finish, and invite/read/profile/E2EE routes work under proposed budgets',async t=>{
 const f=fixture(t);
 for(let i=1;i<=30;i++)await success(f.message(i));
 const media=new Uint8Array(8*PART);media[0]=1;media[media.length-1]=5;
 const digest=Buffer.from(await crypto.subtle.digest('SHA-256',media)).toString('hex'),messageId=id(501),common={id:cid,from:peer,messageId};
 await success(f.request('/federation/media-capabilities',{body:{id:cid,from:peer}}));
 const meta={...common,name:'synthetic.bin',mime:'application/octet-stream',size:media.length,digest};
 await success(f.request('/federation/media-start',{body:meta}));
 for(let i=0;i<8;i++){
  const path='/federation/media-part?'+new URLSearchParams({...common,part:i});
  const options={body:media.slice(i*PART,(i+1)*PART),raw:true,headers:{'content-type':'application/octet-stream'}};
  await success(f.request(path,options));await success(f.request(path,options));
 }
 await success(f.request('/federation/media-finish',{body:common}));
 assert.equal((await success(f.request('/federation/media-start',{body:meta}))).complete,true);
 await success(f.request('/federation/media-finish',{body:common}));
 assert.equal(f.local.prepare('SELECT COUNT(*) n FROM media_parts').get().n,8);
 assert.equal(f.local.prepare('SELECT COUNT(*) n FROM messages').get().n,31);
 await success(f.request('/federation/pair-check',{body:{id:cid,from:peer}}));
 await success(f.request('/federation/read',{body:{id:cid,from:peer,receipts:[{id:id(900),at:Date.now()}]}}));
 const invite=await success(f.request('/api/invite',{key:owner,body:{name:'Old node'}}));
 const [iid,token]=new URL(invite.link).hash.slice(8).split('.');
 await success(f.request('/federation/accept',{key:token,body:{id:iid,from:'https://legacy.example.workers.dev',name:'Legacy'}}));
 f.local.prepare('INSERT OR IGNORE INTO e2ee_keys(contact,secure) VALUES(?,1)').run(cid);
 assert.equal((await f.message(800)).status,409);
 assert.equal((await f.request('/federation/media-start',{body:{...meta,messageId:id(802)}})).status,409);
});
test('disabled, missing key or binding, and binding failure fail open only for rate checks, never auth or E2EE',async t=>{
 const f=fixture(t,{FED_SOURCE_RATE:0,FED_CONTACT_RATE:0,LOGIN_FAILURE_RATE:0});
 f.env.RATE_LIMIT_MVP_ENABLED='0';await success(f.message(1,{ip:direct}));
 assert.equal((await f.request('/api/state',{key:'incorrect',ip:direct})).status,401);
 f.env.RATE_LIMIT_MVP_ENABLED='1';delete f.env.RATE_LIMIT_MVP_KEY;await success(f.message(2,{ip:direct}));
 f.env.RATE_LIMIT_MVP_KEY=rateKey;delete f.env.FED_SOURCE_RATE;delete f.env.FED_CONTACT_RATE;await success(f.message(3,{ip:direct}));
 for(const k of ['FED_SOURCE_RATE','FED_CONTACT_RATE','FED_MEDIA_RATE','LOGIN_FAILURE_RATE'])f.env[k]={async limit(){throw Error('injected failure');}};
 await success(f.message(4,{ip:direct}));
 assert.equal((await f.message(5,{ip:direct,key:'9'.repeat(64)})).status,403);
 assert.equal((await f.request('/api/state',{key:'incorrect',ip:direct})).status,401);
 f.local.prepare('INSERT OR IGNORE INTO e2ee_keys(contact,secure) VALUES(?,1)').run(cid);
 assert.equal((await f.message(6,{ip:direct})).status,409);
 assert.equal(f.local.prepare('SELECT COUNT(*) n FROM messages').get().n,4);
});
test('repair verification never charges an old contact until exact proof succeeds; old pairing and other contact survive throttle',async t=>{
 const f=fixture(t,{FED_CONTACT_RATE:1});
 const fresh=id(501),freshSecret='c'.repeat(64),proof=Buffer.from(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(freshSecret))).toString('hex');
 f.local.prepare('INSERT INTO invitation_attempts(peer,invite_id,claim,expires,repair_proof,repair_old) VALUES(?,?,?,?,?,?)').run(peer,fresh,id(701),Date.now()+60000,proof,cid);
 const body={id:fresh,from:peer};
 for(let i=0;i<3;i++)assert.equal((await f.request('/federation/reconnect-verify',{key:'9'.repeat(64),body})).status,403);
 assert.equal(f.env.FED_CONTACT_RATE.calls.length,0);
 assert.equal((await success(f.request('/federation/reconnect-verify',{key:freshSecret,body}))).approved,true);
 limited(await f.request('/federation/reconnect-verify',{key:freshSecret,body}));
 await success(f.request('/federation/pair-check',{key:secret2,body:{id:cid2,from:peer2}}));
 assert.equal(f.local.prepare('SELECT COUNT(*) n FROM contacts').get().n,2);
});
test('old sender retry queue preserves 429-failed message and due backoff, then retries successful acknowledgement without duplicate',async t=>{
 const f=fixture(t);
 const realFetch=globalThis.fetch,realNow=Date.now;
 let clock=realNow(),blocked=true,attempts=0,saved=new Set();
 t.after(()=>{globalThis.fetch=realFetch;Date.now=realNow;});
 Date.now=()=>clock;
 globalThis.fetch=async(url,init)=>{
  assert.equal(new URL(url).origin,peer);
  if(new URL(url).pathname==='/federation/profile')return Response.json({profile:{name:'Contact'}});
  assert.equal(new URL(url).pathname,'/federation/message');attempts++;
  if(blocked)return Response.json({error:'rate-limited'},{status:429,headers:{'Retry-After':'60'}});
  saved.add(JSON.parse(init.body).messageId);return Response.json({ok:true});
 };
 const messageId=id(701),body={contact:cid,id:messageId,text:'Queued retry'};
 assert.equal((await success(f.request('/api/send',{key:owner,body}))).delivered,false);
 assert.equal(attempts,1);assert.equal(f.local.prepare('SELECT delivered FROM messages WHERE contact=? AND id=?').get(cid,messageId).delivered,0);
 await success(f.request('/api/retry',{key:owner,body:{}}));
 const queued=f.local.prepare('SELECT delivered,retry_after FROM messages WHERE contact=? AND id=?').get(cid,messageId);
 assert.equal(queued.delivered,0);assert.ok(queued.retry_after>clock);assert.equal(attempts,2);
 await success(f.request('/api/retry',{key:owner,body:{}}));assert.equal(attempts,2);
 clock+=60001;blocked=false;
 await success(f.request('/api/retry',{key:owner,body:{}}));
 assert.equal(f.local.prepare('SELECT delivered FROM messages WHERE contact=? AND id=?').get(cid,messageId).delivered,1);
 assert.equal(saved.size,1);
 await success(f.request('/api/retry',{key:owner,body:{}}));assert.equal(attempts,3);
});


test('newer group routes retain separate gate and authentication; personal limit cannot consume a group bucket',async t=>{
 const f=fixture(t,{FED_SOURCE_RATE:0,FED_CONTACT_RATE:0});
 const body={group:id(201),member:id(202),from:peer};
 assert.equal((await f.request('/federation/groups/sync',{body,ip:direct})).status,404);
 assert.equal(f.reads(),0);
 f.env.SVYAZ_GROUPS_MVP='1';
 assert.equal((await f.request('/federation/groups/sync',{body,ip:direct,key:'bad'})).status,403);
 assert.equal((await f.request('/federation/groups/sync',{body,ip:direct,key:secret})).status,403);
 assert.equal(f.env.FED_SOURCE_RATE.calls.length,0);
 assert.equal(f.env.FED_CONTACT_RATE.calls.length,0);
 assert.equal(f.writes(),0);
});

test('exact 429 response is localized without changing unknown diagnostics',()=>{
 const msg='Слишком много запросов. Повторите позже.';
 assert.equal(translateServerError('en',msg),'Too many requests. Try again later.');
 assert.equal(translateServerError('ru',msg),msg);
 assert.equal(translateServerError('en',msg+' xyz'),msg+' xyz');
});


test('new HMAC receiver 0026 has its own gate, authentication and event quota, separate from personal rate limits',async t=>{
 const f=fixture(t,{FED_SOURCE_RATE:0,FED_CONTACT_RATE:0,FED_MEDIA_RATE:0,LOGIN_FAILURE_RATE:0});
 const cfg={name:'Fixture device',allowedKind:'both',blockedTerms:[]};
 assert.equal((await f.request('/api/receiver/create',{key:owner,body:cfg,ip:direct})).status,404);
 assert.equal((await f.request('/api/receiver/create',{key:'wrong',body:cfg,ip:direct})).status,429);
 f.env.ENABLE_API_RECEIVER='1';
 const created=await f.request('/api/receiver/create',{key:owner,body:cfg,ip:direct});assert.equal(created.status,201);const source=await created.json();
 const raw=JSON.stringify({v:1,kind:'notification',text:'synthetic device'}),event=id(700),time=String(Math.floor(Date.now()/1000)),digest=createHash('sha256').update(raw).digest('hex');
 const signature=createHmac('sha256',Buffer.from(source.secret,'hex')).update(['svyaz-api-receiver-v1','POST',origin,source.path,time,event,digest].join('\n')).digest('hex');
 const options={key:null,raw:true,body:raw,ip:direct,headers:{'x-svyaz-time':time,'x-svyaz-event':event,'x-svyaz-signature':signature}};
 assert.equal((await f.request(source.path,{...options,headers:{...options.headers,'x-svyaz-signature':'0'.repeat(64)}})).status,403);
 assert.equal((await f.request(source.path,options)).status,202);
 assert.equal((await f.request(source.path,options)).status,200);
 assert.equal(f.env.FED_SOURCE_RATE.calls.length,0);assert.equal(f.env.FED_CONTACT_RATE.calls.length,0);assert.equal(f.env.FED_MEDIA_RATE.calls.length,0);
 assert.equal(f.local.prepare('SELECT count(*) n FROM receiver_events').get().n,1);
 assert.equal((await f.request('/api/receiver/feed',{key:owner,ip:direct})).status,200);
});

test('Grok access diagnostic retains authorization, explicit consent and unconfigured state when owner failure bucket is exhausted',async t=>{
 const f=fixture(t,{LOGIN_FAILURE_RATE:0,FED_SOURCE_RATE:0,FED_CONTACT_RATE:0,FED_MEDIA_RATE:0});
 const original=globalThis.fetch;let outgoing=0;globalThis.fetch=async()=>{outgoing++;throw Error('No external calls');};t.after(()=>{globalThis.fetch=original;});
 assert.equal((await f.request('/api/grok-access',{key:'bad',ip:direct,body:{confirm:true}})).status,429);
 assert.equal(f.reads(),0);assert.equal(f.writes(),0);
 assert.equal((await f.request('/api/grok-access',{key:owner,ip:direct,body:{confirm:false}})).status,400);
 const proper=await f.request('/api/grok-access',{key:owner,ip:direct,body:{confirm:true}});
 assert.equal(proper.status,200);const data=await proper.json();assert.ok(JSON.stringify(data).includes('unconfigured'));
 assert.equal(outgoing,0);assert.equal(f.env.FED_SOURCE_RATE.calls.length,0);
});
