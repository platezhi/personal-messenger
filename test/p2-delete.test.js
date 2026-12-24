import {test} from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync,readdirSync} from 'node:fs';
import worker from '../src/worker.js';
const dir=new URL('../migrations/',import.meta.url);
const scripts=readdirSync(dir).filter(x=>x.endsWith('.sql')).sort();
const schema=scripts.map(x=>readFileSync(new URL(x,dir),'utf8')).join('\n');
const mid=n=>n.toString(16).padStart(32,'0');
const get=(n,q,...args)=>n.local.prepare(q).get(...args);
const count=(n,table,c,id)=>get(n,'SELECT COUNT(*) AS n FROM '+table+' WHERE contact=? AND id=?',c,id).n;
const marked=(n,c,id)=>count(n,'deleted_message_ids',c,id)===1;
const delivered=(n,c,id)=>get(n,'SELECT delivered FROM messages WHERE contact=? AND id=?',c,id)?.delivered;
const success=async p=>{const r=await p;assert.equal(r.status,200,await r.clone().text());return r.json();};
const call=(n,p,b,key=n.key)=>worker.fetch(new Request(n.origin+p,{method:b===undefined?'GET':'POST',headers:{authorization:'Bearer '+key,'content-type':'application/json'},body:b===undefined?undefined:JSON.stringify(b)}),n.env);
const part=(n,path,bytes,key=n.key)=>worker.fetch(new Request(n.origin+path,{method:'POST',headers:{authorization:'Bearer '+key,'content-type':'application/octet-stream'},body:bytes}),n.env);
const cleanup=(n,contact,b={})=>success(call(n,'/api/chat-cleanup',{contact,kind:'all',confirm:true,...b}));
const text=(n,contact,id,body='test')=>success(call(n,'/api/send',{contact,id,text:body}));
const secret=(n,c)=>get(n,'SELECT secret FROM contacts WHERE id=?',c).secret;
const payload=(n,c,id,extra={})=>({id:c,from:n.origin,messageId:id,...extra});

async function fixture(t){
 const nodes=new Map(),drops=new Set(),sent=[],realFetch=fetch,realNow=Date.now;
 let now=realNow();Date.now=()=>now;
 t.after(()=>{globalThis.fetch=realFetch;Date.now=realNow;for(const n of nodes.values())n.local.close();});
 function node(label){
  const origin='https://'+label+'.delete.workers.dev',key=label.repeat(32),local=new DatabaseSync(':memory:');local.exec(schema);
  const n={origin,key,local,beforeRun:null,beforeFirst:null,env:{OWNER_KEY:key,DB:{
   prepare(q){const s=local.prepare(q);return {bind(...args){args=args.map(x=>x instanceof ArrayBuffer?new Uint8Array(x):x);return {
    first:async()=>{if(n.beforeFirst)await n.beforeFirst(q,args);return s.get(...args);},all:async()=>({results:s.all(...args)}),
    run:async()=>{if(n.beforeRun)await n.beforeRun(q,args);return s.run(...args);}
   };}}},batch:async ss=>Promise.all(ss.map(s=>s.run()))
  }}};nodes.set(origin,n);return n;
 }
 const a=node('a'),b=node('b'),c=node('c');
 globalThis.fetch=async(url,init)=>{
  const u=new URL(url),n=nodes.get(u.origin);assert.ok(n,'offline-only network');
  const data=typeof init.body==='string'?JSON.parse(init.body):null;
  sent.push({path:u.pathname,id:data?.messageId});
  const result=await worker.fetch(new Request(url,init),n.env);
  if(drops.delete(u.pathname+':'+data?.messageId))throw Error('lost response after remote commit');
  return result;
 };
 for(const n of nodes.values())await success(call(n,'/api/profile',{name:n.key[0]}));
 async function connect(x,y){const i=await success(call(x,'/api/invite',{}));return (await success(call(y,'/api/connect',{link:i.link}))).id;}
 const ab=await connect(a,b),cb=await connect(c,b);
 return {a,b,c,ab,cb,drops,sent,tick(ms=1){now+=ms;},async cron(n){const tasks=[];await worker.scheduled({},n.env,{waitUntil(p){tasks.push(p);}});await Promise.all(tasks);}};
}
async function stage(n,c,id){
 const bytes=Uint8Array.of(8,9,10),digest=Buffer.from(await crypto.subtle.digest('SHA-256',bytes)).toString('hex');
 const meta={name:'private-name.bin',mime:'application/octet-stream',size:bytes.length,digest};
 await success(call(n,'/api/media-start',{...meta,contact:c,id}));
 await success(part(n,'/api/media-part?'+new URLSearchParams({contact:c,id,part:0}),bytes));
 return {bytes,meta};
}
const finish=(n,c,id)=>success(call(n,'/api/media-finish',{contact:c,id}));

test('lost text response and selective cleanup: retry acknowledges, no history/search/unread resurrection; contact isolation',async t=>{
 const f=await fixture(t),{a,b,c,ab,cb}=f,old=mid(1),keep=mid(2);
 f.tick();const at=Date.now();f.drops.add('/federation/message:'+old);
 assert.equal((await text(a,ab,old,'unique private deleted text')).delivered,false);
 f.tick(100);assert.equal((await text(a,ab,keep,'keep received')).delivered,true);
 assert.equal((await cleanup(b,ab,{kind:'text',from:at,to:at+1,confirm:false})).text.count,1);
 assert.equal(marked(b,ab,old),false);
 const result=await cleanup(b,ab,{kind:'text',from:at,to:at+1});
 assert.equal(result.storage.text.count,1);assert.equal(count(b,'messages',ab,old),0);assert.equal(count(b,'messages',ab,keep),1);
 assert.equal(marked(b,ab,old),true);assert.equal(marked(b,ab,keep),false);
 assert.deepEqual(b.local.prepare('PRAGMA table_info(deleted_message_ids)').all().map(x=>x.name),['contact','id']);
 await success(call(a,'/api/retry',{}));assert.equal(delivered(a,ab,old),1);
 assert.equal(count(b,'messages',ab,old),0);assert.equal(count(a,'messages',ab,old),1);
 assert.equal((await success(call(b,'/api/search?contact='+ab+'&q=unique'))).results.length,0);
 assert.equal((await success(call(b,'/api/state'))).contacts.find(x=>x.id===ab).unread,1);
 assert.equal((await text(c,cb,old,'same id other contact')).delivered,true);
 assert.equal(count(b,'messages',cb,old),1);assert.equal(marked(b,cb,old),false);
 assert.equal((await call(b,'/federation/message',payload(a,ab,old,{text:'retry'}),'0'.repeat(64))).status,403);
 await success(call(b,'/api/remove',{id:ab}));
 assert.equal(marked(b,ab,old),false);assert.equal(count(b,'messages',cb,old),1);
});

test('lost media finish response and selective cleanup: sender retry and stale chunks acknowledge, no parts/labels remain',async t=>{
 const f=await fixture(t),{a,b,ab}=f,old=mid(3),keep=mid(4),staged=await stage(a,ab,old);
 f.tick();const at=Date.now();f.drops.add('/federation/media-finish:'+old);
 assert.equal((await finish(a,ab,old)).delivered,false);assert.equal(count(b,'media_parts',ab,old),1);
 f.tick(100);await stage(a,ab,keep);await finish(a,ab,keep);
 await cleanup(b,ab,{kind:'media',from:at,to:at+1});
 for(const table of ['messages','media_items','media_parts']){assert.equal(count(b,table,ab,old),0);assert.equal(count(b,table,ab,keep),1);}
 assert.equal(marked(b,ab,old),true);
 assert.equal((await call(b,'/api/media?'+new URLSearchParams({contact:ab,id:old}))).status,404);
 f.sent.length=0;await success(call(a,'/api/retry',{}));assert.equal(delivered(a,ab,old),1);
 assert.equal(f.sent.filter(x=>x.path==='/federation/media-start'&&x.id===old).length,1);
 assert.equal(f.sent.filter(x=>x.path==='/federation/media-finish'&&x.id===old).length,0);
 assert.equal(f.sent.filter(x=>x.path==='/federation/media-part').length,0);
 const key=secret(a,ab),base=payload(a,ab,old),path='/federation/media-part?'+new URLSearchParams({id:ab,messageId:old,from:a.origin,part:0});
 assert.deepEqual(await success(call(b,'/federation/media-start',{...base,...staged.meta},key)),{complete:true,parts:[]});
 assert.deepEqual(await success(part(b,path,staged.bytes,key)),{ok:true});
 assert.deepEqual(await success(call(b,'/federation/media-finish',base,key)),{complete:true});
 assert.equal((await part(b,path,staged.bytes,'0'.repeat(64))).status,403);
 assert.equal((await call(b,'/federation/media-start',{...base,...staged.meta},'0'.repeat(64))).status,403);
 for(const table of ['messages','media_items','media_parts'])assert.equal(count(b,table,ab,old),0);
});

test('cleanup races SQL receive and media restaging: trigger suppresses late inserts, request still acknowledges',async t=>{
 const f=await fixture(t),{a,b,ab}=f,old=mid(5),file=mid(6),key=secret(a,ab);
 await text(a,ab,old,'delete during receive');
 let textRace=false;b.beforeRun=async(q,args)=>{if(q.startsWith('INSERT OR IGNORE INTO messages')&&args[1]===old){b.beforeRun=null;textRace=true;await cleanup(b,ab,{kind:'text'});}};
 assert.deepEqual(await success(call(b,'/federation/message',payload(a,ab,old,{text:'delete during receive'}),key)),{ok:true});
 assert.equal(textRace,true);assert.equal(marked(b,ab,old),true);assert.equal(count(b,'messages',ab,old),0);
 const staged=await stage(a,ab,file);await finish(a,ab,file);
 let mediaRace=false;b.beforeFirst=async(q,args)=>{if(q==='SELECT * FROM media_items WHERE contact=? AND id=?'&&args[1]===file){b.beforeFirst=null;mediaRace=true;await cleanup(b,ab,{kind:'media'});}};
 assert.deepEqual(await success(call(b,'/federation/media-start',payload(a,ab,file,staged.meta),key)),{complete:true,parts:[]});
 assert.equal(mediaRace,true);assert.equal(marked(b,ab,file),true);
 for(const table of ['messages','media_items','media_parts'])assert.equal(count(b,table,ab,file),0);
});

test('outgoing cleanup and unfinished staging expiry do not tombstone legitimate future incoming delivery',async t=>{
 const f=await fixture(t),{a,b,ab}=f,out=mid(7),file=mid(8),key=secret(a,ab);
 await text(b,ab,out,'outgoing B');await cleanup(b,ab,{kind:'text'});
 assert.equal(marked(b,ab,out),false);assert.equal(count(b,'messages',ab,out),0);
 assert.deepEqual(await success(call(b,'/federation/message',payload(a,ab,out,{text:'new inbound data'}),key)),{ok:true});
 const staged=await stage(a,ab,file),base=payload(a,ab,file,staged.meta);
 assert.deepEqual(await success(call(b,'/federation/media-start',base,key)),{complete:false,parts:[]});
 const path='/federation/media-part?'+new URLSearchParams({id:ab,messageId:file,from:a.origin,part:0});
 await success(part(b,path,staged.bytes,key));f.tick(86400001);await f.cron(b);
 assert.equal(count(b,'media_items',ab,file),0);assert.equal(count(b,'media_parts',ab,file),0);assert.equal(marked(b,ab,file),false);
 assert.deepEqual(await success(call(b,'/federation/media-start',base,key)),{complete:false,parts:[]});
 await success(part(b,path,staged.bytes,key));
 assert.deepEqual(await success(call(b,'/federation/media-finish',payload(a,ab,file),key)),{complete:true});
 assert.equal(count(b,'messages',ab,file),1);
});

test('additive migration preserves history; deletion marker rolls back atomically and guards raw legacy inserts',()=>{
 const db=new DatabaseSync(':memory:');
 try{
  const migration='0015_deleted_message_ids.sql',c=mid(9),m=mid(10);
  db.exec(scripts.filter(x=>x!==migration&&x<'0022_').map(x=>readFileSync(new URL(x,dir),'utf8')).join('\n'));
  db.prepare('INSERT INTO contacts(id,secret,peer,created) VALUES(?,?,?,?)').run(c,'s'.repeat(64),'https://p.delete.workers.dev',1);
  db.prepare("INSERT INTO messages(contact,id,direction,body,created) VALUES(?,?,'in','old content',2)").run(c,m);
  db.exec(readFileSync(new URL(migration,dir),'utf8'));
  const insert=db.prepare("INSERT INTO messages(contact,id,direction,body,created) VALUES(?,?,'in','old content',2)");
  assert.equal(db.prepare('SELECT body FROM messages WHERE id=?').get(m).body,'old content');
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM deleted_message_ids').get().n,0);
  db.exec('BEGIN');db.prepare('DELETE FROM messages WHERE id=?').run(m);
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM deleted_message_ids').get().n,1);
  db.exec('ROLLBACK');assert.equal(db.prepare('SELECT COUNT(*) AS n FROM deleted_message_ids').get().n,0);
  assert.equal(db.prepare('SELECT body FROM messages WHERE id=?').get(m).body,'old content');
  db.prepare('DELETE FROM messages WHERE id=?').run(m);
  assert.equal(insert.run(c,m).changes,0);
  assert.equal(db.prepare("INSERT INTO media_items(contact,id,direction,name,mime,size,digest,created) VALUES(?,?,'in','old.bin','application/octet-stream',1,?,3)").run(c,m,'d'.repeat(64)).changes,0);
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM messages').get().n,0);
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM media_items').get().n,0);
  db.prepare('DELETE FROM contacts WHERE id=?').run(c);
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM deleted_message_ids').get().n,0);
 }finally{db.close();}
});
