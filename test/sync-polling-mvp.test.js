import './ui-locale-fixture.js';
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync,readdirSync} from 'node:fs';
import worker from '../src/worker.js';
const dir=new URL('../migrations/',import.meta.url),files=readdirSync(dir).filter(x=>x.endsWith('.sql')).sort(),schema=files.map(x=>readFileSync(new URL(x,dir),'utf8')).join('\n'),oldSchema=files.filter(x=>x<'0022_').map(x=>readFileSync(new URL(x,dir),'utf8')).join('\n');
const cid='a'.repeat(32),mid='b'.repeat(32),key='owner'.repeat(8),secret='c'.repeat(64),origin='https://sync.synthetic.workers.dev';
function fixture(t,sql=schema){
 const db=new DatabaseSync(':memory:');db.exec(sql);t.after(()=>db.close());
 const env={OWNER_KEY:key,DB:{prepare(q){const s=db.prepare(q);return {bind(...args){return {first:async()=>s.get(...args),all:async()=>({results:s.all(...args)}),run:async()=>s.run(...args)};}}},batch:async ss=>{db.exec('BEGIN');try{const result=[];for(const s of ss)result.push(await s.run());db.exec('COMMIT');return result;}catch(e){db.exec('ROLLBACK');throw e;}}}};
 const call=(path,b,k=key,w=worker)=>w.fetch(new Request(origin+path,{method:b===undefined?'GET':'POST',headers:{authorization:'Bearer '+k,'content-type':'application/json'},body:b===undefined?undefined:JSON.stringify(b)}),env);
 const ok=async(path,b,k,w)=>{const r=await call(path,b,k,w);assert.equal(r.status,200,await r.clone().text());return r.json();};
 const sync=token=>ok('/api/sync'+(token?'?since='+encodeURIComponent(token):''));
 const exec=(q,...a)=>db.prepare(q).run(...a);
 const seed=()=>{exec('INSERT INTO settings(id,name,origin) VALUES(1,?,?)','Owner',origin);exec('INSERT INTO contacts(id,secret,peer,created) VALUES(?,?,?,?)',cid,secret,'https://peer.synthetic.workers.dev',1);exec('INSERT INTO messages(contact,id,direction,body,created) VALUES(?,?,?,?,?)',cid,mid,'in','test',2);};
 return {db,call,ok,sync,exec,seed};
}
test('sync: authentication, no-store, migration absence and legacy API fallback',async t=>{
 const f=fixture(t,oldSchema);f.seed();assert.equal((await f.call('/api/sync')).status,503);assert.equal((await f.call('/api/sync',undefined,secret)).status,401);assert.equal((await f.ok('/api/messages?contact='+cid)).messages.length,1);
 f.db.exec(readFileSync(new URL('0022_sync_revision.sql',dir),'utf8'));const d=await f.sync();assert.equal(d.version,1);assert.equal(d.revision,0);assert.equal((await f.sync(d.token)).unchanged,true);
 const r=await f.call('/api/sync');assert.equal(r.headers.get('cache-control'),'no-store');assert.equal(Object.keys(d).sort().join(','),'revision,token,unchanged,version');assert.equal((await f.ok('/api/state')).contacts.length,1);
 if(process.env.SYNC_LEGACY_WORKER){const legacy=(await import(process.env.SYNC_LEGACY_WORKER)).default;assert.notEqual((await f.call('/api/sync',undefined,key,legacy)).status,200);assert.equal((await f.ok('/api/messages?contact='+cid,undefined,key,legacy)).messages.length,1);}
});
test('sync: atomic monotonic changes, independent tabs, retry-only no-op, rollback',async t=>{
 const f=fixture(t);f.seed();let d=await f.sync();const check=async(q,...args)=>{f.exec(q,...args);const n=await f.sync(d.token);assert.equal(n.unchanged,false,q);assert.ok(n.revision>d.revision,q);assert.notEqual(n.token,d.token);assert.equal((await f.sync(n.token)).unchanged,true);d=n;};
 await check('UPDATE settings SET name=? WHERE id=1','Updated');
 await check('UPDATE contacts SET history_revision=history_revision+1 WHERE id=?',cid);
 await check('UPDATE contacts SET archived=1 WHERE id=?',cid);
 await check('UPDATE messages SET delivered=1,read_at=5,peer_read_at=6 WHERE id=?',mid);
 await check('INSERT INTO e2ee_keys(contact,secure) VALUES(?,1)',cid);
 await check('UPDATE e2ee_keys SET legacy_allowed=1 WHERE contact=?',cid);
 await check("INSERT INTO media_items(contact,id,direction,name,mime,size,digest,created,complete) VALUES(?,?,'in','x','image/png',1,?,3,0)",cid,'d'.repeat(32),'e'.repeat(64));
 await check('UPDATE media_items SET complete=1 WHERE contact=?',cid);
 await check("INSERT INTO call_events(contact,call_id,kind,mode,created) VALUES(?,?,'offer','audio',10)",cid,mid);
 await check("INSERT INTO call_usage(contact,call_id,month,bytes) VALUES(?,?,'2026-12',1)",cid,mid);
 await check('DELETE FROM call_events WHERE contact=?',cid);await check('DELETE FROM call_usage WHERE contact=?',cid);
 const now=d;f.exec('UPDATE messages SET retry_attempts=retry_attempts+1,retry_after=10 WHERE id=?',mid);f.exec('UPDATE contacts SET profile_checked=999 WHERE id=?',cid);assert.equal((await f.sync(now.token)).unchanged,true);
 f.db.exec('BEGIN');f.exec('DELETE FROM messages WHERE id=?',mid);assert.notEqual((await f.sync(now.token)).token,now.token);f.db.exec('ROLLBACK');assert.equal((await f.sync(now.token)).unchanged,true);assert.equal((await f.ok('/api/messages?contact='+cid)).messages.length,1);
 await check('DELETE FROM messages WHERE id=?',mid);assert.equal((await f.ok('/api/messages?contact='+cid)).messages.length,0);
 await check('DELETE FROM media_items WHERE contact=?',cid);await check('DELETE FROM e2ee_keys WHERE contact=?',cid);
 await check('DELETE FROM contacts WHERE id=?',cid);assert.equal((await f.ok('/api/state')).contacts.length,0);
});
test('sync: real Worker owner cleanup and authenticated federation update, two tabs see independent cursor',async t=>{
 const f=fixture(t);f.seed();const old=await f.sync();
 const peer='https://peer.synthetic.workers.dev',messageId='f'.repeat(32);
 const r=await f.call('/federation/message',{id:cid,from:peer,messageId,text:'new'},secret);assert.equal(r.status,200,await r.text());
 const first=await f.sync(old.token);assert.equal(first.unchanged,false);assert.equal((await f.sync(old.token)).unchanged,false);assert.equal((await f.sync(first.token)).unchanged,true);
 await f.ok('/api/chat-cleanup',{contact:cid,kind:'all',confirm:true});const last=await f.sync(first.token);assert.equal(last.unchanged,false);assert.equal((await f.ok('/api/messages?contact='+cid)).messages.length,0);
 const retry=await f.call('/federation/message',{id:cid,from:peer,messageId,text:'new'},secret);assert.equal(retry.status,200,await retry.text());assert.equal((await f.ok('/api/messages?contact='+cid)).messages.length,0);
});

const app=readFileSync(new URL('../public/app.js',import.meta.url),'utf8'),from=app.indexOf('// Lightweight invalidation polling.'),to=app.indexOf("\n$('back').onclick",from);
const generation='a'.repeat(32),rv=(n,nonce='b',gen=generation)=>({version:1,token:gen+'.'+n+'.'+nonce.repeat(32),revision:n});
function client(){
 let now=100000,rev=rv(1),calls=[],timerDelay=null,full=0,load=0,discard=0,hidden=false,stateHook=null,afterHook=null,unsupported=false,offline=false;
 const mockDoc={get hidden(){return hidden;}},fakeDate={now:()=>now},elements=new Map(),element=id=>elements.get(id)||elements.set(id,{dataset:{},classList:{remove(){}}}).get(id);
 const api=async path=>{calls.push(path);if(path.startsWith('sync')){if(offline)throw Error('network');if(unsupported){const e=Error('old');e.status=404;throw e;}const since=new URL('https://x/'+path).searchParams.get('since');if(afterHook){const h=afterHook;afterHook=null;await h();}return {...rev,unchanged:since===rev.token};}if(path==='state'){full++;if(stateHook){const h=stateHook;stateHook=null;await h();}return {contacts:[{id:'a',peer:'p',history_revision:0},{id:'b',peer:'q',history_revision:0}]};}throw Error(path);};
 const noop=()=>{},get=()=>({full,load,discard,calls:[...calls],timerDelay});
 const code=`
 let key='owner',me='me',active='a',mediaChosenContact=null,inlineRecord=null,contacts=[{id:'a',peer:'p',history_revision:0}],refreshing=false,messages=[],more=false,lastSignature='',currentCall=null;
 const chatCache=new Map(),chatFetches=new Map(),avatarCache=new Map(),recordDrafts=new Map(),mediaUploadDrafts=new Map();
 const removeRecordContact=noop,discardMediaUploadDraft=noop,clearChatCache=()=>discard(),clearInlineRecordedPlayers=noop,closeMediaViewIfOpen=noop,renderMessages=noop,cancelInlineRecording=noop,clearChatSearch=noop,endCall=noop,renderMediaUploadDraft=noop,renderRecordDraft=noop,refreshStorage=noop,markRead=noop,status=noop,updateUnread=noop,setMyProfile=noop,renderContacts=noop,setPeerProfile=noop,updateE2eeHeader=noop,updateChatCallActions=noop,select=noop,chatTag=c=>c.history_revision,loadMessages=async()=>{loaded();return true;};
 `+app.slice(app.indexOf('// Ordinary text drafts'),app.indexOf('// End ordinary draft helpers.'))+`\nconst setComposerText=noop;\n`+app.slice(from,to)+`
 return {refresh,resetSyncSession,validSync,syncRollback,pollDelay,invalidateSyncMutation,setActive:v=>active=v,setKey:v=>{key=v;syncTransition=false;},getToken:()=>syncToken,getContacts:()=>contacts,mutate:()=>invalidateSyncMutation('remove')};`;
 const c=new Function('api','$','document','Date','setTimeout','clearTimeout','noop','discard','loaded',code)(api,element,mockDoc,fakeDate,(fn,delay)=>{timerDelay=delay;return 1;},noop,noop,()=>discard++,()=>load++);
 return {...c,get,setRev:v=>rev=v,setNow:v=>now=v,advance:v=>now+=v,setHidden:v=>hidden=v,setUnsupported:v=>unsupported=v,setOffline:v=>offline=v,stateHook:v=>stateHook=v,afterHook:v=>afterHook=v};
}
test('client: unchanged probe skips full state and messages, view changes and periodic recovery reload',async()=>{
 const c=client();await c.refresh(false);assert.ok(c.getToken());assert.equal(c.get().full,1);await c.refresh(false);assert.equal(c.get().full,1);assert.equal(c.get().load,1);
 c.setActive('b');await c.refresh(false);assert.equal(c.get().full,2);c.advance(60001);await c.refresh(false);assert.equal(c.get().full,3);
 c.setHidden(true);await c.refresh(false);assert.equal(c.get().full,3);c.setHidden(false);await c.refresh(true);assert.equal(c.get().full,4);
 assert.equal(c.pollDelay(100000,0,3,0),10000);assert.equal(c.pollDelay(100000,99000,3,0),2500);assert.equal(c.pollDelay(100000,0,3,100),30000);
});
test('client: revision changed during full fetch is never accepted; rollback discards cache',async()=>{
 const c=client();c.stateHook(async()=>c.setRev(rv(2)));await c.refresh(false);assert.equal(c.getToken(),null);await c.refresh(false);assert.equal(c.getToken(),rv(2).token);
 c.setRev(rv(1));await c.refresh(false);assert.ok(c.get().discard>=1);assert.equal(c.getToken(),rv(1).token);
 c.setRev(rv(1,'d'));await c.refresh(false);assert.ok(c.get().discard>=2);
 c.setRev(rv(10,'e','f'.repeat(32)));await c.refresh(false);assert.ok(c.get().discard>=3);
});
test('client: old server and network fallback, stale response from previous session and local mutation not accepted',async()=>{
 const c=client();c.setUnsupported(true);await c.refresh(false);assert.equal(c.getToken(),null);assert.equal(c.get().full,1);await c.refresh(false);assert.equal(c.get().full,2);
 c.advance(61000);c.setUnsupported(false);await c.refresh(false);assert.ok(c.getToken());c.setOffline(true);await c.refresh(false);assert.equal(c.getToken(),null);c.setOffline(false);
 c.stateHook(async()=>{c.resetSyncSession();c.setKey('new');});await c.refresh(true);assert.equal(c.getToken(),null);
 c.stateHook(async()=>c.mutate());await c.refresh(true);assert.equal(c.getToken(),null);assert.equal(c.get().timerDelay,0);await c.refresh(false);assert.ok(c.getToken());
});
test('call polling remains separate while active and never acknowledges unknown fresh incoming offer',()=>{
 assert.match(app,/document\.hidden\?\(currentCall\?4000:10000\):delay/);assert.match(app,/document\.hidden&&!currentCall/);
 assert.match(app,/!contact&&!known\?\.archived&&e\.kind==='offer'.*deferred.add\(marker\);refreshContacts=true;continue;/);
 assert.match(app,/if\(refreshContacts\)void refresh\(true\)/);assert.match(app,/ackable=valid.filter\(e=>!deferred.has/);
 assert.match(app,/visibilitychange',\(\)=>\{if\(document\.hidden\)\{clearTimeout\(syncTimer\)/);
});
test('actual client call loop: hidden with active call polls and acknowledges; hidden idle does not; unknown fresh offer waits',async()=>{
 const start=app.indexOf('const validCallEvent='),end=app.indexOf('\nfunction resetCalls()',start),source=app.slice(start,end);
 let hidden=true,calls=[],events=[],refreshes=0;
 const cid='a'.repeat(32),other='b'.repeat(32),unknown='c'.repeat(32),fresh='d'.repeat(32),active='e'.repeat(32);
 const code="let key='owner',me='me',syncTransition=false,syncSession=0,callEpoch=0,callPolling=false,currentCall=null,callPollTimer=null;const contacts=[{id:'"+cid+"',peer:'p'}],seenCallEvents=new Set();const refresh=()=>{rerender();},refreshCallUsage=()=>{},callMarker=(c,i)=>c+':'+i,isTerminal=()=>false;"+source+";return {pollCalls,setCall:v=>currentCall=v};";
 const c=new Function('document','callRequest','rerender','setTimeout','clearTimeout',code)({get hidden(){return hidden;}},async(path,b)=>{calls.push([path,b]);return path==='call-events'?{events}:{};},()=>refreshes++,()=>1,()=>{});
 await c.pollCalls();assert.equal(calls.length,0);
 c.setCall({contact:cid,callId:active});events=[{contact:cid,callId:other,kind:'answer',mode:'audio',sdp:'v=0',created:Date.now()}];await c.pollCalls();assert.deepEqual(calls.map(x=>x[0]),['call-events','call-ack']);
 calls=[];hidden=false;c.setCall(null);events=[{contact:unknown,callId:fresh,kind:'offer',mode:'audio',sdp:'v=0',created:Date.now()}];await c.pollCalls();assert.deepEqual(calls.map(x=>x[0]),['call-events']);assert.equal(refreshes,1);
});
