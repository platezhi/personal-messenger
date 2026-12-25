import './ui-locale-fixture.js';
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync,readdirSync} from 'node:fs';
import {pathToFileURL} from 'node:url';
import worker from '../src/worker.js';

const oldWorker=process.env.MEDIA_LEGACY_WORKER?(await import(pathToFileURL(process.env.MEDIA_LEGACY_WORKER))).default:worker;
const app=readFileSync(new URL('../public/app.js',import.meta.url),'utf8');
const source=app.slice(app.indexOf('// Media controls:'),app.indexOf("let recordingMode='audio'"));
assert.ok(source.includes('fetchVerifiedMedia'));
const partSize=512*1024,maxSize=4*1024*1024,mid=n=>n.toString(16).padStart(32,'0');
const png=Uint8Array.from([137,80,78,71,13,10,26,10]),jpg=Uint8Array.from([255,216,255,224]);
const dataOf=(size,magic=png)=>{const data=new Uint8Array(size);data.set(magic);return data;};
const hash=async data=>Buffer.from(await crypto.subtle.digest('SHA-256',data)).toString('hex');
const msg=async (n,data,mime='image/png',name='fixture.png')=>({id:mid(n),media:{name,mime,size:data.byteLength,digest:await hash(data)}});
function makeClient({key='fixture-owner',active='fixture-contact',contacts=[{id:active,peer:'fixture',archived:false,e2ee_secure:0}],fetch=async()=>{throw Error('unexpected network');},node=mockNode,document={},URL=globalThis.URL,Image=globalThis.Image,IntersectionObserver=undefined,ui={}}={}){
 const names=['key','active','contacts','fetch','node','document','URL','Image','IntersectionObserver','e2eeRequiresProtection','id','$','toast','closeModal','refresh','scrollLatest','btn','recordIcon','modal'];
 const values=[key,active,contacts,fetch,node,document,URL,Image,IntersectionObserver,async()=>false,()=>mid(999),ui.$||(id=>id==='media-upload-draft'?null:({open:false,textContent:'',isConnected:false})),()=>{},()=>{},async()=>{},()=>{},(text,onclick,cl)=>Object.assign(mockNode('button',text,cl),{onclick}),()=>mockNode('svg'),()=>{}];
 return new Function(...names,source+`\nreturn {sendMediaFile,mediaActualMime,readMediaBytes,fetchVerifiedMedia,resizeMediaPhoto,loadInlineAttachment,inlineAttachmentCache,inlineAttachmentPending,clearInlineRecordedPlayers,inlineVisualPlaceholder,renderMediaBubble,mediaUploadDrafts,cancelMediaUploadDraft,checkMediaAllowed,validateMediaStart,mediaRetry,setActive:v=>active=v,setKey:v=>key=v,mediaMax};`)(...values);
}
function mockNode(tag,text,cls){return {tagName:tag.toUpperCase(),textContent:text||'',className:cls||'',children:[],attrs:{},isConnected:false,dataset:{},append(...x){this.children.push(...x);},replaceChildren(...x){this.children=x;},replaceWith(x){this.replaced=x;},setAttribute(k,v){this.attrs[k]=v;},removeAttribute(k){delete this[k];},addEventListener(){},pause(){},load(){},play(){return Promise.resolve();},querySelector(){return null;}};}
const migrationsDir=new URL('../migrations/',import.meta.url);
function makeServer(letter,implementation=worker){
 const local=new DatabaseSync(':memory:');local.exec('PRAGMA foreign_keys=ON');
 for(const file of readdirSync(migrationsDir).filter(x=>x.endsWith('.sql')).sort())local.exec(readFileSync(new URL(file,migrationsDir),'utf8'));
 const hooks={};const DB={prepare(q){const stmt=local.prepare(q);return {bind(...args){args=args.map(x=>x instanceof ArrayBuffer?new Uint8Array(x):x);return {first:async()=>stmt.get(...args),all:async()=>({results:stmt.all(...args)}),run:async()=>{hooks.beforeRun?.(q,args);return stmt.run(...args);}};}}},batch:async statements=>{hooks.beforeBatch?.();local.exec('BEGIN');try{const result=[];for(const s of statements)result.push(await s.run());local.exec('COMMIT');return result;}catch(e){local.exec('ROLLBACK');throw e;}}};
 const origin='https://'+letter+'.media.workers.dev',key=letter.repeat(32);return {origin,key,env:{DB,OWNER_KEY:key},local,implementation,hooks};
}
const route=(n,path,body,auth=n.key)=>n.implementation.fetch(new Request(n.origin+path,{method:body===undefined?'GET':'POST',headers:{Authorization:'Bearer '+auth,'Content-Type':'application/json'},body:body===undefined?undefined:JSON.stringify(body)}),n.env);
const ok=async(r,status=200)=>{assert.equal(r.status,status,await r.clone().text());return r.json();};
async function pair(t){
 const a=makeServer('a'),b=makeServer('b',oldWorker),nodes=new Map([[a.origin,a],[b.origin,b]]),old=globalThis.fetch,offline=new Set();
 globalThis.fetch=async(url,init)=>{const n=nodes.get(new URL(url).origin);if(!n||offline.has(n.origin))throw Error('offline or external');return n.implementation.fetch(new Request(url,init),n.env);};
 t.after(()=>{globalThis.fetch=old;a.local.close();b.local.close();});
 await ok(await route(a,'/api/profile',{name:'A'}));await ok(await route(b,'/api/profile',{name:'B'}));
 const invite=await ok(await route(a,'/api/invite',{}));const {id:cid}=await ok(await route(b,'/api/connect',{link:invite.link}));
 return {a,b,cid,offline};
}
function clientFetch(n,log=[],hook){
 return async(path,init)=>{
  assert.match(path,/^\/api\//);assert.ok(!path.includes(n.key));assert.equal(init.headers.Authorization,'Bearer '+n.key);assert.equal(init.cache,'no-store');assert.equal(init.redirect,'error');
  const url=new URL(path,n.origin);log.push({path:url.pathname,part:url.searchParams.get('part'),body:typeof init.body==='string'?JSON.parse(init.body):null});
  const next=()=>n.implementation.fetch(new Request(n.origin+path,init),n.env);
  return hook?hook(url,init,next):next();
 };
}

test('media upload resumes same ID/digest after lost part response and interrupted link; finish is idempotent',async t=>{
 const {a,b,cid,offline}=await pair(t),log=[],progress={textContent:'',isConnected:false},data=dataOf(2*partSize+39),file=new File([data],'fixture.png',{type:'image/png'}),id=mid(7);
 let loseFirst=true,failSecond=true,loseFinish=true;
 const c=makeClient({key:a.key,active:cid,fetch:clientFetch(a,log,async(url,init,next)=>{
  if(url.pathname==='/api/media-part'&&url.searchParams.get('part')==='0'&&loseFirst){loseFirst=false;await next();throw Error('lost response');}
  if(url.pathname==='/api/media-part'&&url.searchParams.get('part')==='1'&&failSecond)throw Error('link down');
  if(url.pathname==='/api/media-finish'&&loseFinish){loseFinish=false;await next();throw Error('lost finalize response');}
  return next();
 })});
 await assert.rejects(c.sendMediaFile(file,cid,progress,id),/Связь прервалась/);
 const stored=a.local.prepare('SELECT id,digest,size,complete FROM media_items WHERE contact=? AND id=?').get(cid,id);
 assert.equal(stored.complete,0);assert.equal(stored.digest,await hash(data));assert.equal(stored.size,data.length);
 assert.deepEqual(a.local.prepare('SELECT part FROM media_parts WHERE contact=? AND id=? ORDER BY part').all(cid,id).map(x=>x.part),[0]);
 assert.equal(log.filter(x=>x.path==='/api/media-part'&&x.part==='0').length,2);assert.equal(log.filter(x=>x.path==='/api/media-part'&&x.part==='1').length,3);
 assert.ok(!log.some(x=>x.path==='/api/media-cancel'));assert.equal(a.local.prepare('SELECT count(*) AS n FROM messages WHERE id=?').get(id).n,0);
 failSecond=false;const checkpoint=log.length;const result=await c.sendMediaFile(file,cid,progress,id);
 assert.equal(result.complete,true);assert.deepEqual(log.slice(checkpoint).filter(x=>x.path==='/api/media-part').map(x=>x.part),['1','2']);
 const starts=log.filter(x=>x.path==='/api/media-start').map(x=>x.body);assert.equal(starts.length,2);assert.deepEqual(starts[0],starts[1]);assert.equal(starts[0].digest,await hash(data));
 assert.equal(log.filter(x=>x.path==='/api/media-finish').length,2);assert.equal(a.local.prepare('SELECT count(*) AS n FROM messages WHERE id=?').get(id).n,1);assert.equal(b.local.prepare('SELECT count(*) AS n FROM messages WHERE id=?').get(id).n,1);
 offline.add(b.origin);const n=log.length;assert.equal((await c.sendMediaFile(file,cid,progress,id)).complete,true);assert.equal(log.slice(n).filter(x=>x.path==='/api/media-part').length,0);
 assert.equal(a.local.prepare('SELECT count(*) AS n FROM messages WHERE id=?').get(id).n,1);assert.equal((await ok(await route(a,'/api/media-cancel',{contact:cid,id}))).complete,true);
});

test('verified attachment GET authenticates, checks exact bytes/digest and uses only actual allowlisted MIME',async t=>{
 const {a,b,cid}=await pair(t),data=dataOf(1024),id=mid(10),log=[];
 const sender=makeClient({key:a.key,active:cid,fetch:clientFetch(a,log)});
 await sender.sendMediaFile(new File([data],'fixture.png',{type:'image/png'}),cid,{},id);
 const metadata=await msg(10,data),receiver=makeClient({key:b.key,active:cid,fetch:clientFetch(b,log)});
 const unauth=await route(b,'/api/media?'+new URLSearchParams({contact:cid,id}),undefined,'wrong');assert.equal(unauth.status,401);
 const raw=await route(b,'/api/media?'+new URLSearchParams({contact:cid,id}));assert.equal(raw.headers.get('cache-control'),'no-store');assert.equal(raw.headers.get('content-type'),'application/octet-stream');
 const verified=await receiver.fetchVerifiedMedia(cid,metadata,b.key);assert.equal(verified.mime,'image/png');assert.equal(verified.blob.type,'image/png');assert.deepEqual(new Uint8Array(await verified.blob.arrayBuffer()),data);
 await assert.rejects(receiver.fetchVerifiedMedia(cid,{...metadata,media:{...metadata.media,digest:'0'.repeat(64)}},b.key),/Файл повреждён/);
 await assert.rejects(receiver.fetchVerifiedMedia(cid,{...metadata,media:{...metadata.media,size:metadata.media.size-1}},b.key),/Размер файла не совпадает/);
 const wrongMime=await receiver.fetchVerifiedMedia(cid,{...metadata,media:{...metadata.media,mime:'video/mp4'}},b.key);assert.equal(wrongMime.mime,'application/octet-stream');
 assert.ok(log.filter(x=>x.path==='/api/media').length>=4);
});

test('media staging cancellation and protection race guards refuse new bytes, preserve completed messages',async t=>{
 const {a,cid}=await pair(t),data=dataOf(21),meta={contact:cid,id:mid(20),name:'fixture.png',mime:'image/png',size:data.length,digest:await hash(data)};
 await ok(await route(a,'/api/media-start',meta));
 const part=()=>a.implementation.fetch(new Request(a.origin+'/api/media-part?'+new URLSearchParams({contact:cid,id:meta.id,part:'0'}),{method:'POST',headers:{Authorization:'Bearer '+a.key,'Content-Type':'application/octet-stream'},body:data}),a.env);
 const secure=()=>a.local.prepare('INSERT INTO e2ee_keys(contact,secure) VALUES(?,1) ON CONFLICT(contact) DO UPDATE SET secure=1').run(cid);
 const unsecure=()=>a.local.prepare('DELETE FROM e2ee_keys WHERE contact=?').run(cid);
 a.hooks.beforeRun=q=>{if(q.includes('INSERT OR IGNORE INTO media_parts')){a.hooks.beforeRun=null;secure();}};
 assert.equal((await part()).status,409);assert.equal(a.local.prepare('SELECT count(*) AS n FROM media_parts WHERE id=?').get(meta.id).n,0);unsecure();
 await ok(await part());a.hooks.beforeBatch=()=>{a.hooks.beforeBatch=null;secure();};
 assert.equal((await route(a,'/api/media-finish',{contact:cid,id:meta.id})).status,409);
 assert.equal(a.local.prepare('SELECT count(*) AS n FROM messages WHERE id=?').get(meta.id).n,0);assert.equal(a.local.prepare('SELECT complete FROM media_items WHERE id=?').get(meta.id).complete,0);
 assert.equal((await route(a,'/api/media-start',{...meta,id:mid(21)})).status,409);
 const cancelled=await ok(await route(a,'/api/media-cancel',{contact:cid,id:meta.id}));assert.equal(cancelled.complete,false);
 assert.equal(a.local.prepare('SELECT count(*) AS n FROM media_items WHERE id=?').get(meta.id).n,0);assert.equal(a.local.prepare('SELECT count(*) AS n FROM media_parts WHERE id=?').get(meta.id).n,0);
});

test('MIME detection avoids false image/video relabeling and bounded reads reject malformed/oversized payloads',async()=>{
 const c=makeClient();const bytes=Uint8Array.from(Buffer.from('00000018667479706d7034320000000069736f6d6d703432','hex'));
 assert.equal(c.mediaActualMime('video/mp4',bytes),'video/mp4');
 const heic=Uint8Array.from(Buffer.from('000000186674797068656963000000006d69663168656963','hex'));
 assert.equal(c.mediaActualMime('video/mp4',heic),'application/octet-stream');
 assert.equal(c.mediaActualMime('image/png',jpg),'application/octet-stream');assert.equal(c.mediaActualMime('image/jpeg',jpg),'image/jpeg');
 assert.equal(c.mediaActualMime('text/html',png),'application/octet-stream');
 await assert.rejects(c.readMediaBytes(new Response(new Uint8Array(5)),4),/Размер файла/);
 await assert.rejects(c.readMediaBytes(new Response(new Uint8Array(3)),4),/Размер файла/);
 await assert.rejects(c.readMediaBytes(new Response(new Uint8Array(4),{headers:{'content-length':'5'}}),4),/Размер файла/);
 assert.equal((await c.readMediaBytes(new Response(new Uint8Array(4)),4)).byteLength,4);
 assert.throws(()=>c.validateMediaStart({partBytes:256*1024,parts:[]},2),/Несовместимый/);
 assert.throws(()=>c.validateMediaStart({partBytes:partSize,parts:[2]},2),/Несовместимый/);
 assert.throws(()=>c.validateMediaStart({partBytes:partSize,parts:[0,0]},2),/Несовместимый/);
});

test('large supported photos are actually re-encoded with smaller dimensions and byte cap; no filename-only conversion',async()=>{
 const revoked=[],drawn=[],encodes=[];
 const canvas={width:0,height:0,getContext:()=>({fillRect(){},drawImage(_img,x,y,w,h){drawn.push([w,h]);}}),toBlob(cb,type){encodes.push(type);cb(new Blob([dataOf(encodes.length===1?maxSize+1:150,jpg)],{type}));}};
 class FakeImage{naturalWidth=4000;naturalHeight=3000;decode(){return Promise.resolve();}}
 const c=makeClient({Image:FakeImage,document:{createElement:()=>canvas},URL:{createObjectURL:()=> 'blob:source',revokeObjectURL:u=>revoked.push(u)}});
 const original=new File([dataOf(maxSize+10,jpg)],'photo.heic',{type:'image/heic'});
 const {file,resized}=await c.resizeMediaPhoto(original);
 assert.equal(resized,true);assert.equal(original.size,maxSize+10);assert.equal(original.name,'photo.heic');assert.equal(file.name,'photo.jpg');assert.equal(file.type,'image/jpeg');assert.ok(file.size<=maxSize);
 assert.deepEqual(drawn,[[2048,1536],[1600,1200]]);assert.deepEqual(encodes,['image/jpeg','image/jpeg']);assert.deepEqual(revoked,['blob:source']);
 const fakeCanvas={...canvas,toBlob(cb){cb(new Blob([png],{type:'image/png'}));}};
 const fail=makeClient({Image:FakeImage,document:{createElement:()=>fakeCanvas},URL:{createObjectURL:()=> 'blob:second',revokeObjectURL:u=>revoked.push(u)}});
 await assert.rejects(fail.resizeMediaPhoto(original),/ожидаемый формат/);
 await assert.rejects(c.resizeMediaPhoto(new File([dataOf(maxSize+1)],'animation.gif',{type:'image/gif'})),/слишком большой/);
 class NoDecode extends FakeImage{decode(){return Promise.reject(Error('unsupported HEIC'));}}
 await assert.rejects(makeClient({Image:NoDecode,document:{createElement:()=>canvas},URL:{createObjectURL:()=> 'blob:third',revokeObjectURL:u=>revoked.push(u)}}).resizeMediaPhoto(original),/Браузер не смог/);
 assert.ok(revoked.includes('blob:second')&&revoked.includes('blob:third'));
});

test('inline preview cache is bounded, lazily observes rows, releases URLs and aborts stale fetches on chat/session change',async()=>{
 const key='fixture-owner',cid='fixture-contact',revoked=[],requests=[],blobs=new Map();let urlCounter=0,observer,block=false,release,entered;
 const URL={createObjectURL:()=> 'blob:'+ ++urlCounter,revokeObjectURL:u=>revoked.push(u)};
 class Observer{constructor(cb){this.cb=cb;observer=this;}observe(target){this.target=target;}unobserve(){}disconnect(){this.disconnected=true;}}
 const c=makeClient({key,active:cid,URL,IntersectionObserver:Observer,fetch:async(path,init)=>{
  assert.equal(init.headers.Authorization,'Bearer '+key);assert.equal(init.cache,'no-store');assert.ok(!path.includes(key));requests.push(path);
  const id=new globalThis.URL(path,'https://fixture.test').searchParams.get('id'),data=blobs.get(id);
  if(block){entered();await new Promise(r=>release=r);}
  return new Response(data,{headers:{'Content-Length':String(data.length)}});
 }});
 const items=[];
 for(let i=1;i<=8;i++){const data=dataOf(partSize);data[9]=i;const m=await msg(i,data);items.push(m);blobs.set(m.id,data);}
 const holder=c.inlineVisualPlaceholder(cid,items[0]);holder.isConnected=true;assert.equal(requests.length,0);assert.ok(observer.target===holder);
 observer.cb([{target:holder,isIntersecting:true}]);for(let attempt=0;attempt<40&&!holder.replaced;attempt++)await new Promise(r=>setTimeout(r,5));
 assert.ok(holder.replaced);assert.equal(requests.length,1);
 for(const m of items.slice(1,7))await c.loadInlineAttachment(cid,m);
 assert.equal(c.inlineAttachmentCache.size,6);assert.ok(revoked.includes('blob:1'));
 c.clearInlineRecordedPlayers();assert.equal(c.inlineAttachmentCache.size,0);assert.equal(observer.disconnected,true);assert.equal(revoked.length,7);
 // Actual-byte cap independently evicts even when fewer than six entries fit.
 for(let i=20;i<25;i++){const data=dataOf(maxSize);data[9]=i;const m=await msg(i,data);blobs.set(m.id,data);await c.loadInlineAttachment(cid,m);}
 assert.equal(c.inlineAttachmentCache.size,4);c.clearInlineRecordedPlayers();
 block=true;const inFlight=new Promise(r=>entered=r),pending=c.loadInlineAttachment(cid,items[7]);await inFlight;
 c.setActive('different');c.clearInlineRecordedPlayers();release();
 await assert.rejects(pending,/изменился/);assert.equal(c.inlineAttachmentCache.size,0);assert.equal(c.inlineAttachmentPending.size,0);
});

test('explicit local upload cancellation is settled and keeps original file/message ID on failure',async()=>{
 const cid='fixture-contact',key='fixture-owner',file=new File([png],'fixture.png',{type:'image/png'}),draft={contact:cid,sessionKey:key,messageId:mid(55),file,attempted:true},calls=[];
 let fail=true;const c=makeClient({key,active:cid,fetch:async(path,init)=>{calls.push([path,JSON.parse(init.body)]);if(fail)throw Error('offline');return Response.json({ok:true,complete:false});}});
 c.mediaUploadDrafts.set(cid,draft);
 await assert.rejects(c.cancelMediaUploadDraft(draft),/Связь прервалась/);assert.equal(c.mediaUploadDrafts.get(cid),draft);
 fail=false;await c.cancelMediaUploadDraft(draft);assert.equal(c.mediaUploadDrafts.has(cid),false);assert.deepEqual(calls,[['/api/media-cancel',{contact:cid,id:draft.messageId}],['/api/media-cancel',{contact:cid,id:draft.messageId}]]);
});

test('sent photo reload is verified from its own server even when the recipient is offline',async t=>{
 const {a,b,cid,offline}=await pair(t),data=dataOf(8192),meta=await msg(81,data),sentId=meta.id,uploadLog=[],reloadLog=[];
 const sender=makeClient({key:a.key,active:cid,fetch:clientFetch(a,uploadLog)});
 await sender.sendMediaFile(new File([data],'fixture.png',{type:'image/png'}),cid,{},sentId);
 sender.clearInlineRecordedPlayers();offline.add(b.origin);
 // Fresh local browser context, no blob URL/cache from the upload and no peer.
 const reopened=makeClient({key:a.key,active:cid,fetch:clientFetch(a,reloadLog)});
 const verified=await reopened.fetchVerifiedMedia(cid,meta,a.key);
 assert.deepEqual(new Uint8Array(await verified.blob.arrayBuffer()),data);assert.equal(verified.mime,'image/png');
 assert.deepEqual(reloadLog.map(x=>x.path),['/api/media']);
});
