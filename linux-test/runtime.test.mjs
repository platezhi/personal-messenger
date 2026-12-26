import test from 'node:test';import assert from 'node:assert/strict';import http from 'node:http';import {mkdtempSync,rmSync,copyFileSync,mkdirSync,readdirSync,appendFileSync} from 'node:fs';import {tmpdir} from 'node:os';import {join} from 'node:path';import {fileURLToPath,pathToFileURL} from 'node:url';import {createHash} from 'node:crypto';
import {openSqlite} from '../linux/sqlite-adapter.mjs';import {createRuntime,staticAssets} from '../linux/node-runtime.mjs';import {configurePortablePeers} from '../src/portable-peer.js';import portable from '../src/worker.js';
const migrationDir=fileURLToPath(new URL('../migrations/',import.meta.url)),publicDir=fileURLToPath(new URL('../public/',import.meta.url));
const id=n=>n.toString(16).padStart(32,'0');
const ok=async r=>{assert.equal(r.status,200,await r.clone().text());return r.json();};
function requestLocal(port,origin,path,body,auth,headers={}){
 return new Promise((resolve,reject)=>{const raw=body===undefined?null:Buffer.isBuffer(body)?body:Buffer.from(JSON.stringify(body));const request=http.request({hostname:'127.0.0.1',port,path,method:raw===null?'GET':'POST',headers:{host:new URL(origin).host,...(auth?{authorization:'Bearer '+auth}:{}),...(raw?{'content-type':Buffer.isBuffer(body)?'application/octet-stream':'application/json','content-length':raw.length}:{}),...headers}},res=>{const chunks=[];res.on('data',c=>chunks.push(c));res.on('end',()=>resolve(new Response(Buffer.concat(chunks),{status:res.statusCode,headers:res.headers})));res.on('error',reject);});request.on('error',reject);request.end(raw);});
}
test('SQLite adapter preserves D1 batch atomicity, BLOB and migration ledger including noncontiguous names',async()=>{
 const root=mkdtempSync(join(tmpdir(),'svyaz-sqlite-')),path=join(root,'db.sqlite'),backup=join(root,'backup.sqlite');let x=openSqlite(path);
 try{assert.equal(x.migrate(migrationDir),37);assert.equal(x.migrate(migrationDir),37);x.db.exec('CREATE TABLE fixture(id TEXT PRIMARY KEY,blob BLOB)');
 const st=x.binding.prepare('INSERT INTO fixture VALUES(?,?)'),data=new Uint8Array([0,255,9]);
 const results=await x.binding.batch([st.bind('a',data.buffer),x.binding.prepare('SELECT changes() n')]);assert.equal(results[0].meta.changes,1);assert.equal(results[1].results[0].n,1);
 await assert.rejects(x.binding.batch([st.bind('b',data),st.bind('a',data)]));assert.equal((await x.binding.prepare('SELECT count(*) n FROM fixture').first()).n,1);
 assert.deepEqual(new Uint8Array((await x.binding.prepare('SELECT blob FROM fixture WHERE id=?').bind('a').first()).blob),data);
 await x.backup(backup);const restore=openSqlite(backup);assert.equal(restore.migrate(migrationDir),37);assert.equal((await restore.binding.prepare('SELECT count(*) n FROM fixture').first()).n,1);restore.close();
 const m=join(root,'migrations');mkdirSync(m);for(const f of readdirSync(migrationDir))if(f.endsWith('.sql'))copyFileSync(join(migrationDir,f),join(m,f));appendFileSync(join(m,'0001_init.sql'),'\n-- changed\n');assert.throws(()=>x.migrate(m),/ledger differs/);const existing=openSqlite(join(root,'existing.sqlite'));try{existing.db.exec('CREATE TABLE old_data(x)');assert.throws(()=>existing.migrate(migrationDir),/verified adoption/);assert.equal(existing.db.prepare("SELECT 1 FROM sqlite_schema WHERE name='linux_migrations'").get(),undefined);}finally{existing.close();}
 }finally{x.close();rmSync(root,{recursive:true,force:true});}
});
test('real Node loopback HTTP entry point plus Worker-shaped peers: custom allowlist, legacy rejection, messages, media, groups, restart',async t=>{
 const root=mkdtempSync(join(tmpdir(),'svyaz-mixed-')),assets=await staticAssets(publicDir),origins=['https://a.synthetic.workers.dev','https://linux.synthetic.example','https://old.synthetic.workers.dev','https://compat.synthetic.workers.dev'];
 configurePortablePeers(origins);const nodes=new Map(),legacyPath=process.env.SVYAZ_LEGACY_WORKER,legacy=legacyPath?(await import(pathToFileURL(legacyPath))).default:null;
 const make=(origin,letter,worker=portable)=>{const file=join(root,letter+'.sqlite'),db=openSqlite(file);assert.equal(db.migrate(migrationDir),37);const key=letter.repeat(32),env={OWNER_KEY:key,DB:db.binding,ASSETS:assets,SVYAZ_GROUPS_MVP:'1'};const runtime=createRuntime(worker,{origin,env});const n={origin,key,file,db,runtime,worker};nodes.set(origin,n);return n;};
 const a=make(origins[0],'a'),b=make(origins[1],'b'),old=legacy?make(origins[2],'c',legacy):null,compat=legacy?make(origins[3],'d'):null;
 const original=globalThis.fetch;let offline=false,requests=0;
 globalThis.fetch=async(url,init)=>{const u=new URL(url),target=nodes.get(u.origin);assert.ok(target,'no external network');assert.ok(u.pathname.startsWith('/federation/'));if(offline)throw Error('synthetic offline');requests++;return target.runtime.dispatch(new Request(url,init));};
 t.after(async()=>{globalThis.fetch=original;for(const n of nodes.values()){await n.runtime.close();n.db.close();}rmSync(root,{recursive:true,force:true});});
 const addr=await b.runtime.listen(),local=(path,body,auth=b.key,headers={})=>requestLocal(addr.port,b.origin,path,body,auth,headers);
 const call=(n,path,body,auth=n.key)=>n.runtime.dispatch(new Request(n.origin+path,{method:body===undefined?'GET':'POST',headers:{authorization:'Bearer '+auth,'content-type':'application/json'},body:body===undefined?undefined:JSON.stringify(body)}));
 assert.match(await (await local('/')).text(),/Связь/);assert.equal((await local('/api/state',undefined,'wrong')).status,401);assert.equal((await local('/api/state',undefined,b.key,{host:'evil.synthetic.example'})).status,400);
 assert.equal((await local('/api/state',undefined,b.key,{'x-forwarded-host':'evil.synthetic.example'})).status,200);
 await ok(await local('/api/profile',{name:'Synthetic Linux'}));for(const n of [a,old,compat].filter(Boolean))await ok(await call(n,'/api/profile',{name:'Synthetic '+n.key[0]}));
 if(legacy){const oldInvite=await ok(await call(old,'/api/invite',{}));
 // Old Worker rejects custom Linux origin despite syntactically valid shared invitation.
 assert.notEqual((await local('/api/connect',{link:oldInvite.link})).status,200);
 const aliasInvite=await ok(await call(old,'/api/invite',{}));assert.equal((await call(compat,'/api/connect',{link:aliasInvite.link})).status,200);}
 // Upgraded, explicitly approved origins preserve existing authenticated pair protocol.
 const invitation=await ok(await call(a,'/api/invite',{})),pair=(await ok(await local('/api/connect',{link:invitation.link}))).id;
 assert.equal((await ok(await call(a,'/api/send',{contact:pair,id:id(1),text:'СИНТЕТИЧЕСКИЙ маяк'}))).delivered,true);
 assert.equal((await ok(await local('/api/send',{contact:pair,id:id(2),text:'Линукс отвечает'}))).delivered,true);
 await ok(await local('/api/send',{contact:pair,id:id(2),text:'Линукс отвечает'}));
 assert.equal((await ok(await local('/api/messages?contact='+pair))).messages.length,2);
 assert.equal((await ok(await local('/api/search?q='+encodeURIComponent('маяк')))).results[0].body,'СИНТЕТИЧЕСКИЙ маяк');
 assert.equal((await call(a,'/federation/message',{id:pair,from:b.origin,messageId:id(3),text:'fake'},'0'.repeat(64))).status,403);
 offline=true;assert.equal((await ok(await local('/api/send',{contact:pair,id:id(3),text:'offline retry'}))).delivered,false);offline=false;await ok(await local('/api/retry',{}));assert.equal((await ok(await call(a,'/api/messages?contact='+pair))).messages.length,3);
 // Actual multipart attachment on Linux HTTP and in-process federation.
 const raw=Buffer.alloc(550000,7),mid=id(4),digest=createHash('sha256').update(raw).digest('hex');
 const ms=await ok(await local('/api/media-start',{contact:pair,id:mid,name:'synthetic.bin',mime:'application/octet-stream',size:raw.length,digest}));
 for(let i=0;i<Math.ceil(raw.length/ms.partBytes);i++)await ok(await local('/api/media-part?contact='+pair+'&id='+mid+'&part='+i,raw.subarray(i*ms.partBytes,(i+1)*ms.partBytes)));
 await ok(await local('/api/media-finish',{contact:pair,id:mid}));await b.runtime.drain();
 const download=await call(a,'/api/media?contact='+pair+'&id='+mid);assert.equal(download.status,200);assert.deepEqual(Buffer.from(await download.arrayBuffer()),raw);
 // Federated group with Linux host using exactly same event/handshake SQL.
 const group=(await ok(await local('/api/groups/create',{title:'Synthetic group',avatar:null,consent:true}))).group.id;
 const gi=(await ok(await local('/api/groups/invite',{group,contact:pair}))).invite;await ok(await call(a,'/api/groups/accept',{invite:gi,consent:true}));
 await ok(await call(a,'/api/groups/event',{group,clientId:id(9),kind:'message',body:{text:'Synthetic group text'},target:null}));
 assert.ok((await ok(await local('/api/groups/state',{group}))).events.some(e=>e.body.text==='Synthetic group text'));
 assert.ok(requests>10);
 // Restart from durable backup, same canonical origin and OWNER_KEY. No origin rewrite.
 const copy=join(root,'copy.sqlite');await b.db.backup(copy);const restored=openSqlite(copy);try{assert.equal(restored.migrate(migrationDir),37);assert.equal(restored.db.prepare('SELECT origin FROM settings').get().origin,b.origin);assert.equal(restored.db.prepare('SELECT count(*) n FROM messages').get().n,4);assert.equal(restored.db.prepare('SELECT count(*) n FROM gm_groups').get().n,1);assert.equal(restored.db.prepare('SELECT count(*) n FROM media_parts').get().n,2);}finally{restored.close();}
 await b.runtime.tick();
});
