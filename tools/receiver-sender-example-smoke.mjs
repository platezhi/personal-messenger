// Offline Python sender -> actual receiver Worker with synthetic SQLite data.
// No provider, webhook, external HTTP or filesystem key. Synthetic source only.
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync,readdirSync} from 'node:fs';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {createHash,createHmac} from 'node:crypto';
import worker from '../src/worker.js';
const dir=new URL('../migrations/',import.meta.url),schema=readdirSync(dir).filter(f=>f.endsWith('.sql')).sort().map(f=>readFileSync(new URL(f,dir),'utf8')).join('\n');
const db=new DatabaseSync(':memory:');db.exec(schema);
const owner='synthetic-owner-only-'+ 'q'.repeat(32),origin='https://receiver.synthetic.workers.dev';
const env={OWNER_KEY:owner,ENABLE_API_RECEIVER:'1',DB:{prepare(q){const stmt=db.prepare(q);return {bind(...args){return {first:async()=>stmt.get(...args),all:async()=>({results:stmt.all(...args)}),run:async()=>stmt.run(...args)};}}}}};
const api=(path,body,auth=owner)=>worker.fetch(new Request(origin+'/api/receiver/'+path,{method:body===undefined?'GET':'POST',headers:{Authorization:'Bearer '+auth,'Content-Type':'application/json'},body:body===undefined?undefined:JSON.stringify(body)}),env);
function signed(source,id,event,time=String(Math.floor(Date.now()/1000))){
 const py=spawnSync('python3',['-B','-c',"import sys,json,base64;sys.path.insert(0,sys.argv[1]);from send_once import event_bytes,signed_headers;d=json.load(sys.stdin);raw=event_bytes(d['event']);print(json.dumps({'headers':signed_headers(d['endpoint'],d['secret'],d['id'],raw,d['stamp']),'body':base64.b64encode(raw).decode()}))",fileURLToPath(new URL('../examples/receiver/',import.meta.url))],{input:JSON.stringify({endpoint:origin+source.path,secret:source.secret,id,event,stamp:time}),encoding:'utf8'});
 assert.equal(py.status,0,'synthetic signer failed');const r=JSON.parse(py.stdout);const raw=Buffer.from(r.body,'base64');
 const expected=createHmac('sha256',Buffer.from(source.secret,'hex')).update(['svyaz-api-receiver-v1','POST',origin,source.path,time,id,createHash('sha256').update(raw).digest('hex')].join('\n')).digest('hex');
 assert.equal(r.headers['X-Svyaz-Signature'],expected);assert.equal(Object.hasOwn(r.headers,'Authorization'),false);
 return {headers:r.headers,raw};
}
const ingress=(source,request)=>worker.fetch(new Request(origin+source.path,{method:'POST',headers:request.headers,body:request.raw}),env);
const fetchOriginal=globalThis.fetch;globalThis.fetch=async()=>{throw Error('offline fixture blocks network');};
try{
 const create=async name=>{const r=await api('create',{name,allowedKind:'notification',blockedTerms:[],category:'device',deliveryMode:'priority',priorityTerms:['Test leak']});assert.equal(r.status,201);return r.json();};
 const a=await create('Fixture A'),b=await create('Fixture B'),id='c'.repeat(32),event={v:1,kind:'notification',title:'Test leak',text:'Синтетическое событие ⚡'};
 const request=signed(a,id,event);
 assert.equal((await ingress(a,request)).status,202);assert.equal((await ingress(a,signed(a,id,event))).status,200);
 assert.equal((await ingress(a,signed(a,id,{...event,text:'Different'}))).status,409);assert.equal((await ingress(b,request)).status,403);
 const stale=String(Math.floor(Date.now()/1000)-301);assert.equal((await ingress(a,signed(a,'d'.repeat(32),event,stale))).status,403);
 const feed=await api('feed?source='+a.id);assert.equal(feed.status,200);const events=(await feed.json()).events;assert.equal(events.length,1);assert.equal(events[0].body,event.text);assert.equal(events[0].priority,'urgent');
 assert.equal((await api('feed',undefined,a.secret)).status,401);
 const revoke=await api('revoke',{id:a.id,confirm:true});assert.equal(revoke.status,200);
 assert.equal((await ingress(a,signed(a,'e'.repeat(32),event))).status,403);
 assert.equal(db.prepare('SELECT count(*) n FROM messages').get().n,0);
 console.log('PASS offline Python sender -> actual synthetic receiver: HMAC byte parity with Node, 202/200/409, cross-source/time/revoke/owner-auth, priority is owner-derived, no external network.');
}finally{globalThis.fetch=fetchOriginal;db.close();}
