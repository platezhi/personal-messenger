import './ui-locale-fixture.js';
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {deflateSync,inflateSync} from 'node:zlib';
const app=readFileSync(new URL('../public/app.js',import.meta.url),'utf8'),css=readFileSync(new URL('../public/style.css',import.meta.url),'utf8');
const code=app.slice(app.indexOf('// Media controls:'),app.indexOf("let recordingMode='audio'"));
// Exercise the actual render/load path as well as the isolated queue harness.
const actualRender=app.slice(app.indexOf('function renderMessages(force=false,prepend=false)'),app.indexOf('// Lightweight invalidation polling.'));
const renderFixture=`
 let me='Owner',messages=[],more=false,lastSignature='',ownAvatarVersion=0,ownAvatarPresent=false;
 const chatCache=new Map(),paintAvatar=()=>{},markRead=()=>{},currentChatTag=()=> 'fixture';
 const fetchCachedChat=async contact=>chatCache.get(contact);
 `+actualRender+`
 async function refreshFixtureMessages(next){chatCache.set(active,{items:next,more:false,tag:currentChatTag(active)});return loadMessages();}
 `;

const magic=Buffer.from([137,80,78,71,13,10,26,10]);
const id=n=>n.toString(16).padStart(32,'0');
async function msg(n,bytes=magic,mime='image/png'){return {id:id(n),created:n,direction:n%2?'in':'out',media:{name:'fixture-'+n+'.png',mime,size:bytes.length,digest:Buffer.from(await crypto.subtle.digest('SHA-256',bytes)).toString('hex')}};}
function el(tag,text,cl){
 const classes=new Set((cl||'').split(' ').filter(Boolean)),events={};
 return {tag,children:[],attrs:{},textContent:text||'',dataset:{},parent:null,root:false,hidden:false,
  get isConnected(){return this.root||!!this.parent?.isConnected;},getBoundingClientRect(){const p=this.parent;if(!p?.rowHeight)return null;const top=p.children.slice(0,p.children.indexOf(this)).reduce((n,x)=>n+p.rowHeight(x),0)-p.scrollTop;return {top,bottom:top+p.rowHeight(this)};},get className(){return [...classes].join(' ');},
  classList:{contains:x=>classes.has(x),add:x=>classes.add(x),remove:x=>classes.delete(x),toggle(x,v=!classes.has(x)){if(v)classes.add(x);else classes.delete(x);return v;}},
  append(...ch){for(const x of ch){x.remove();x.parent=this;this.children.push(x);}},
  remove(){if(this.parent){this.parent.children=this.parent.children.filter(x=>x!==this);this.parent=null;}},
  replaceChildren(...ch){for(const x of this.children)x.parent=null;this.children=[];this.append(...ch);},
  replaceWith(x){const p=this.parent;if(p){const i=p.children.indexOf(this);this.remove();x.remove();x.parent=p;p.children.splice(i,0,x);}},
  setAttribute(k,v){this.attrs[k]=v;},removeAttribute(k){delete this[k];},addEventListener(k,f){events[k]=f;},emit(k){events[k]?.();},pause(){},load(){},querySelector(){return null;}
 };
}
function fixture(t,{online=true,bytes=new Map(),gate=false,deadline=20000,doc={},geometry=false}={}){
 const root=el('div');root.root=true;
 if(geometry){
  let top=0;const ready=x=>x.classList.contains('photo-inline-ready')||x.children.some(ready);
  root.rowHeight=x=>x.dataset?.messageId?(ready(x)?340:60):24;root.clientHeight=150;
  Object.defineProperties(root,{scrollHeight:{get(){return root.children.reduce((n,x)=>n+root.rowHeight(x),0);}},scrollTop:{get(){return Math.min(top,Math.max(0,root.scrollHeight-root.clientHeight));},set(v){top=Math.max(0,Math.min(Number(v)||0,Math.max(0,root.scrollHeight-root.clientHeight)));}}});
  root.getBoundingClientRect=()=>({top:0,bottom:root.clientHeight});
 }
 let observer,activeRequests=0,maxActive=0;const requests=[],revoked=[],urls=[],blocked=new Map(),nav={onLine:online};let failIds=new Set();
 class Observer{
  constructor(callback){this.callback=callback;this.targets=new Set();observer=this;}
  observe(x){this.targets.add(x);}
  unobserve(x){this.targets.delete(x);}
  disconnect(){this.disconnected=true;this.targets.clear();}
  emit(ids){this.callback([...this.targets].map(target=>({target,isIntersecting:ids.includes(target.inlinePreviewView?.m?.id)})));}
 }
 const fetch=async(path,init)=>{
  const key='fixture-owner',q=new URL(path,'https://fixture.test'),mid=q.searchParams.get('id');assert.equal(init.headers.Authorization,'Bearer '+key);assert.equal(init.cache,'no-store');assert.equal(init.redirect,'error');assert.ok(!path.includes(key));
  requests.push({mid,signal:init.signal});activeRequests++;maxActive=Math.max(maxActive,activeRequests);
  try{if(gate)await new Promise(resolve=>blocked.set(mid,()=>{blocked.delete(mid);resolve();}));if(failIds.has(mid))throw Error('offline');return new Response(bytes.get(mid)||magic);}
  finally{activeRequests--;}
 };
 const URLmock={createObjectURL(blob){urls.push(blob);return 'blob:fixture-'+urls.length;},revokeObjectURL(u){revoked.push(u);}};
 const client=new Function('node','btn','fetch','URL','IntersectionObserver','navigator','key','active','contacts','$','recordIcon','document',code.replace('mediaFetchTimeout=20000','mediaFetchTimeout='+deadline)+renderFixture+';return {renderMediaBubble,resetInlinePreviewObserver,clearInlineRecordedPlayers,inlinePreviewViews,inlinePreviewPlan,inlineAttachmentCache,inlineAttachmentPending,inlinePreviewFailures,retryInlinePreviews,scheduleInlinePreviewDrain,refreshFixtureMessages,ordinaryHistoryOnScroll,ordinaryHistoryOpen,ordinaryHistoryPause,ordinaryHistoryState,ordinaryHistoryMediaChanged,setActive:v=>active=v,setKey:v=>key=v};')(el,(text,onclick,cls)=>Object.assign(el('button',text,cls),{onclick}),fetch,URLmock,Observer,nav,'fixture-owner','fixture-chat',[{id:'fixture-chat',peer:'fixture'}],()=>root,()=>el('svg'),doc);
 const rows=new Map();
 function render(messages){client.resetInlinePreviewObserver(true);root.replaceChildren();rows.clear();for(const m of messages){const bubble=el('div',undefined,'bubble '+m.direction);root.append(bubble);client.renderMediaBubble(bubble,'fixture-chat',m);rows.set(m.id,bubble);}}
 const view=n=>[...client.inlinePreviewViews.values()].find(v=>v.m.id===id(n));
 const emit=(...n)=>observer.emit(n.map(id));const release=n=>blocked.get(id(n))?.();
 t.after(()=>{for(const done of blocked.values())done();client.clearInlineRecordedPlayers();});
 return {client,root,rows,render,emit,view,release,blocked,requests,revoked,urls,nav,failIds,observer:()=>observer,maxActive:()=>maxActive};
}
async function until(predicate,label){for(let i=0;i<120;i++){if(predicate())return;await new Promise(r=>setTimeout(r,10));}assert.fail('Timed out: '+label);}
const requested=h=>h.requests.map(x=>parseInt(x.mid,16));
const cacheIds=h=>[...h.client.inlineAttachmentCache.values()].map(x=>parseInt(x.m.id,16));
test('newest viewport images have two slots and refill automatically; polling replaces pending placeholders without duplicate fetch',async t=>{
 const m=await Promise.all([1,2,3,4,5].map(n=>msg(n))),h=fixture(t,{gate:true});
 h.render(m);h.emit(1,2,3,4,5);await until(()=>h.requests.length===2,'first two');
 assert.deepEqual(requested(h),[5,4]);assert.equal(h.view(3).feedback.textContent,'Фото · Ожидает загрузки');
 const old=h.view(5).target,observer=h.observer();h.render(m);h.emit(1,2,3,4,5);assert.equal(observer.disconnected,true);assert.notEqual(h.view(5).target,old);
 h.release(5);h.release(4);await until(()=>h.requests.length===4,'refill');assert.deepEqual(requested(h),[5,4,3,2]);
 h.release(3);h.release(2);await until(()=>h.requests.length===5,'last refill');h.release(1);
 await until(()=>cacheIds(h).length===5&&h.client.inlineAttachmentPending.size===0,'all cached');
 assert.equal(h.maxActive(),2);for(let n=1;n<=5;n++)assert.equal(h.view(n).placeholder,false);
 const cached=h.view(5).target;cached.children[0].children[0].emit('load');
 for(let i=0;i<4;i++){h.render(m);h.emit(1,2,3,4,5);await new Promise(r=>setTimeout(r,15));assert.equal(h.view(5).target,cached);assert.ok(cached.classList.contains('photo-inline-ready'));}
 assert.deepEqual(requested(h),[5,4,3,2,1]);assert.equal(h.revoked.length,0);
});
test('budget pins newest visible subset and reloads evicted media only after revisiting its viewport',async t=>{
 const m=await Promise.all(Array.from({length:8},(_,i)=>msg(i+1))),h=fixture(t);
 h.render(m);h.emit(1,2,3,4,5,6,7,8);await until(()=>h.client.inlineAttachmentCache.size===6&&h.client.inlineAttachmentPending.size===0,'six cached');
 assert.deepEqual(requested(h),[8,7,6,5,4,3]);assert.equal(h.view(1).feedback.textContent,'Лимит видимых превью. Открой файл.');
 assert.equal(h.view(1).load.hidden,true);await new Promise(r=>setTimeout(r,30));assert.equal(h.requests.length,6);
 h.emit(1,2);await until(()=>cacheIds(h).includes(1)&&cacheIds(h).includes(2),'scroll back');
 assert.equal(h.client.inlineAttachmentCache.size,6);assert.equal(h.revoked.length,2);assert.ok(!cacheIds(h).includes(8));assert.ok(!cacheIds(h).includes(7));
 h.emit(7,8);await until(()=>cacheIds(h).includes(7)&&cacheIds(h).includes(8),'revisit evicted');
 assert.equal(h.requests.length,10);await new Promise(r=>setTimeout(r,40));assert.equal(h.requests.length,10);assert.equal(h.client.inlineAttachmentCache.size,6);
});
// Valid 1200×990 RGB PNG with ~3.4 MiB of deterministic, incompressible synthetic texels.
function crc32(b){let c=-1;for(const x of b){c^=x;for(let i=0;i<8;i++)c=(c>>>1)^((c&1)?0xedb88320:0);}return (c^-1)>>>0;}
function chunk(type,data){const name=Buffer.from(type),head=Buffer.alloc(4),crc=Buffer.alloc(4);head.writeUInt32BE(data.length);crc.writeUInt32BE(crc32(Buffer.concat([name,data])));return Buffer.concat([head,name,data,crc]);}
function pngFixture(){const w=1200,h=990,stride=w*3+1,raw=Buffer.alloc(stride*h);let x=123456789;for(let y=0;y<h;y++){for(let i=1;i<stride;i++){x^=x<<13;x^=x>>>17;x^=x<<5;raw[y*stride+i]=x&255;}}const ihdr=Buffer.alloc(13);ihdr.writeUInt32BE(w);ihdr.writeUInt32BE(h,4);ihdr[8]=8;ihdr[9]=2;const compressed=deflateSync(raw);assert.deepEqual(inflateSync(compressed),raw);return Buffer.concat([magic,chunk('IHDR',ihdr),chunk('IDAT',compressed),chunk('IEND',Buffer.alloc(0))]);}
test('valid 3.4 MiB PNGs obey 16 MiB cache, photo loads automatically and stays edge-to-edge on rerender',async t=>{
 const png=pngFixture();assert.ok(png.length>3.3*1024*1024&&png.length<3.5*1024*1024);
 const m=await Promise.all(Array.from({length:5},(_,i)=>msg(i+1,png))),bytes=new Map(m.map(x=>[x.id,png])),h=fixture(t,{bytes});
 h.render(m);h.emit(1,2,3,4,5);await until(()=>h.client.inlineAttachmentCache.size===4&&h.client.inlineAttachmentPending.size===0,'four large files');
 assert.deepEqual(requested(h),[5,4,3,2]);assert.equal(h.view(1).feedback.textContent,'Лимит видимых превью. Открой файл.');assert.ok([...h.client.inlineAttachmentCache.values()].reduce((n,v)=>n+v.size,0)<=16*1024*1024);
 const latest=h.view(5).target;latest.children[0].children[0].emit('load');assert.ok(latest.classList.contains('photo-inline-ready'));
 h.render(m);h.emit(2,3,4,5);await new Promise(r=>setTimeout(r,40));assert.equal(h.view(5).target,latest);assert.ok(latest.classList.contains('photo-inline-ready'));assert.equal(h.requests.length,4);
 assert.match(css,/\.bubble:has\(>\.photo-inline-ready\)>.media-file-label/);assert.match(css,/\.bubble:has\(>\.photo-inline-pending\)>.media-file-label/);
});
test('offline status and real recovery refill visible work; permanent MIME/integrity failure does not refetch on online or polling',async t=>{
 const good=await msg(1),bad=await msg(2,magic,'image/jpeg'),h=fixture(t,{online:false});
 h.render([good,bad]);h.emit(1,2);await new Promise(r=>setTimeout(r,30));assert.equal(h.requests.length,0);assert.match(h.view(1).feedback.textContent,/Нет связи/);
 h.nav.onLine=true;h.failIds.add(id(1));h.client.retryInlinePreviews();await until(()=>h.client.inlinePreviewFailures.size===2,'both fail');
 assert.equal(h.client.inlinePreviewFailures.get(h.view(2).slot).permanent,true);assert.equal(h.client.inlinePreviewFailures.get(h.view(1).slot).permanent,false);
 h.failIds.clear();h.client.retryInlinePreviews();await until(()=>cacheIds(h).includes(1),'online recovery');assert.deepEqual(requested(h),[2,1,1]);
 h.render([good,bad]);h.emit(1,2);h.client.retryInlinePreviews();await new Promise(r=>setTimeout(r,40));assert.deepEqual(requested(h),[2,1,1]);assert.match(h.view(2).feedback.textContent,/Предпросмотр недоступен/);
});
test('stale in-flight previews abort on chat/owner/logout epoch; old observer cannot refill',async t=>{
 const m=await Promise.all([1,2,3].map(n=>msg(n))),h=fixture(t,{gate:true});h.render(m);h.emit(1,2,3);await until(()=>h.requests.length===2,'pending');
 const oldObserver=h.observer();const snapshot=[...oldObserver.targets];h.client.setActive('other-chat');h.client.setKey('other-owner');h.client.clearInlineRecordedPlayers();
 assert.ok(h.requests.every(x=>x.signal.aborted));h.release(3);h.release(2);
 oldObserver.callback(snapshot.map(target=>({target,isIntersecting:true})));await new Promise(r=>setTimeout(r,40));
 assert.equal(h.requests.length,2);assert.equal(h.urls.length,0);assert.equal(h.client.inlineAttachmentCache.size,0);assert.equal(h.client.inlineAttachmentPending.size,0);assert.equal(h.client.inlinePreviewViews.size,0);
});
test('a newly arriving visible photo takes next freed slot ahead of older queued photos',async t=>{
 const m=await Promise.all([1,2,3,4,5].map(n=>msg(n))),h=fixture(t,{gate:true});
 h.render(m.slice(0,4));h.emit(1,2,3,4);await until(()=>h.requests.length===2,'initial old pending');assert.deepEqual(requested(h),[4,3]);
 h.render(m);h.emit(1,2,3,4,5);h.release(4);await until(()=>h.requests.length===3,'new arrival');assert.deepEqual(requested(h),[4,3,5]);
 h.release(3);h.release(5);await until(()=>h.requests.length===5,'old refill');assert.deepEqual(requested(h),[4,3,5,2,1]);
 h.release(2);h.release(1);await until(()=>h.client.inlineAttachmentCache.size===5&&h.client.inlineAttachmentPending.size===0,'done');
});
test('temporary HTTP/network failure gets one timed retry, then stops instead of reloading on repeated polls',async t=>{
 const m=await msg(1),h=fixture(t);h.failIds.add(id(1));h.render([m]);h.emit(1);
 await until(()=>h.client.inlinePreviewFailures.size===1,'initial network error');assert.equal(h.requests.length,1);
 for(let i=0;i<5;i++){h.render([m]);h.emit(1);await new Promise(r=>setTimeout(r,15));}assert.equal(h.requests.length,1);
 await new Promise(r=>setTimeout(r,2050));await until(()=>[...h.client.inlinePreviewFailures.values()][0]?.attempts===2,'one bounded retry');
 assert.equal(h.requests.length,2);assert.equal(h.view(1).load.hidden,false);
 h.render([m]);h.emit(1);await new Promise(r=>setTimeout(r,35));assert.equal(h.requests.length,2);
 h.failIds.clear();h.view(1).load.onclick();await until(()=>cacheIds(h).includes(1),'explicit retry success');assert.equal(h.requests.length,3);
});

test('polling rebuild keeps provisional visible pins until new observer delivery, even as pending older bytes settle',async t=>{
 const m=await Promise.all(Array.from({length:8},(_,i)=>msg(i+1))),h=fixture(t,{gate:true});
 h.render(m);h.emit(1,2,3,4,5,6);await until(()=>h.requests.length===2,'first pair');
 for(const pair of [[6,5],[4,3],[2,1]]){for(const n of pair)h.release(n);await until(()=>pair.every(n=>cacheIds(h).includes(n)),'pair cached');if(pair[0]>2)await until(()=>h.blocked.size===2,'next pair in flight');}
 assert.equal(h.client.inlineAttachmentCache.size,6);
 h.emit(7,8);await until(()=>h.blocked.size===2,'new pair starts');
 // Viewport returns before the two requests finish, then polling rebuilds the DOM.
 h.emit(1,2,3,4,5,6);h.render(m);
 h.release(7);h.release(8);await until(()=>h.client.inlineAttachmentPending.size===0,'old requests settled');
 assert.deepEqual(cacheIds(h).sort((a,b)=>a-b),[1,2,3,4,5,6]);
 assert.equal(h.requests.length,8);h.emit(1,2,3,4,5,6);await new Promise(r=>setTimeout(r,25));assert.equal(h.requests.length,8);
});

test('combined sync loadMessages rerender preserves visible photo plan while older in-flight preview requests settle',async t=>{
 const m=await Promise.all(Array.from({length:9},(_,i)=>msg(i+1))),h=fixture(t,{gate:true});
 assert.equal(await h.client.refreshFixtureMessages(m.slice(0,8)),true);
 h.emit(1,2,3,4,5,6);await until(()=>h.requests.length===2,'first pair');
 for(const pair of [[6,5],[4,3],[2,1]]){for(const n of pair)h.release(n);await until(()=>pair.every(n=>cacheIds(h).includes(n)),'pair cached');if(pair[0]>2)await until(()=>h.blocked.size===2,'next pair in flight');}
 h.emit(7,8);await until(()=>h.blocked.size===2,'new pair starts');
 h.emit(1,2,3,4,5,6);
 const firstView=h.view(6).target;
 // A changed message list causes the production sync loadMessages to rebuild the DOM.
 assert.equal(await h.client.refreshFixtureMessages(m),true);
 assert.equal(h.view(6).target,firstView);
 h.release(7);h.release(8);await until(()=>h.client.inlineAttachmentPending.size===0,'old requests settle during observer gap');
 assert.deepEqual(cacheIds(h).sort((a,b)=>a-b),[1,2,3,4,5,6]);
 assert.equal(h.requests.length,8);h.emit(1,2,3,4,5,6);await new Promise(r=>setTimeout(r,25));assert.equal(h.requests.length,8);
});

test('abort-ignoring transport cannot monopolize both slots; timeout exposes file fallback and late bytes cannot mount',async t=>{
 const m=await Promise.all([1,2,3,4].map(n=>msg(n))),h=fixture(t,{gate:true,deadline:100});
 h.render(m);h.emit(1,2,3,4);await until(()=>h.requests.length===2,'two blocked newest');
 await until(()=>h.requests.length>=4,'stalled slots independently freed');assert.deepEqual(requested(h).slice(0,4),[4,3,2,1]);
 assert.ok(h.requests.slice(0,2).every(r=>r.signal.aborted));
 assert.equal(h.client.inlinePreviewFailures.get(h.view(4).slot).permanent,false);
 assert.match(h.view(4).feedback.textContent,/Связь прервалась/);
 assert.equal(h.view(4).target.classList.contains('photo-inline-pending'),false);
 // The transport ignored abort and eventually responded. Its timed out result
 // cannot create a URL or displace a legitimate preview.
 h.release(4);h.release(3);await new Promise(r=>setTimeout(r,15));
 assert.equal(h.urls.length,0);assert.equal(h.client.inlineAttachmentCache.size,0);
 h.release(2);h.release(1);await until(()=>cacheIds(h).includes(1)&&cacheIds(h).includes(2),'older photos finish');
 assert.ok(!cacheIds(h).includes(4));assert.ok(!cacheIds(h).includes(3));
 assert.equal(h.client.inlineAttachmentPending.size,0);
});
test('background viewport does not start new preview downloads; foreground schedules pending visible work',async t=>{
 const m=await msg(1),doc={hidden:true},h=fixture(t,{doc});
 h.render([m]);h.emit(1);await new Promise(r=>setTimeout(r,25));assert.equal(h.requests.length,0);
 doc.hidden=false;h.client.scheduleInlinePreviewDrain();await until(()=>cacheIds(h).includes(1),'foreground');
 assert.deepEqual(requested(h),[1]);
 assert.match(app,/window.addEventListener\('pageshow',\(\)=>scheduleInlinePreviewDrain\(\)\)/);
 assert.match(app,/document.addEventListener\('visibilitychange',\(\)=>\{if\(!document.hidden\)scheduleInlinePreviewDrain\(\);\}\)/);
});

test('actual ordinary render stays latest as delayed decoded photos expand; manual scroll up and polling retain history anchor',async t=>{
 const m=await Promise.all([1,2,3,4,5,6,7].map(n=>msg(n))),h=fixture(t,{geometry:true,gate:true});
 assert.equal(await h.client.refreshFixtureMessages(m.slice(0,6)),true);
 const bottom=()=>h.root.scrollHeight-h.root.clientHeight;
 assert.equal(h.root.scrollTop,bottom());
 h.emit(4,5,6);await until(()=>h.blocked.size===2,'initial photos');
 h.release(6);h.release(5);await until(()=>cacheIds(h).includes(6)&&cacheIds(h).includes(5),'mounted');
 h.view(6).target.children[0].children[0].emit('load');assert.equal(h.root.scrollTop,bottom());
 h.view(5).target.children[0].children[0].emit('load');assert.equal(h.root.scrollTop,bottom());
 // A native scrollbar/wheel moves away from latest: future decode and sync do not jump down.
 h.root.scrollTop=30;h.client.ordinaryHistoryOnScroll();assert.equal(h.client.ordinaryHistoryState(h.root).follow,false);
 h.release(4);await until(()=>cacheIds(h).includes(4),'third mounted');h.view(4).target.children[0].children[0].emit('load');
 assert.notEqual(h.root.scrollTop,bottom());const before=h.root.scrollTop;
 assert.equal(await h.client.refreshFixtureMessages(m),true);assert.equal(h.root.scrollTop,before);
 // Explicit open resets bottom-follow; late old contact geometry cannot repin a new session.
 h.client.ordinaryHistoryOpen();await h.client.refreshFixtureMessages(m.slice(0,6));assert.equal(h.root.scrollTop,bottom());
 const old=h.view(5).target;h.client.setActive('other-chat');h.root.scrollTop=0;h.client.ordinaryHistoryMediaChanged('fixture-chat','fixture-owner',old);assert.equal(h.root.scrollTop,0);
});
