import {workerModuleOptions} from './workerd-module-options.mjs';
// Optional local Workerd + D1 smoke. No Cloudflare account / external fetches.
// If the dev dependency is installed elsewhere, set SVYAZ_MINIFLARE to its index.js.
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {readFileSync,readdirSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {createHash,createHmac} from 'node:crypto';
const {Miniflare,Log,LogLevel,convertV4MiniflareOptions}=await import(process.env.SVYAZ_MINIFLARE||'miniflare');
const dir=new URL('../migrations/',import.meta.url),migration='0026_api_receiver_mvp.sql',preferences='0027_receiver_inbox_preferences.sql';
function statements(source){
 const r=spawnSync('python',['-c',"import sqlite3,sys,json\na=[];buf=''\nfor line in sys.stdin:\n buf+=line\n if sqlite3.complete_statement(buf): a.append(buf);buf=''\nif buf.strip() and not all(x.strip().startswith('--') for x in buf.splitlines() if x.strip()): raise Exception('incomplete migration')\nprint(json.dumps(a))"],{input:source,encoding:'utf8'});assert.equal(r.status,0,r.stderr);return JSON.parse(r.stdout);
}
const base=statements(readdirSync(dir).filter(f=>f.endsWith('.sql')&&f!==migration&&f!==preferences&&!f.startsWith('0041_')).sort().map(f=>readFileSync(new URL(f,dir),'utf8')).join('\n')),late=statements(readFileSync(new URL(migration,dir),'utf8'));
const owner='synthetic-owner-do-not-use-'.repeat(2),origin='https://receiver.local-smoke.workers.dev',logs=[],outbound=[];
const mf=new Miniflare(convertV4MiniflareOptions({log:new Log(LogLevel.NONE),handleStructuredLogs:x=>logs.push(x),telemetry:{enabled:false},cf:false,logRequests:false,workers:[{name:'synthetic-receiver',unsafeRegisterWorker:false,...workerModuleOptions(new URL('../',import.meta.url)),compatibilityDate:'2026-12-01',compatibilityFlags:['global_fetch_strictly_public','fetch_redirect_error'],bindings:{OWNER_KEY:owner,ENABLE_API_RECEIVER:'1'},d1Databases:{DB:'receiver-smoke'},outboundService:async incoming=>{outbound.push(new URL(incoming.url).origin);throw Error('External network blocked by local test');}}]}));
const api=(op,body,auth=owner)=>mf.dispatchFetch(origin+'/api/'+op,{method:body===undefined?'GET':'POST',headers:{Authorization:'Bearer '+auth,'Content-Type':'application/json'},body:body===undefined?undefined:JSON.stringify(body)});
const res=async(r,status)=>{assert.equal(r.status,status,await r.clone().text());return r.json();};
const id=n=>n.toString(16).padStart(32,'0');
function ingress(source,event,raw,secret=source.secret){
 const time=String(Math.floor(Date.now()/1000)),digest=createHash('sha256').update(raw).digest('hex'),signature=createHmac('sha256',Buffer.from(secret,'hex')).update(['svyaz-api-receiver-v1','POST',origin,source.path,time,event,digest].join('\n')).digest('hex');
 return mf.dispatchFetch(origin+source.path,{method:'POST',headers:{'Content-Type':'application/json','X-Svyaz-Time':time,'X-Svyaz-Event':event,'X-Svyaz-Signature':signature},body:raw});
}
const send=(text,kind='notification')=>JSON.stringify({v:1,kind,title:'Synthetic',text});
try{
 const db=await mf.getD1Database('DB');for(const s of base)await db.prepare(s).run();
 // Populated installed database before the new isolated migration.
 await res(await api('profile',{name:'Local fixture'}),200);
 await db.prepare('INSERT INTO contacts(id,peer,secret,name,created) VALUES(?,?,?,?,?)').bind(id(1),'https://contact.fixture.workers.dev','b'.repeat(64),'Personal contact',Date.now()).run();
 await db.prepare('INSERT INTO messages(contact,id,direction,body,created,delivered) VALUES(?,?,?,?,?,?)').bind(id(1),id(2),'in','Existing personal text',Date.now(),1).run();
 const before=await res(await api('sync'),200);
 assert.equal((await api('receiver/sources')).status,503);
 for(const s of late)await db.prepare(s).run();
 // Populate exact 0026 before applying the new preferences. No receiver route is enabled for real owners before migration.
 const legacySource=id(901),legacyEvent=id(902),legacyTime=Date.now();
 await db.prepare('INSERT INTO receiver_sources(id,name,generation,active,allowed_kind,blocked_terms,created,changed) VALUES(?,?,?,?,?,?,?,?)').bind(legacySource,'Legacy fixture','e'.repeat(64),1,'both','[]',legacyTime,legacyTime).run();
 await db.prepare('INSERT INTO receiver_events(source_id,event_id,digest,kind,title,body,outcome,visible,received_at) VALUES(?,?,?,?,?,?,?,?,?)').bind(legacySource,legacyEvent,'a'.repeat(64),'message','Old','Existing event','accepted',1,legacyTime).run();
 for(const s of statements(readFileSync(new URL(preferences,dir),'utf8')))await db.prepare(s).run();
 for(const f of readdirSync(dir).filter(f=>f.startsWith('0041_')).sort())for(const s of statements(readFileSync(new URL(f,dir),'utf8')))await db.prepare(s).run();
 const installed=await db.prepare('SELECT body,read_at,priority,digest FROM receiver_events WHERE source_id=? AND event_id=?').bind(legacySource,legacyEvent).first();
 assert.deepEqual(installed,{body:'Existing event',read_at:legacyTime,priority:'normal',digest:'a'.repeat(64)});
 assert.equal((await res(await api('sync'),200)).token,before.token);
 assert.equal((await api('receiver/sources',undefined,'invalid')).status,401);assert.equal((await api('ai-dialogs/list')).status,404);assert.equal((await api('groups/list',{})).status,404);
 const a=await res(await api('receiver/create',{name:'External A',allowedKind:'both',blockedTerms:['blocked'],category:'device',deliveryMode:'priority',priorityTerms:['Протечка']}),201),b=await res(await api('receiver/create',{name:'External B',allowedKind:'both',blockedTerms:[]}),201);
 assert.notEqual(a.secret,b.secret);assert.ok(!JSON.stringify(await res(await api('receiver/sources'),200)).includes(a.secret));
 const raw=send('External <script>literal</script>');
 assert.equal((await ingress(a,id(101),raw,b.secret)).status,403);
 const concurrent=await Promise.all(Array.from({length:10},()=>ingress(a,id(101),raw)));
 assert.equal(concurrent.filter(r=>r.status===202).length,1);assert.equal(concurrent.filter(r=>r.status===200).length,9);
 assert.equal((await ingress(a,id(101),send('changed'))).status,409);
 assert.equal((await ingress(b,id(101),raw)).status,202);
 const filtered=await res(await ingress(a,id(102),send('Blocked word')),202);assert.deepEqual(filtered,{ok:true,duplicate:false});
 const listed=await res(await api('receiver/feed?source='+a.id),200);assert.equal(listed.events.length,1);assert.equal(listed.events[0].body,'External <script>literal</script>');
 assert.equal((await api('receiver/clear',{id:a.id,confirm:true})).status,200);
 const tombstone=await db.prepare('SELECT title,body,visible FROM receiver_events WHERE source_id=? AND event_id=?').bind(a.id,id(101)).first();assert.deepEqual(tombstone,{title:null,body:null,visible:0});
 assert.equal((await ingress(a,id(101),raw)).status,200);assert.equal((await res(await api('receiver/feed?source='+a.id),200)).events.length,0);
 const rotated=await res(await api('receiver/rotate',{id:a.id,confirm:true}),200);assert.equal((await ingress(a,id(103),raw)).status,403);
 assert.equal((await ingress(rotated,id(103),raw)).status,202);
 assert.equal((await ingress(rotated,id(104),send('Батарея 15%'))).status,202);
 assert.equal((await ingress(rotated,id(105),send('Протечка'))).status,202);
 const urgent=await res(await api('receiver/feed?category=device&priority=urgent&unread=1'),200);assert.equal(urgent.events.length,1);assert.equal(urgent.events[0].body,'Протечка');
 assert.equal((await res(await api('receiver/mark-read',{id:a.id,eventIds:[id(105)]}),200)).marked,1);
 assert.equal((await res(await api('receiver/feed?category=device&priority=urgent&unread=1'),200)).events.length,0);
 assert.equal((await res(await api('receiver/summary'),200)).summary.find(x=>x.source_id===a.id).urgent_count,1);
 const burst=await Promise.all(Array.from({length:65},(_,i)=>ingress(b,id(200+i),send('burst'))));
 assert.equal(burst.filter(r=>r.status===202).length,59);assert.equal(burst.filter(r=>r.status===429).length,6);
 await res(await api('receiver/revoke',{id:a.id,confirm:true}),200);assert.equal((await ingress(rotated,id(104),raw)).status,403);
 await res(await api('receiver/delete',{id:a.id,confirm:true}),200);assert.equal((await db.prepare('SELECT count(*) n FROM receiver_events WHERE source_id=?').bind(a.id).first()).n,0);
 const messages=await res(await api('messages?contact='+id(1)),200);assert.equal(messages.messages.length,1);assert.equal(messages.messages[0].body,'Existing personal text');
 assert.equal((await res(await api('sync'),200)).token,before.token);
 assert.equal((await db.prepare('SELECT count(*) n FROM ai_dialog_turns').first()).n,0);assert.equal((await db.prepare('SELECT count(*) n FROM gm_groups').first()).n,0);assert.equal(outbound.length,0);assert.ok(!JSON.stringify(logs).includes(a.secret)&&!JSON.stringify(logs).includes(b.secret));
 console.log('PASS actual Workerd/D1: late 0026+0027 on populated schema, signed IoT battery/leak, category/priority/read/summary, isolated inbox, owner auth, HMAC/cross-source denial, concurrent idempotency and quota, filter, clear tombstone, rotation/revoke/delete, no outbound request or secret logs, personal history and sync unchanged.');
}finally{await mf.dispose();}
