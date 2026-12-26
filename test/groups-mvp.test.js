import {test} from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync,readdirSync} from 'node:fs';
import {pathToFileURL} from 'node:url';
import worker from '../src/worker.js';
const legacyWorker=process.env.GROUPS_LEGACY_WORKER?(await import(pathToFileURL(process.env.GROUPS_LEGACY_WORKER))).default:worker;
// Optional local compatibility peer; no external requests. Its own migrations
// model the separately maintained test-server schema, not the main schema.
const compatWorker=process.env.GROUPS_COMPAT_WORKER?(await import(pathToFileURL(process.env.GROUPS_COMPAT_WORKER))).default:worker;
const dir=new URL('../migrations/',import.meta.url),schema=readdirSync(dir).filter(f=>f.endsWith('.sql')).sort().map(f=>readFileSync(new URL(f,dir),'utf8')).join('\n');
const compatDir=process.env.GROUPS_COMPAT_MIGRATIONS?pathToFileURL(process.env.GROUPS_COMPAT_MIGRATIONS.replace(/\/+$/,'')+'/'):null;
const compatSchema=compatDir?readdirSync(compatDir).filter(f=>f.endsWith('.sql')).sort().map(f=>readFileSync(new URL(f,compatDir),'utf8')).join('\n'):schema;
const id=n=>n.toString(16).padStart(32,'0');
const keyHash=async key=>Buffer.from(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(key))).toString('hex');
function makeNode(letter,{enabled=true,implementation=worker,dbSchema=schema}={}){
 const local=new DatabaseSync(':memory:');local.exec('PRAGMA foreign_keys=ON');local.exec(dbSchema);
 const hooks={beforeBatch:null,beforeRun:null};
 function prepare(q){const stmt=local.prepare(q);return {bind(...args){args=args.map(x=>x instanceof ArrayBuffer?new Uint8Array(x):x);const read=/^\s*SELECT\b/i.test(q);return {first:async()=>stmt.get(...args),all:async()=>({results:stmt.all(...args)}),run:async()=>{hooks.beforeRun?.(q,args);return stmt.run(...args);},execute(){hooks.beforeRun?.(q,args);return read?{results:stmt.all(...args)}:stmt.run(...args);},sql:q};}}}
 const DB={prepare,batch:async statements=>{if(hooks.beforeBatch)await hooks.beforeBatch(statements);local.exec('BEGIN IMMEDIATE');try{const results=statements.map(s=>s.execute());local.exec('COMMIT');return results;}catch(e){local.exec('ROLLBACK');throw e;}}};
 const origin='https://'+letter+'.group.workers.dev',key=letter.repeat(32),env={DB,OWNER_KEY:key,...(enabled?{SVYAZ_GROUPS_MVP:'1'}:{})};return {local,origin,key,env,hooks,implementation};
}
const call=(n,path,body,auth=n.key)=>n.implementation.fetch(new Request(n.origin+path,{method:'POST',headers:{authorization:'Bearer '+auth,'content-type':'application/json'},body:JSON.stringify(body)}),n.env);
const api=(n,op,b)=>call(n,'/api/groups/'+op,b);
const ok=async(r,status=200)=>{assert.equal(r.status,status,await r.clone().text());return r.json();};
async function fixture(t){
 const a=makeNode('a'),b=makeNode('b',{implementation:compatWorker,dbSchema:compatSchema}),c=makeNode('c'),old=makeNode('o',{enabled:false,implementation:legacyWorker}),nodes=new Map([a,b,c,old].map(n=>[n.origin,n])),offline=new Set(),network={hooks:null,requests:[]},original=globalThis.fetch;
 globalThis.fetch=async(url,init)=>{
  const u=new URL(url),n=nodes.get(u.origin);if(!n||offline.has(n.origin))throw Error('offline');
  const payload=typeof init?.body==='string'?JSON.parse(init.body):null;network.requests.push({host:u.origin,path:u.pathname,url:u.href,body:payload,authorization:init?.headers?.authorization||init?.headers?.Authorization||null});
  const next=()=>n.implementation.fetch(new Request(url,init),n.env);
  return network.hooks?network.hooks(u,init,next):next();
 };
 t.after(()=>{globalThis.fetch=original;for(const n of nodes.values())n.local.close();});
 for(const n of nodes.values())await ok(await call(n,'/api/profile',{name:n.origin[8].toUpperCase()}));
 async function connect(x,y){const invite=await ok(await call(x,'/api/invite',{}));return (await ok(await call(y,'/api/connect',{link:invite.link}))).id;}
 const ab=await connect(a,b),ac=await connect(a,c),ao=await connect(a,old);
 return {a,b,c,old,ab,ac,ao,offline,network};
}
const create=async(a,title='Fixture group')=>(await ok(await api(a,'create',{title,avatar:null,consent:true}))).group.id;
const invite=async(a,group,contact)=>(await ok(await api(a,'invite',{group,contact}))).invite;
const activeTokens=new Map();
const accept=async(n,invite,rejoinConfirm=false)=>{const result=await ok(await api(n,'accept',{invite,consent:true,rejoinConfirm})),row=n.local.prepare('SELECT secret FROM gm_local WHERE group_id=? AND member_id=?').get(invite.group,invite.member);if(row?.secret)activeTokens.set(invite.member,row.secret);return result;};
const sync=async(n,group)=>ok(await api(n,'sync',{group}));
const syncAll=async(n,group)=>{let r;for(let i=0;i<30;i++){r=await sync(n,group);if(!r.more)return r;}throw Error('sync did not catch up');};
const view=async(n,group,after)=>ok(await api(n,'state',{group,...(after===undefined?{}:{after})}));
const event=(n,group,clientId,kind,body={},target=null)=>api(n,'event',{group,clientId,kind,body,target});
const textEvent=(n,group,nid,text)=>event(n,group,id(nid),'message',{text});
const deriveJoin=async(host,invite)=>{const shared=host.local.prepare('SELECT secret FROM contacts WHERE id=?').get(invite.contact).secret,key=await crypto.subtle.importKey('raw',new TextEncoder().encode(shared),{name:'HMAC',hash:'SHA-256'},false,['sign']),text=JSON.stringify(['SVYAZ_GROUP_INVITE_V3',invite.contact,invite.host,invite.recipient,invite.group,invite.member,invite.nonce,invite.expires,invite.title]);return Buffer.from(await crypto.subtle.sign('HMAC',key,new TextEncoder().encode(text))).toString('hex');};
const proof=async(host,i,op,activeHash=null,name=null)=>{const shared=host.local.prepare('SELECT secret FROM contacts WHERE id=?').get(i.contact).secret,key=await crypto.subtle.importKey('raw',new TextEncoder().encode(shared),{name:'HMAC',hash:'SHA-256'},false,['sign']),text=JSON.stringify(['SVYAZ_GROUP_HANDOFF_V3',op,i.host,i.recipient,i.group,i.member,i.contact,await keyHash(await deriveJoin(host,i)),activeHash,name]);return Buffer.from(await crypto.subtle.sign('HMAC',key,new TextEncoder().encode(text))).toString('hex');};
const activeFor=i=>activeTokens.get(i.member);
const fetchGroup=async(host,i,op,b,raw=null,from=i.recipient)=>{
 if(op==='join'||op==='refuse'){
  const activeHash=op==='join'?(b.activeHash??await keyHash(activeFor(i)||'f'.repeat(64))):null,name=op==='join'?b.name:null;
  const fields={contact:i.contact,proof:await proof(host,i,op,activeHash,name),...(op==='join'?{activeHash,name}:{}),...b};
  return call(host,'/federation/groups/'+op,{group:i.group,member:i.member,from,...fields},raw??await deriveJoin(host,i));
 }
 return call(host,'/federation/groups/'+op,{group:i.group,member:i.member,from,...b},raw??activeFor(i)??'0'.repeat(64));
};
function assertNoCredentialOrOrigin(data,invites=[]){
 const str=JSON.stringify(data);for(const i of invites){assert.ok(!str.includes(i.nonce));assert.ok(!str.includes(i.host));assert.ok(!str.includes(i.recipient));}
 assert.doesNotMatch(str,/token_hash|invite_hash|activeHash|secret|host_origin|local_origin|"origin"/);
}

test('flag off, owner auth, explicit consent, refusal, three peers; no pre-join history or leaked secrets/origins',async t=>{
 const {a,b,c,old,ab,ac}=await fixture(t);
 assert.equal((await api(old,'list',{})).status,404);assert.equal((await call(a,'/api/groups/list',{},'bad')).status,401);
 const group=await create(a);await ok(await textEvent(a,group,1,'before B joined'));
 const bi=await invite(a,group,ab);
 assert.equal((await api(b,'accept',{invite:bi,consent:false})).status,400);
 assert.equal(b.local.prepare('SELECT count(*) n FROM gm_local').get().n,0);
 const ci0=await invite(a,group,ac);assert.equal((await ok(await api(c,'refuse',{invite:ci0,consent:false}))).status,'refused');
 assert.equal((await fetchGroup(a,ci0,'join',{name:'C'})).status,409);
 assert.equal((await accept(b,bi)).status,'active');assert.equal((await sync(b,group)).status,'synced');
 let bv=await view(b,group);assert.ok(!bv.events.some(e=>e.body.text==='before B joined'));assert.equal(bv.events[0].kind,'join');const direct=await ok(await fetchGroup(a,bi,'sync',{cursor:0}));assert.ok(direct.events.every(e=>e.seq>=direct.joinedSeq));
 await ok(await textEvent(b,group,2,'B before C'));const ci=await invite(a,group,ac);assert.equal((await accept(c,ci)).status,'active');
 await sync(c,group);let cv=await view(c,group);assert.ok(!cv.events.some(e=>e.body.text==='B before C'));
 await ok(await textEvent(a,group,3,'after both'));await syncAll(b,group);await syncAll(c,group);
 bv=await view(b,group);cv=await view(c,group);assert.ok(bv.events.some(e=>e.body.text==='after both'));assert.ok(cv.events.some(e=>e.body.text==='after both'));
 assert.equal(bv.members.length,3);assertNoCredentialOrOrigin(bv,[bi,ci]);assertNoCredentialOrOrigin(cv,[bi,ci]);
 assert.equal(a.local.prepare('SELECT token_hash FROM gm_members WHERE member_id=?').get(bi.member).token_hash,await keyHash(activeFor(bi)));
 assert.equal(a.local.prepare('SELECT count(*) n FROM messages').get().n,0);
});

test('atomic sequence, idempotence including same-ID changed text, actual concurrent federation sends and spoof rejection',async t=>{
 const {a,b,c,ab,ac}=await fixture(t),group=await create(a),bi=await invite(a,group,ab),ci=await invite(a,group,ac);
 await accept(b,bi);await accept(c,ci);
 const concurrent=await Promise.all(Array.from({length:6},(_,i)=>fetchGroup(a,i%2===0?bi:ci,'event',{clientId:id(10+i),kind:'message',body:{text:'event '+i}})));
 const outcomes=await Promise.all(concurrent.map(r=>ok(r))),sequences=outcomes.map(x=>x.seq).sort((x,y)=>x-y);
 assert.deepEqual(sequences,Array.from({length:6},(_,i)=>i+4));
 const one=await ok(await fetchGroup(a,bi,'event',{clientId:id(10),kind:'message',body:{text:'event 0'}}));assert.equal(one.seq,outcomes[0].seq);
 assert.equal((await fetchGroup(a,bi,'event',{clientId:id(10),kind:'message',body:{text:'different'}})).status,409);
 assert.equal((await fetchGroup(a,bi,'event',{clientId:id(30),kind:'message',body:{text:'spoof'}},activeFor(bi),ci.recipient)).status,403);
 assert.equal((await fetchGroup(a,ci,'event',{clientId:id(31),kind:'message',body:{text:'stolen identity'}},activeFor(bi))).status,403);
 assert.equal((await fetchGroup(a,bi,'event',{clientId:id(32),kind:'create',body:{title:'evil'}})).status,400);
 assert.equal((await fetchGroup(a,bi,'sync',{cursor:2000})).status,409);
 assert.equal(a.local.prepare('SELECT count(*) n FROM gm_events WHERE group_id=?').get(group).n,9);
 const outbox=a.local.prepare('SELECT count(*) n FROM gm_outbox WHERE group_id=?').get(group).n;assert.ok(outbox>0);
 await syncAll(b,group);await sync(b,group);assert.equal(a.local.prepare('SELECT count(*) n FROM gm_outbox WHERE group_id=? AND member_id=?').get(group,bi.member).n,0);
});

test('kick with pending/offline sends and sync racing transaction revokes token and outbox; local clear cannot resurrect',async t=>{
 const {a,b,c,ab,ac,offline,network}=await fixture(t),group=await create(a),bi=await invite(a,group,ab),ci=await invite(a,group,ac);await accept(b,bi);await accept(c,ci);
 await ok(await textEvent(a,group,40,'keep for C'));await sync(b,group);await sync(c,group);
 const before=(await view(c,group)).cursor;await ok(await api(c,'clear',{group,confirm:true}));
 offline.add(a.origin);assert.equal((await ok(await textEvent(b,group,41,'queued while offline'))).status,'queued');offline.delete(a.origin);
 // Race the final sync transaction: kick after request authentication but before the D1 batch begins.
 let raced=false;a.hooks.beforeBatch=async specs=>{
  if(!raced&&specs[0].sql.includes('offered_seq')){raced=true;a.hooks.beforeBatch=null;await ok(await event(a,group,id(42),'kick',{},bi.member));}
 };
 const kicked=await sync(b,group);assert.equal(kicked.status,'revoked');assert.ok(raced);
 const bv=await view(b,group);assert.equal(bv.status,'revoked');assert.deepEqual(bv.pending,[]);assert.equal(b.local.prepare('SELECT secret FROM gm_local WHERE group_id=?').get(group).secret,null);
 const afterKick=await fetchGroup(a,bi,'sync',{cursor:0});assert.equal(afterKick.status,403);assert.equal((await afterKick.json()).code,'group_revoked');
 assert.equal((await fetchGroup(a,bi,'event',{clientId:id(41),kind:'message',body:{text:'queued while offline'}})).status,403);
 assert.equal(a.local.prepare('SELECT count(*) n FROM gm_outbox WHERE group_id=? AND member_id=?').get(group,bi.member).n,0);
 assert.equal(a.local.prepare("SELECT count(*) n FROM gm_events WHERE group_id=? AND body LIKE '%queued while offline%'").get(group).n,0);
 const calls=network.requests.length;await sync(b,group);assert.equal(network.requests.length,calls);
 await ok(await textEvent(a,group,43,'new after clear'));await sync(c,group);const cv=await view(c,group);
 assert.equal(cv.clearSeq,before);assert.ok(cv.events.every(e=>e.seq>before));assert.ok(cv.events.some(e=>e.body.text==='new after clear'));assert.ok((await view(a,group)).events.some(e=>e.body.text==='keep for C'));
});

test('out-of-order/gapped sync never advances beyond contiguous seq; lost response and resend are idempotent',async t=>{
 const {a,b,ab,network}=await fixture(t),group=await create(a),bi=await invite(a,group,ab);
 let lostJoin=true,lostSend=true;
 network.hooks=async(u,init,next)=>{const r=await next();if(u.pathname.endsWith('/groups/join')&&lostJoin){lostJoin=false;throw Error('lost join response');}if(u.pathname.endsWith('/groups/event')&&lostSend){lostSend=false;throw Error('lost send response');}return r;};
 assert.equal((await accept(b,bi)).status,'queued');assert.equal((await accept(b,bi)).status,'active');assert.equal(a.local.prepare("SELECT count(*) n FROM gm_events WHERE group_id=? AND kind='join'").get(group).n,1);
 assert.equal((await ok(await textEvent(b,group,51,'idempotent after response loss'))).status,'queued');
 assert.equal((await ok(await textEvent(b,group,51,'idempotent after response loss'))).status,'sent');
 assert.equal(a.local.prepare('SELECT count(*) n FROM gm_events WHERE group_id=? AND client_id=?').get(group,id(51)).n,1);
 await ok(await textEvent(a,group,52,'second'));await ok(await textEvent(a,group,53,'third'));
 let gap=true;
 network.hooks=async(u,init,next)=>{const r=await next();if(u.pathname.endsWith('/groups/sync')&&r.ok){const d=await r.json();if(gap){gap=false;d.events=d.events.slice(1).reverse();}else d.events=d.events.reverse();return Response.json(d);}return r;};
 const initial=(await view(b,group)).cursor;await sync(b,group);assert.equal((await view(b,group)).cursor,initial);
 await syncAll(b,group);const v=await view(b,group);assert.equal(v.events.length,4);assert.deepEqual(v.events.map(e=>e.seq),[2,3,4,5]);assert.equal(v.cursor,5);
});

test('administrator transfer changes role not host; unauthorized actions blocked; leave and owner archive preserve history',async t=>{
 const {a,b,c,ab,ac}=await fixture(t),group=await create(a),bi=await invite(a,group,ab),ci=await invite(a,group,ac);await accept(b,bi);await accept(c,ci);
 assert.equal((await event(b,group,id(60),'kick',{},ci.member)).status,409);
 assert.equal((await event(c,group,id(61),'archive')).status,400);
 await ok(await event(a,group,id(62),'transfer',{},bi.member));await sync(b,group);
 assert.equal((await view(b,group)).role,'admin');assert.equal(a.local.prepare('SELECT origin FROM gm_groups WHERE id=?').get(group).origin,a.origin);
 assert.equal((await event(a,group,id(63),'update',{title:'denied',avatar:null})).status,409);
 await ok(await event(b,group,id(64),'update',{title:'new title',avatar:null}));await sync(c,group);assert.equal((await view(c,group)).group.title,'new title');
 assert.equal((await event(b,group,id(65),'leave')).status,409);
 await ok(await event(c,group,id(66),'leave'));assert.equal((await view(c,group)).status,'left');
 assert.equal((await fetchGroup(a,ci,'sync',{cursor:0})).status,403);
 await ok(await event(a,group,id(67),'archive'));await sync(b,group);assert.equal((await view(b,group)).group.archived,true);
 assert.equal((await textEvent(b,group,68,'archive cannot send')).status,409);
});

test('limits use UTF-8 and avatar signature; old/disabled host stops automatic retry; offline host fair cron resumes',async t=>{
 const {a,b,c,old,ab,ac,ao,offline,network}=await fixture(t);
 assert.equal((await api(a,'create',{title:'я'.repeat(61),avatar:null,consent:true})).status,400);
 assert.equal((await api(a,'create',{title:'small',consent:true,avatar:'data:image/png;base64,'+Buffer.from('not png').toString('base64')})).status,400);
 const tiny=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+Xo+QAAAAASUVORK5CYII=','base64'),huge=Buffer.from(tiny);huge.writeUInt32BE(100000,16);
 assert.equal((await api(a,'create',{title:'oversized decode',consent:true,avatar:'data:image/png;base64,'+huge.toString('base64')})).status,400);
 const groupWithAvatar=await ok(await api(a,'create',{title:'Tiny valid avatar',consent:true,avatar:'data:image/png;base64,'+tiny.toString('base64')}));assert.ok(groupWithAvatar.group.avatar);
 const group=await create(a);assert.equal((await textEvent(a,group,71,'я'.repeat(1001))).status,400);
 const bi=await invite(a,group,ab),ci=await invite(a,group,ac);await accept(b,bi);await accept(c,ci);
 assert.equal((await api(a,'invite',{group,contact:ab})).status,409);
 // Old-node group endpoints are not necessarily JSON/404; both 404 and permanent rejection are terminal.
 const oldInvite={v:3,contact:ao,host:old.origin,recipient:a.origin,group:id(80),member:id(81),nonce:'3'.repeat(64),expires:Date.now()+60000,title:'old'};
 const oldResult=await ok(await api(a,'accept',{invite:oldInvite,consent:true}));assert.ok(['unsupported','rejected'].includes(oldResult.status));
 const oldRequests=network.requests.filter(x=>x.host===old.origin&&x.path.includes('/groups/')).length;
 assert.equal((await sync(a,oldInvite.group)).status,'waiting');assert.equal(network.requests.filter(x=>x.host===old.origin&&x.path.includes('/groups/')).length,oldRequests);
 // Two distinct hosted groups replicated on B: only one group network action per cron tick and due rotation.
 const g2=await create(c,'Second group');
 // establish B<->C personal contact for this invite.
 const p=await ok(await call(c,'/api/invite',{})),bc=(await ok(await call(b,'/api/connect',{link:p.link}))).id;
 const second=await invite(c,g2,bc);await accept(b,second);
 offline.add(a.origin);assert.equal((await ok(await textEvent(b,group,72,'queued offline'))).status,'queued');offline.delete(a.origin);
 b.local.prepare('UPDATE gm_local SET next_retry=0,last_attempt=CASE WHEN group_id=? THEN 1 ELSE 2 END WHERE group_id IN(?,?)').run(group,group,g2);
 const tick=async n=>{const jobs=[];await n.implementation.scheduled({},n.env,{waitUntil:p=>jobs.push(p)});await Promise.all(jobs);};
 let start=network.requests.length;await tick(b);const first=network.requests.slice(start).filter(x=>x.path.includes('/groups/'));assert.equal(first.length,1);assert.equal(first[0].host,a.origin);
 start=network.requests.length;await tick(b);const secondTick=network.requests.slice(start).filter(x=>x.path.includes('/groups/'));assert.equal(secondTick.length,1);assert.equal(secondTick[0].host,c.origin);
 b.local.prepare('UPDATE gm_local SET next_retry=0,last_attempt=1 WHERE group_id=?').run(group);await tick(b);
 assert.equal(a.local.prepare('SELECT count(*) n FROM gm_events WHERE group_id=? AND client_id=?').get(group,id(72)).n,1);
});

test('membership cap includes reservations, invite TTL expires, group creation is quota-bound, rate budget returns 429',async t=>{
 const {a,b,ab}=await fixture(t),group=await create(a),bi=await invite(a,group,ab);
 a.local.prepare('UPDATE gm_members SET expires=1 WHERE group_id=? AND member_id=?').run(group,bi.member);
 assert.equal((await fetchGroup(a,bi,'join',{name:'B'})).status,409);
 const fresh=await invite(a,group,ab);await accept(b,fresh);
 const insert=a.local.prepare('INSERT INTO contacts(id,secret,peer,name,created) VALUES(?,?,?,?,?)');
 for(let i=100;i<124;i++)insert.run(id(i),'c'.repeat(64),'https://p'+i+'.group.workers.dev','Member '+i,1);
 for(let i=100;i<123;i++)await invite(a,group,id(i)); // 2 active + 23 outstanding
 assert.equal((await api(a,'invite',{group,contact:id(123)})).status,409);
 assert.equal(a.local.prepare("SELECT count(*) n FROM gm_members WHERE group_id=? AND status IN('active','invited')").get(group).n,25);
 for(let i=0;i<7;i++)await create(a,'Extra '+i);
 assert.equal((await api(a,'create',{title:'Over quota',avatar:null,consent:true})).status,409);
 a.local.prepare('UPDATE gm_members SET rpc_window=?,rpc_count=60 WHERE group_id=? AND member_id=?').run(Date.now(),group,fresh.member);
 assert.equal((await fetchGroup(a,fresh,'sync',{cursor:0})).status,429);
 a.local.prepare('UPDATE gm_members SET rpc_window=1 WHERE group_id=? AND member_id=?').run(group,fresh.member);
 assert.equal((await fetchGroup(a,fresh,'sync',{cursor:0})).status,200);
});
test('kick racing a message INSERT cannot authorize the now-revoked sender; past accepted data remains',async t=>{
 const {a,b,ab}=await fixture(t),group=await create(a),bi=await invite(a,group,ab);await accept(b,bi);
 await ok(await textEvent(b,group,200,'already accepted'));
 const owner=a.local.prepare('SELECT owner_member FROM gm_groups WHERE id=?').get(group).owner_member;
 let raced=false;a.hooks.beforeRun=q=>{
  if(raced||!q.includes('INSERT OR IGNORE INTO gm_events'))return;
  raced=true;a.hooks.beforeRun=null;
  const g=a.local.prepare('SELECT seq FROM gm_groups WHERE id=?').get(group);
  assert.equal(a.local.prepare("INSERT INTO gm_events(group_id,seq,actor,client_id,kind,body,target,created) VALUES(?,?,?,?,'kick','{}',?,?)").run(group,g.seq+1,owner,id(201),bi.member,Date.now()).changes,1);
 };
 const result=await ok(await textEvent(b,group,202,'must not be accepted'));assert.ok(raced);assert.equal(result.status,'revoked');
 assert.equal(a.local.prepare("SELECT count(*) n FROM gm_events WHERE group_id=? AND client_id=?").get(group,id(202)).n,0);
 assert.equal(a.local.prepare("SELECT count(*) n FROM gm_events WHERE group_id=? AND client_id=?").get(group,id(200)).n,1);
 assert.equal((await view(b,group)).status,'revoked');
});

test('refusing after lost join response cancels local pending join and withdraws host membership, even after an offline retry',async t=>{
 const {a,b,ab,network,offline}=await fixture(t),group=await create(a),bi=await invite(a,group,ab);
 let lost=true;network.hooks=async(u,init,next)=>{const r=await next();if(lost&&u.pathname.endsWith('/groups/join')){lost=false;throw Error('lost join ack');}return r;};
 assert.equal((await accept(b,bi)).status,'queued');assert.equal(a.local.prepare('SELECT status FROM gm_members WHERE group_id=? AND member_id=?').get(group,bi.member).status,'active');
 offline.add(a.origin);assert.equal((await ok(await api(b,'refuse',{invite:bi,consent:false}))).status,'queued');
 assert.equal((await view(b,group)).status,'leaving');assert.equal((await textEvent(b,group,301,'cannot send')).status,403);
 offline.delete(a.origin);b.local.prepare('UPDATE gm_local SET next_retry=0 WHERE group_id=?').run(group);
 const jobs=[];await b.implementation.scheduled({},b.env,{waitUntil:p=>jobs.push(p)});await Promise.all(jobs);
 assert.equal((await view(b,group)).status,'refused');assert.equal(a.local.prepare('SELECT status FROM gm_members WHERE group_id=? AND member_id=?').get(group,bi.member).status,'left');
 assert.equal((await fetchGroup(a,bi,'sync',{cursor:0})).status,403);
});

test('v3 invite is join-only; active member token is independently random: stolen link, altered recipient/pair and external host cannot join or forge events',async t=>{
 const {a,b,c,ab,ac,network}=await fixture(t),group=await create(a),bi=await invite(a,group,ab),ci=await invite(a,group,ac);
 const joinKey=await deriveJoin(a,bi),shared=a.local.prepare('SELECT secret FROM contacts WHERE id=?').get(ab).secret;
 assert.notEqual(joinKey,bi.nonce);assert.notEqual(joinKey,shared);assert.equal(bi.v,3);assert.equal(bi.contact,ab);
 assert.ok(!JSON.stringify(bi).includes(joinKey)&&!JSON.stringify(bi).includes(shared));
 assert.equal((await fetchGroup(a,bi,'join',{name:'Forged'},bi.nonce)).status,403);
 assert.equal((await fetchGroup(a,bi,'event',{clientId:id(300),kind:'message',body:{text:'fake'}},bi.nonce)).status,403);
 assert.equal((await call(a,'/api/groups/list',{},joinKey)).status,401);
 const before=network.requests.length;
 for(const invalid of [{...ci,v:1},{...ci,secret:'unexpected bearer'},{...ci,recipient:b.origin},{...ci,contact:ab},{...ci,host:'https://external.invalid'},{...ci,host:a.origin+'/path'},{...ci,host:'https://x:a@a.group.workers.dev'},{...ci,host:a.origin+'?x=1'}])assert.ok([400,403].includes((await api(c,'accept',{invite:invalid,consent:true})).status));
 assert.equal(network.requests.length,before);assert.equal(c.local.prepare('SELECT count(*) n FROM gm_local').get().n,0);
 assert.equal((await accept(b,bi)).status,'active');
 const active=activeFor(bi);assert.ok(active);assert.notEqual(active,joinKey);assert.notEqual(active,shared);assert.equal(b.local.prepare('SELECT invite_secret FROM gm_local WHERE group_id=?').get(group).invite_secret,null);assert.equal(a.local.prepare('SELECT token_hash FROM gm_members WHERE member_id=?').get(bi.member).token_hash,await keyHash(active));
 const groupRpcs=network.requests.filter(x=>x.path.startsWith('/federation/groups/'));assert.ok(groupRpcs.some(x=>x.authorization==='Bearer '+active||x.authorization==='Bearer '+joinKey));
 for(const req of groupRpcs){assert.ok(!req.url.includes(active)&&!req.url.includes(joinKey)&&!req.url.includes(shared)&&!req.url.includes(bi.nonce));const body=JSON.stringify(req.body);assert.ok(!body.includes(active)&&!body.includes(joinKey)&&!body.includes(shared)&&!body.includes(bi.nonce));assert.equal(new URL(req.url).search,'');}
 for(const op of ['list','state']){const body=JSON.stringify(await ok(await api(b,op,op==='state'?{group}:{})));assert.ok(!body.includes(active)&&!body.includes(joinKey)&&!body.includes(shared)&&!body.includes(bi.nonce)&&!body.includes('activeHash'));}

 assert.equal((await fetchGroup(a,bi,'sync',{cursor:0},bi.nonce)).status,403);
 assert.equal((await fetchGroup(a,bi,'sync',{cursor:0},joinKey)).status,403);
 assert.equal((await fetchGroup(a,bi,'event',{clientId:id(301),kind:'message',body:{text:'join key is not active'}},joinKey)).status,403);
 // Altered title / invitation nonce changes the derived proof; the host refuses without joining.
 assert.equal((await accept(c,{...ci,title:'Renamed by an attacker'})).status,'rejected');
 assert.equal(a.local.prepare('SELECT status FROM gm_members WHERE member_id=?').get(ci.member).status,'invited');
 assert.equal((await call(a,'/api/groups/create',{title:'No consent'})).status,400);
});

test('group sequence and personal sync revision coexist; member snapshot stays contiguous through concurrent catch-up',async t=>{
 const {a,b,ab,offline,network}=await fixture(t);
 const syncRev=(n,since='')=>n.implementation.fetch(new Request(n.origin+'/api/sync?since='+encodeURIComponent(since),{headers:{authorization:'Bearer '+n.key}}),n.env).then(ok);
 const ar=await syncRev(a),br=await syncRev(b);
 const group=await create(a),bi=await invite(a,group,ab);await accept(b,bi);await syncAll(b,group);
 await ok(await textEvent(a,group,310,'first'));await ok(await textEvent(a,group,311,'second'));
 let raced=false;b.hooks.beforeBatch=async specs=>{if(!raced&&specs[0].sql.startsWith('SELECT * FROM gm_local WHERE')){raced=true;b.hooks.beforeBatch=null;await syncAll(b,group);}};
 let snap=await view(b,group);assert.ok(raced);assert.ok(snap.events.every(e=>e.seq<=snap.cursor));assert.equal(snap.events.at(-1).seq,snap.cursor);assert.ok(snap.events.some(e=>e.body.text==='second'));
 assert.equal((await syncRev(a,ar.token)).unchanged,true);assert.equal((await syncRev(b,br.token)).unchanged,true);
 await ok(await call(a,'/api/send',{contact:ab,id:id(312),text:'ordinary personal'}));
 assert.equal((await syncRev(a,ar.token)).unchanged,false);assert.equal((await syncRev(b,br.token)).unchanged,false);
 assert.deepEqual(b.local.prepare('SELECT body FROM messages').all().map(x=>x.body),['ordinary personal']);assert.ok(!(await view(b,group)).events.some(e=>e.body.text==='ordinary personal'));
 // Visible poll may advance earlier than the idle cron but never bypasses failed backoff.
 await ok(await textEvent(a,group,313,'third'));b.local.prepare("UPDATE gm_local SET last_attempt=?,next_retry=?,attempts=0,last_error='' WHERE group_id=?").run(Date.now()-15000,Date.now()+60000,group);
 const live=await ok(await api(b,'poll',{group}));assert.equal(live.status,'synced');assert.ok((await view(b,group)).events.some(e=>e.body.text==='third'));
 offline.add(a.origin);b.local.prepare("UPDATE gm_local SET last_attempt=?,next_retry=0 WHERE group_id=?").run(Date.now()-15000,group);assert.equal((await ok(await api(b,'poll',{group}))).status,'queued');offline.delete(a.origin);
 const count=network.requests.length;assert.equal((await ok(await api(b,'poll',{group}))).status,'waiting');assert.equal(network.requests.length,count);
 assert.equal((await ok(await api(b,'sync',{group}))).status,'synced');
});

test('single-use handoff binds recipient pair, operation, active hash; exact lost-ACK replay remains idempotent',async t=>{
 const {a,b,ab,network}=await fixture(t),group=await create(a),bi=await invite(a,group,ab),joinKey=await deriveJoin(a,bi);
 const wrongHash=await keyHash('9'.repeat(64)),bad=await call(a,'/federation/groups/join',{group,member:bi.member,from:b.origin,contact:ab,name:'B',activeHash:wrongHash,proof:'0'.repeat(64)},joinKey);
 assert.equal(bad.status,403);assert.equal(a.local.prepare('SELECT status FROM gm_members WHERE member_id=?').get(bi.member).status,'invited');
 // An attacker can derive the invitation key later, but cannot choose a different active key after the first join.
 let lost=false;network.hooks=async(u,init,next)=>{const r=await next();if(!lost&&u.pathname==='/federation/groups/join'){lost=true;throw Error('lost acknowledgement');}return r;};
 const queued=await accept(b,bi);assert.equal(queued.status,'queued');assert.ok(lost);
 const staged=b.local.prepare('SELECT secret,invite_secret,status FROM gm_local WHERE group_id=?').get(group);assert.equal(staged.status,'joining');assert.equal(staged.invite_secret,joinKey);assert.notEqual(staged.secret,joinKey);
 const installed=a.local.prepare('SELECT token_hash,joined_seq FROM gm_members WHERE member_id=?').get(bi.member);assert.equal(installed.token_hash,await keyHash(staged.secret));
 network.hooks=null;
 assert.equal((await fetchGroup(a,bi,'join',{name:'B',activeHash:wrongHash})).status,409);
 assert.equal((await fetchGroup(a,bi,'join',{name:'changed name',activeHash:installed.token_hash})).status,409);
 assert.equal((await fetchGroup(a,bi,'sync',{cursor:0},joinKey)).status,403);
 assert.equal((await fetchGroup(a,bi,'sync',{cursor:0},installed.token_hash)).status,403);
 assert.equal((await accept(b,bi)).status,'active');assert.equal(activeFor(bi),staged.secret);
 assert.equal(a.local.prepare("SELECT count(*) n FROM gm_events WHERE group_id=? AND kind='join'").get(group).n,1);
 assert.equal((await ok(await fetchGroup(a,bi,'join',{name:'B'}))).joinedSeq,installed.joined_seq);
 assert.ok(!(JSON.stringify(await view(a,group))).includes(installed.token_hash));
 assert.ok(!(JSON.stringify(await view(b,group))).includes(installed.token_hash));
});

test('rejoin stages a new random key and preserves old history until host ACK; revoked bearer never regains access',async t=>{
 const {a,b,ab,offline,network}=await fixture(t),group=await create(a),first=await invite(a,group,ab);await accept(b,first);
 await ok(await textEvent(a,group,400,'old member visible'));await syncAll(b,group);
 const oldToken=activeFor(first),oldJoin=await deriveJoin(a,first);
 await ok(await event(a,group,id(401),'kick',{},first.member));assert.equal((await sync(b,group)).status,'revoked');
 assert.ok((await view(b,group)).events.some(e=>e.body.text==='old member visible'));
 await ok(await textEvent(a,group,402,'between memberships'));
 const second=await invite(a,group,ab);assert.notEqual(second.member,first.member);
 assert.equal((await api(b,'accept',{invite:second,consent:true})).status,409);
 assert.equal(b.local.prepare('SELECT count(*) n FROM gm_rejoin_pending').get().n,0);
 assert.ok((await view(b,group)).events.some(e=>e.body.text==='old member visible'));
 offline.add(a.origin);assert.equal((await accept(b,second,true)).status,'rejoin-waiting');offline.delete(a.origin);
 const pending=b.local.prepare('SELECT * FROM gm_rejoin_pending WHERE group_id=?').get(group);assert.ok(pending?.secret&&pending.new_member===second.member);assert.notEqual(pending.secret,oldToken);
 assert.ok((await view(b,group)).events.some(e=>e.body.text==='old member visible'));
 let lost=false;network.hooks=async(u,init,next)=>{const r=await next();if(!lost&&u.pathname==='/federation/groups/join'){lost=true;throw Error('lost rejoin acknowledgement');}return r;};
 assert.equal((await accept(b,second,true)).status,'rejoin-waiting');assert.ok(lost);
 assert.equal(b.local.prepare('SELECT secret FROM gm_rejoin_pending WHERE group_id=?').get(group).secret,pending.secret);assert.ok((await view(b,group)).events.some(e=>e.body.text==='old member visible'));
 network.hooks=null;assert.equal((await accept(b,second,true)).status,'active');assert.equal(activeFor(second),pending.secret);
 const fresh=b.local.prepare('SELECT member_id,invite_secret,cursor FROM gm_local WHERE group_id=?').get(group);assert.equal(fresh.member_id,second.member);assert.equal(fresh.invite_secret,null);
 assert.equal(b.local.prepare('SELECT count(*) n FROM gm_rejoin_pending').get().n,0);
 await syncAll(b,group);const snap=await view(b,group);assert.ok(!snap.events.some(e=>['old member visible','between memberships'].includes(e.body.text)));assert.ok((await view(a,group)).events.some(e=>e.body.text==='old member visible'));
 assert.equal((await a.local.prepare("SELECT count(*) n FROM gm_events WHERE group_id=? AND actor=? AND kind='join'").get(group,second.member)).n,1);
 assert.equal((await fetchGroup(a,first,'sync',{cursor:0},oldToken)).status,403);
 assert.equal((await fetchGroup(a,second,'sync',{cursor:0},oldToken)).status,403);
 assert.equal((await fetchGroup(a,first,'event',{clientId:id(403),kind:'message',body:{text:'stale'}},oldJoin)).status,403);
 await ok(await textEvent(a,group,404,'new member only'));await syncAll(b,group);assert.ok((await view(b,group)).events.some(e=>e.body.text==='new member only'));
});

test('staged rejoin refusal after host joined but ACK lost leaves with new active token, preserving old history',async t=>{
 const {a,b,ab,network}=await fixture(t),group=await create(a),first=await invite(a,group,ab);await accept(b,first);
 await ok(await textEvent(a,group,410,'keep old'));await syncAll(b,group);await ok(await event(a,group,id(411),'kick',{},first.member));await sync(b,group);
 const second=await invite(a,group,ab);let lost=false;network.hooks=async(u,init,next)=>{const r=await next();if(!lost&&u.pathname==='/federation/groups/join'){lost=true;throw Error('lost');}return r;};
 assert.equal((await accept(b,second,true)).status,'rejoin-waiting');assert.ok(lost);network.hooks=null;
 assert.equal(a.local.prepare('SELECT status FROM gm_members WHERE member_id=?').get(second.member).status,'active');
 const stage=b.local.prepare('SELECT secret FROM gm_rejoin_pending WHERE group_id=?').get(group);assert.ok(stage);
 assert.equal((await ok(await api(b,'refuse',{invite:second,consent:false}))).status,'refused');
 assert.equal(a.local.prepare('SELECT status FROM gm_members WHERE member_id=?').get(second.member).status,'left');
 assert.equal((await fetchGroup(a,second,'sync',{cursor:0},stage.secret)).status,403);
 assert.equal(b.local.prepare('SELECT count(*) n FROM gm_rejoin_pending').get().n,0);
 assert.ok((await view(b,group)).events.some(e=>e.body.text==='keep old'));assert.equal((await view(b,group)).status,'revoked');
});

test('handoff proof is operation-bound and the current personal pair is rechecked atomically in the join write',async t=>{
 const {a,b,ab}=await fixture(t),group=await create(a),invite=await api(a,'invite',{group,contact:ab}).then(ok).then(x=>x.invite),joinKey=await deriveJoin(a,invite);
 const activeHash=await keyHash('7'.repeat(64)),refuseProof=await proof(a,invite,'refuse');
 const wrongOp=await call(a,'/federation/groups/join',{group,member:invite.member,from:b.origin,contact:ab,name:'B',activeHash,proof:refuseProof},joinKey);
 assert.equal(wrongOp.status,403);
 let raced=false;a.hooks.beforeRun=(q,args)=>{if(!raced&&q.includes("'join'")&&q.includes('m.invite_hash')){raced=true;a.hooks.beforeRun=null;a.local.prepare('UPDATE contacts SET secret=? WHERE id=?').run('8'.repeat(64),ab);}};
 assert.equal((await accept(b,invite)).status,'rejected');assert.ok(raced);
 const row=a.local.prepare('SELECT status,token_hash FROM gm_members WHERE member_id=?').get(invite.member);assert.equal(row.status,'invited');assert.equal(row.token_hash,null);
 assert.equal(a.local.prepare("SELECT count(*) n FROM gm_events WHERE group_id=? AND kind='join'").get(group).n,0);
});

const tamperNonce=i=>({...i,nonce:(i.nonce[0]==='0'?'1':'0')+i.nonce.slice(1)});
test('P1 recovery: definitively rejected first join can explicitly replace damaged nonce; active membership cannot be replaced',async t=>{
 const {a,b,ab}=await fixture(t),group=await create(a),inv=await invite(a,group,ab),wrong=tamperNonce(inv);
 const rejected=await accept(b,wrong);assert.equal(rejected.status,'rejected');assert.equal(rejected.code,'group_unjoined_denied');
 const old=b.local.prepare('SELECT status,secret,joined_seq,join_attempts,last_error FROM gm_local WHERE group_id=?').get(group);assert.equal(old.status,'rejected');assert.equal(old.secret,null);assert.equal(old.joined_seq,0);assert.equal(old.join_attempts,1);assert.equal(old.last_error,'group_unjoined_denied');
 assert.equal(a.local.prepare('SELECT status FROM gm_members WHERE member_id=?').get(inv.member).status,'invited');
 assert.equal((await api(b,'accept',{invite:inv,consent:true})).status,409);
 assert.equal((await accept(b,inv,true)).status,'active');const active=activeFor(inv);
 assert.ok(active);assert.equal(b.local.prepare('SELECT secret FROM gm_local WHERE group_id=?').get(group).secret,active);
 await syncAll(b,group);await ok(await textEvent(a,group,500,'active history intact'));await syncAll(b,group);
 assert.equal((await api(b,'accept',{invite:wrong,consent:true,rejoinConfirm:true})).status,409);
 assert.equal(b.local.prepare('SELECT secret FROM gm_local WHERE group_id=?').get(group).secret,active);
 assert.ok((await view(b,group)).events.some(e=>e.body.text==='active history intact'));
 assert.equal((await ok(await fetchGroup(a,inv,'sync',{cursor:0},active))).member,inv.member);
});

test('P1 recovery: damaged rejoin nonce definitively rejected and stage released without old history; correct link works',async t=>{
 const {a,b,ab}=await fixture(t),group=await create(a),first=await invite(a,group,ab);await accept(b,first);const oldToken=activeFor(first);
 await ok(await textEvent(a,group,501,'retained old history'));await syncAll(b,group);await ok(await event(a,group,id(502),'kick',{},first.member));await sync(b,group);
 const next=await invite(a,group,ab);const wrong=tamperNonce(next);
 const rejected=await api(b,'accept',{invite:wrong,consent:true,rejoinConfirm:true});assert.equal(rejected.status,409);assert.equal((await rejected.json()).code,'group_rejoin_rejected');
 assert.equal(b.local.prepare('SELECT count(*) n FROM gm_rejoin_pending WHERE group_id=?').get(group).n,0);
 assert.equal((await view(b,group)).status,'revoked');assert.ok((await view(b,group)).events.some(e=>e.body.text==='retained old history'));
 assert.equal(a.local.prepare('SELECT status FROM gm_members WHERE member_id=?').get(next.member).status,'invited');
 assert.equal((await accept(b,next,true)).status,'active');assert.notEqual(activeFor(next),oldToken);assert.equal((await fetchGroup(a,first,'sync',{cursor:0},oldToken)).status,403);
 await syncAll(b,group);assert.ok(!(await view(b,group)).events.some(e=>e.body.text==='retained old history'));assert.ok((await view(a,group)).events.some(e=>e.body.text==='retained old history'));
});

test('an ambiguous first join is not discarded on a later denial; active-token probe recovers exact accepted key',async t=>{
 const {a,b,ab,network}=await fixture(t),group=await create(a),i=await invite(a,group,ab);
 let lost=false;network.hooks=async(u,init,next)=>{const r=await next();if(!lost&&u.pathname.endsWith('/groups/join')){lost=true;throw Error('lost ack');}return r;};
 assert.equal((await accept(b,i)).status,'queued');const secret=b.local.prepare('SELECT secret FROM gm_local WHERE group_id=?').get(group).secret;assert.ok(secret);assert.equal(a.local.prepare('SELECT token_hash FROM gm_members WHERE member_id=?').get(i.member).token_hash,await keyHash(secret));
 assert.equal((await api(b,'accept',{invite:tamperNonce(i),consent:true,rejoinConfirm:true})).status,409);assert.equal(b.local.prepare('SELECT secret FROM gm_local WHERE group_id=?').get(group).secret,secret);
 network.hooks=async(u,init,next)=>u.pathname.endsWith('/groups/join')?new Response(JSON.stringify({code:'group_denied'}),{status:403,headers:{'content-type':'application/json'}}):next();
 assert.equal((await accept(b,i)).status,'active');assert.equal(activeFor(i),secret);
 network.hooks=null;await ok(await textEvent(a,group,503,'recovered original bearer'));await syncAll(b,group);assert.ok((await view(b,group)).events.some(e=>e.body.text==='recovered original bearer'));
});

test('uncertain staged rejoin must retain candidate even after definitive denial; recover accepted active token after lost ACK',async t=>{
 const {a,b,ab,network,offline}=await fixture(t),group=await create(a),first=await invite(a,group,ab);await accept(b,first);
 await ok(await textEvent(a,group,510,'old retained'));await syncAll(b,group);await ok(await event(a,group,id(511),'kick',{},first.member));await sync(b,group);
 const next=await invite(a,group,ab);offline.add(a.origin);assert.equal((await accept(b,next,true)).status,'rejoin-waiting');offline.delete(a.origin);
 const staged=b.local.prepare('SELECT secret,join_attempts FROM gm_rejoin_pending WHERE group_id=?').get(group);assert.equal(staged.join_attempts,1);
 network.hooks=async(u,init,run)=>u.pathname.endsWith('/groups/join')?new Response(JSON.stringify({code:'group_denied'}),{status:403,headers:{'content-type':'application/json'}}):run();
 assert.equal((await accept(b,next,true)).status,'rejoin-waiting');assert.equal(b.local.prepare('SELECT secret FROM gm_rejoin_pending WHERE group_id=?').get(group).secret,staged.secret);assert.ok((await view(b,group)).events.some(e=>e.body.text==='old retained'));
 let lost=false;network.hooks=async(u,init,run)=>{const r=await run();if(!lost&&u.pathname.endsWith('/groups/join')){lost=true;throw Error('lost ack after valid retry');}return r;};
 assert.equal((await accept(b,next,true)).status,'rejoin-waiting');assert.ok(lost);
 network.hooks=async(u,init,run)=>u.pathname.endsWith('/groups/join')?new Response(JSON.stringify({code:'group_denied'}),{status:403,headers:{'content-type':'application/json'}}):run();
 assert.equal((await accept(b,next,true)).status,'active');assert.equal(activeFor(next),staged.secret);assert.equal(b.local.prepare('SELECT count(*) n FROM gm_rejoin_pending').get().n,0);
 network.hooks=null;assert.equal(a.local.prepare('SELECT token_hash FROM gm_members WHERE member_id=?').get(next.member).token_hash,await keyHash(staged.secret));assert.ok(!(await view(b,group)).events.some(e=>e.body.text==='old retained'));assert.ok((await view(a,group)).events.some(e=>e.body.text==='old retained'));
});

test('refusal after lost ACK does not erase a potentially accepted active token on invite denial; verifies and leaves with active bearer',async t=>{
 const {a,b,ab,network}=await fixture(t),g=await create(a),i=await invite(a,g,ab);let lost=false;
 network.hooks=async(u,init,next)=>{const r=await next();if(!lost&&u.pathname.endsWith('/groups/join')){lost=true;throw Error('lost ack');}return r;};
 assert.equal((await accept(b,i)).status,'queued');const active=b.local.prepare('SELECT secret FROM gm_local WHERE group_id=?').get(g).secret;
 network.hooks=async(u,init,next)=>u.pathname.endsWith('/groups/refuse')?new Response(JSON.stringify({code:'group_denied'}),{status:403,headers:{'content-type':'application/json'}}):next();
 assert.equal((await ok(await api(b,'refuse',{invite:i,consent:false}))).status,'refused');assert.equal(a.local.prepare('SELECT status FROM gm_members WHERE member_id=?').get(i.member).status,'left');
 assert.equal((await fetchGroup(a,i,'sync',{cursor:0},active)).status,403);
});

test('P2 receipt retries are atomic and bind original payload/contact; no nonce in state',async t=>{
 const {a,b,c,ab,ac}=await fixture(t),body={title:'Receipt fixture',consent:true,requestId:id(910)};
 const [one,two]=await Promise.all([api(a,'create',body),api(a,'create',body)]).then(rs=>Promise.all(rs.map(r=>ok(r))));
 assert.equal(one.group.id,two.group.id);assert.equal(one.member,two.member);
 assert.equal(a.local.prepare('SELECT count(*) n FROM gm_groups').get().n,1);
 assert.equal((await api(a,'create',{...body,title:'Changed'})).status,409);
 assert.equal((await api(a,'create',{...body,consent:false})).status,400);
 const group=one.group.id,opt={group,contact:ab,requestId:id(911)};
 const [first,second]=await Promise.all([api(a,'invite',opt),api(a,'invite',opt)]).then(rs=>Promise.all(rs.map(r=>ok(r))));
 assert.deepEqual(first,second);const i=first.invite;
 assert.equal((await api(a,'invite',{...opt,contact:ac})).status,409);
 assert.equal((await call(a,'/api/groups/recover-invite',{group,member:i.member},b.key)).status,401);
 assert.equal((await api(b,'recover-invite',{group,member:i.member})).status,409);
 const state=await view(a,group);assert.deepEqual(state.invitations,[{member:i.member,contact:ab,expires:i.expires,recoverable:true}]);assertNoCredentialOrOrigin(state,[i]);
 assert.deepEqual((await ok(await api(a,'recover-invite',{group,member:i.member}))).invite,i);
 // Pair replacement must not return the old invitation, even if the contact ID is unchanged.
 const old=a.local.prepare('SELECT secret FROM contacts WHERE id=?').get(ab).secret;
 a.local.prepare('UPDATE contacts SET secret=? WHERE id=?').run('f'.repeat(64),ab);
 assert.equal((await api(a,'invite',opt)).status,409);assert.equal((await api(a,'recover-invite',{group,member:i.member})).status,409);
 a.local.prepare('UPDATE contacts SET secret=? WHERE id=?').run(old,ab);
 assert.equal((await accept(b,i)).status,'active');assert.equal((await api(a,'invite',opt)).status,409);
 assert.equal((await api(a,'recover-invite',{group,member:i.member})).status,409);
 assert.equal(a.local.prepare('SELECT invite_nonce FROM gm_members WHERE member_id=?').get(i.member).invite_nonce,null);
 assert.equal((await api(a,'revoke-invite',{group,member:i.member,confirm:true})).status,409);
 assert.equal((await sync(b,group)).status,'synced');
});

test('P2 pending revoke and fresh issuance serialize with join, survive lost ACK and never reuse stale issuance ID',async t=>{
 const {a,b,ab}=await fixture(t),group=await create(a),params={group,contact:ab,requestId:id(920)};
 const one=(await ok(await api(a,'invite',params))).invite;
 assert.equal((await api(a,'revoke-invite',{group,member:one.member,confirm:false})).status,400);
 assert.equal((await api(b,'revoke-invite',{group,member:one.member,confirm:true})).status,409);
 const revoke={group,member:one.member,confirm:true};assert.equal((await ok(await api(a,'revoke-invite',revoke))).status,'revoked');
 assert.equal((await ok(await api(a,'revoke-invite',revoke))).status,'revoked');
 assert.equal((await api(a,'invite',params)).status,409);
 assert.equal((await fetchGroup(a,one,'join',{name:'B'})).status,409);
 assert.equal((await view(a,group)).invitations.length,0);
 const two=(await ok(await api(a,'invite',{...params,requestId:id(921)}))).invite;assert.notEqual(two.member,one.member);assert.notEqual(two.nonce,one.nonce);
 const [joinResult,revokeResult]=await Promise.all([fetchGroup(a,two,'join',{name:'B'}),api(a,'revoke-invite',{group,member:two.member,confirm:true})]);
 assert.ok(joinResult.status===200?revokeResult.status===409:joinResult.status===409&&revokeResult.status===200);
 assert.equal(a.local.prepare("SELECT count(*) n FROM gm_members WHERE group_id=? AND status='active'").get(group).n,joinResult.status===200?2:1);
});

test('P2 expired rejoin: terminal authenticated cancellation retains history and permits a fresh invitation; offline leaves keys intact',async t=>{
 const {a,b,ab,offline}=await fixture(t),group=await create(a),first=await invite(a,group,ab);
 await accept(b,first);await ok(await textEvent(a,group,930,'Old history'));await sync(b,group);
 await ok(await event(a,group,id(931),'kick',{},first.member));await sync(b,group);
 const next=await invite(a,group,ab);offline.add(a.origin);assert.equal((await accept(b,next,true)).status,'rejoin-waiting');
 const stage=b.local.prepare('SELECT * FROM gm_rejoin_pending WHERE group_id=?').get(group);
 assert.equal((await api(b,'recover-rejoin',{group,confirm:true})).status,409);
 b.local.prepare('UPDATE gm_rejoin_pending SET expires=0 WHERE group_id=?').run(group);
 a.local.prepare("UPDATE gm_members SET expires=0,status='expired' WHERE member_id=?").run(next.member);
 assert.equal((await view(b,group)).rejoinExpired,true);
 assert.equal((await api(b,'recover-rejoin',{group,confirm:false})).status,400);
 assert.equal((await ok(await api(b,'recover-rejoin',{group,confirm:true}))).status,'rejoin-waiting');
 assert.equal(b.local.prepare('SELECT secret FROM gm_rejoin_pending WHERE group_id=?').get(group).secret,stage.secret);
 offline.delete(a.origin);
 assert.equal((await ok(await api(b,'recover-rejoin',{group,confirm:true}))).status,'rejoin-closed');
 assert.ok((await view(b,group)).events.some(e=>e.body.text==='Old history'));
 assert.equal(b.local.prepare('SELECT count(*) n FROM gm_rejoin_pending').get().n,0);
 const fresh=await invite(a,group,ab);assert.equal((await accept(b,fresh,true)).status,'active');
});

test('P2 expired rejoin lost ACK recovers same active membership; fabricated refusal/invalid proof cannot clear uncertain stage',async t=>{
 const {a,b,ab,network,offline}=await fixture(t),group=await create(a),first=await invite(a,group,ab);
 await accept(b,first);await ok(await textEvent(a,group,940,'Old history'));await sync(b,group);await ok(await event(a,group,id(941),'kick',{},first.member));await sync(b,group);
 const next=await invite(a,group,ab);let dropped=false;
 network.hooks=async(u,init,forward)=>{const r=await forward();if(!dropped&&u.pathname.endsWith('/join')){dropped=true;throw Error('lost ACK');}return r;};
 assert.equal((await accept(b,next,true)).status,'rejoin-waiting');
 const stage=b.local.prepare('SELECT * FROM gm_rejoin_pending WHERE group_id=?').get(group);assert.ok(dropped);
 b.local.prepare('UPDATE gm_rejoin_pending SET expires=0 WHERE group_id=?').run(group);
 network.hooks=async(u,init,forward)=>u.pathname.endsWith('/sync')?new Response(JSON.stringify({code:'group_denied'}),{status:403}):forward();
 assert.equal((await ok(await api(b,'recover-rejoin',{group,confirm:true}))).status,'rejoin-waiting');
 assert.equal(b.local.prepare('SELECT secret FROM gm_rejoin_pending WHERE group_id=?').get(group).secret,stage.secret);
 assert.ok((await view(b,group)).events.some(e=>e.body.text==='Old history'));
 network.hooks=null;assert.equal((await ok(await api(b,'recover-rejoin',{group,confirm:true}))).status,'active');
 assert.equal(b.local.prepare('SELECT secret FROM gm_local WHERE group_id=?').get(group).secret,stage.secret);
 assert.equal(b.local.prepare('SELECT count(*) n FROM gm_rejoin_pending').get().n,0);
 assert.equal((await sync(b,group)).status,'synced');
});

test('gated group media: authenticated atomic upload, legacy readable descriptor, explicit fetch, joined/revoked and quota guards',async t=>{
 const {a,b,c,ab,ac}=await fixture(t),group=await create(a);
 const media=(n,op,body,auth)=>call(n,'/api/group-media/'+op,{group,...body},auth);
 const direct=(i,op,body,auth=activeFor(i))=>a.implementation.fetch(new Request(a.origin+'/federation/group-media/'+op,{method:'POST',headers:{authorization:'Bearer '+auth,'content-type':'application/json','x-svyaz-group':group,'x-svyaz-member':i.member,'x-svyaz-origin':i.recipient},body:JSON.stringify({group,member:i.member,from:i.recipient,...body})}),a.env);
 const box=(name,...pieces)=>{const data=Buffer.concat(pieces),h=Buffer.alloc(8);h.writeUInt32BE(data.length+8);h.write(name,4);return Buffer.concat([h,data]);};
 const ftyp=box('ftyp',Buffer.from('isom0000isom')),hdlr=box('hdlr',Buffer.concat([Buffer.alloc(8),Buffer.from('soun')])),track=box('moov',box('trak',box('mdia',hdlr))),blob=Buffer.concat([ftyp,track,box('mdat',Buffer.alloc(300000,7))]);
 const digest=Buffer.from(await crypto.subtle.digest('SHA-256',blob)).toString('hex'),request={id:id(800),mime:'audio/mp4',digest,data:blob.toString('base64'),consent:true};
 assert.equal((await media(a,'send',request)).status,404);a.env.SVYAZ_GROUP_MEDIA=b.env.SVYAZ_GROUP_MEDIA=c.env.SVYAZ_GROUP_MEDIA='1';
 assert.equal((await media(a,'send',request,'wrong')).status,401);
 for(const variant of [{mime:'video/mp4'},{digest:'a'.repeat(64)},{consent:false},{data:'<svg/>'}])assert.equal((await media(a,'send',{...request,...variant})).status,400);
 const uploads=await Promise.all([media(a,'send',request),media(a,'send',request)]),first=await ok(uploads[0]);assert.equal((await ok(uploads[1])).seq,first.seq);
 assert.equal(first.seq,2);assert.equal(a.local.prepare('SELECT count(*) n FROM gm_recording_parts').get().n,2);
 assert.equal((await ok(await media(a,'get',{seq:first.seq}))).data,request.data);
 const bi=await invite(a,group,ab);await accept(b,bi);await syncAll(b,group);
 assert.equal((await media(b,'get',{seq:first.seq})).status,404);assert.equal((await direct(bi,'get',{seq:first.seq})).status,404);assert.equal((await direct(bi,'get',{seq:first.seq},'f'.repeat(64))).status,403);
 const second=await ok(await media(b,'send',{...request,id:id(801)}));await syncAll(b,group);
 assert.equal((await ok(await media(b,'get',{seq:second.seq}))).data,request.data);
 const event2=(await view(b,group)).events.find(x=>x.seq===second.seq);assert.equal(event2.body.text,'[Голосовое сообщение]');assert.deepEqual(event2.body.recording,{v:1,mime:request.mime,size:blob.length,digest});
 assert.equal((await ok(await media(a,'get',{seq:second.seq}))).digest,digest);
 const ci=await invite(a,group,ac);await accept(c,ci);await syncAll(c,group);
 assert.equal((await media(c,'get',{seq:second.seq})).status,404);
 const third=await ok(await media(a,'send',{...request,id:id(802)}));await syncAll(c,group);assert.equal((await ok(await media(c,'get',{seq:third.seq}))).data,request.data);
 await ok(await event(a,group,id(803),'kick',{},ci.member));assert.equal((await media(c,'get',{seq:third.seq})).status,403);assert.equal((await direct(ci,'get',{seq:third.seq})).status,403);assert.equal((await media(c,'send',{...request,id:id(804)})).status,403);
 assert.equal(a.local.prepare('SELECT count(*) n FROM messages').get().n,0);assert.equal(a.local.prepare('SELECT count(*) n FROM gm_recordings').get().n,3);
 const forged=await ok(await event(a,group,id(805),'message',{text:'[Голосовое сообщение]',recording:event2.body.recording}));assert.equal((await view(a,group)).events.find(e=>e.seq===forged.seq).body.recording,undefined);assert.equal((await media(a,'get',{seq:forged.seq})).status,404);assert.equal((await media(a,'send',{...request,id:id(805)})).status,409);
 const owner=a.local.prepare('SELECT owner_member FROM gm_groups WHERE id=?').get(group).owner_member;for(let i=0;i<8;i++)a.local.prepare('INSERT INTO gm_recordings(group_id,actor,client_id,generation,mime,size,digest,created) VALUES(?,?,?,?,?,?,?,?)').run(group,owner,id(820+i),id(840+i),'video/mp4',2097152,digest,Date.now());
 const before=a.local.prepare('SELECT seq FROM gm_groups WHERE id=?').get(group).seq;assert.equal((await media(a,'send',{...request,id:id(806)})).status,409);assert.equal(a.local.prepare('SELECT seq FROM gm_groups WHERE id=?').get(group).seq,before);a.local.prepare('DELETE FROM gm_recordings WHERE seq IS NULL').run();
 await ok(await api(a,'clear',{group,confirm:true}));assert.equal((await media(a,'get',{seq:third.seq})).status,404);await syncAll(b,group);assert.equal((await ok(await media(b,'get',{seq:third.seq}))).digest,digest);
});

test('group delete-for-me is local scoped and idempotent; unread falls, remote copies and sequence remain',async t=>{
 const {a,b,c,ab,ac}=await fixture(t),group=await create(a),bi=await invite(a,group,ab),ci=await invite(a,group,ac);await accept(b,bi);await accept(c,ci);
 const sent=await ok(await textEvent(a,group,1337,'synthetic local deletion'));await syncAll(b,group);await syncAll(c,group);
 const bv=await view(b,group),cv=await view(c,group),host=await view(a,group);
 assert.equal(bv.hiddenSupported,true);assert.equal(bv.events.find(e=>e.seq===sent.seq).unread,true);
 const req={group,member:bv.member,seq:sent.seq,confirm:true};
 assert.equal((await api(b,'hide',{...req,confirm:false})).status,400);
 assert.equal((await api(b,'hide',{...req,member:cv.member})).status,409);
 assert.equal((await api(b,'hide',{...req,seq:1})).status,409);
 assert.equal((await call(b,'/api/groups/hide',req,'bad')).status,401);
 assert.equal((await fetchGroup(a,bi,'hide',{seq:sent.seq,confirm:true})).status,404);
 const removed=await ok(await api(b,'hide',req));assert.deepEqual(removed,{hidden:true,unread:0});
 assert.deepEqual(await ok(await api(b,'hide',req)),removed);
 const hidden=(await view(b,group)).events.find(e=>e.seq===sent.seq);assert.equal(hidden.hidden,true);assert.equal(hidden.kind,'hidden');assert.equal(hidden.unread,false);assert.equal(hidden.body.text,'');
 assert.equal((await view(c,group)).events.find(e=>e.seq===sent.seq).body.text,'synthetic local deletion');
 assert.equal((await view(a,group)).events.find(e=>e.seq===sent.seq).body.text,'synthetic local deletion');
 assert.equal((await ok(await api(b,'list',{}))).memberships.find(e=>e.id===group).unread,0);
 assert.equal(a.local.prepare('SELECT seq FROM gm_groups WHERE id=?').get(group).seq,host.cursor);
 assert.equal(b.local.prepare('SELECT body FROM gm_local_events WHERE group_id=? AND seq=?').get(group,sent.seq).body,JSON.stringify({text:'synthetic local deletion'}));
 await ok(await api(a,'hide',{group,member:host.member,seq:sent.seq,confirm:true}));
 assert.equal((await view(a,group)).events.find(e=>e.seq===sent.seq).hidden,true);assert.equal((await view(c,group)).events.find(e=>e.seq===sent.seq).body.text,'synthetic local deletion');
 // Migration absent: old client/server keeps reading and cannot hide.
 c.local.exec('DROP TRIGGER gm_hidden_rejoin_cleanup;DROP TRIGGER gm_hidden_local_delete;DROP TRIGGER gm_hidden_host_delete;DROP TRIGGER gm_hidden_local_clear;DROP TRIGGER gm_hidden_host_clear;DROP TABLE gm_hidden_events;');
 assert.equal((await view(c,group)).unreadSupported,true);assert.equal((await view(c,group)).hiddenSupported,undefined);assert.equal((await api(c,'hide',{group,member:cv.member,seq:sent.seq,confirm:true})).status,404);
});


test('a working private chat does not imply group acceptance; reservation blocks live duplicate peer but recovery never follows archived pair',async t=>{
 const {a,b,ab}=await fixture(t),group=await create(a),extra=id(39999);
 assert.equal((await ok(await call(a,'/api/send',{contact:ab,id:id(39001),text:'Ordinary chat still connected'}))).delivered,true);
 const original=(await ok(await api(a,'invite',{group,contact:ab,requestId:id(39002)}))).invite;
 assert.equal((await ok(await call(b,'/api/send',{contact:ab,id:id(39003),text:'Private reply'}))).delivered,true);
 const pick=async()=>ok(await api(a,'state',{group,after:0,invitePicker:true}));
 let state=await pick();assert.equal(state.members.length,1);assert.deepEqual(state.inviteContacts,[{contact:ab,status:'invited'}]);assert.equal(state.invitations[0].member,original.member);
 // Legacy duplicate rows may exist; pending is a reservation by peer, not by display name or current contact id.
 a.local.prepare('INSERT INTO contacts(id,secret,peer,name,created) VALUES(?,?,?,?,?)').run(extra,'d'.repeat(64),b.origin,'Duplicate',Date.now());
 state=await pick();assert.deepEqual(new Set(state.inviteContacts.map(x=>x.contact)),new Set([ab,extra]));assert.ok(state.inviteContacts.every(x=>x.status==='invited'));
 assert.equal((await api(a,'invite',{group,contact:extra,requestId:id(39004)})).status,409);
 assert.deepEqual((await ok(await api(a,'recover-invite',{group,member:original.member}))).invite,original);
 a.local.prepare('UPDATE contacts SET archived=1 WHERE id=?').run(ab);
 state=await pick();assert.deepEqual(state.inviteContacts,[{contact:extra,status:'invited'}]);assert.equal(state.invitations[0].contact,ab);
 assert.equal((await api(a,'recover-invite',{group,member:original.member})).status,409);
 assert.equal((await api(a,'invite',{group,contact:extra,requestId:id(39005)})).status,409);
 assert.equal((await api(a,'revoke-invite',{group,member:original.member,confirm:false})).status,400);
 assert.equal((await ok(await api(a,'revoke-invite',{group,member:original.member,confirm:true}))).status,'revoked');
 state=await pick();assert.equal(state.inviteContacts.length,0);assert.equal(state.invitations.length,0);
 const fresh=(await ok(await api(a,'invite',{group,contact:extra,requestId:id(39006)}))).invite;
 assert.equal(fresh.contact,extra);assert.notEqual(fresh.member,original.member);
 assert.equal((await api(a,'recover-invite',{group,member:original.member})).status,409);
 assert.equal(a.local.prepare("SELECT count(*) n FROM gm_members WHERE group_id=? AND origin=? AND status IN('invited','active')").get(group,b.origin).n,1);
});
