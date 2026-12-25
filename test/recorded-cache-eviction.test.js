import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
const app=fs.readFileSync(new URL('../public/app.js',import.meta.url),'utf8');
const take=(a,b)=>app.slice(app.indexOf(a),app.indexOf(b,app.indexOf(a)));
const code=[take('function disposeInlineMedia(','function closeMediaViewIfOpen('),take('function clearInlineRecordedPlayers(','function inlinePlayerFor('),take('function mediaSlot(','async function loadInlineRecorded('),take('async function loadInlineRecorded(','function inlineVisualNode(')].join('\n');
const msg=(n,kind='voice')=>({id:String(n),media:{digest:'digest-'+n,size:4*1024*1024,mime:kind==='voice'?'audio/mp4':'video/mp4',name:kind+'-'+n+'.m4a'}});
function fixture(){
 const fetched=[],revoked=[],urls=[],toasts=[],root={children:[]};let renders=0,hold=null;
 function make(tag,text='',cl=''){return {tag,textContent:text,cl,attrs:{},children:[],isConnected:false,paused:true,disabled:false,src:'',append(...x){this.children.push(...x);},setAttribute(k,v){this.attrs[k]=v;},removeAttribute(k){if(k==='src')this.src='';},load(){},pause(){this.paused=true;},play(){this.paused=false;return Promise.resolve();},replaceWith(next){const i=root.children.indexOf(this);assert.ok(i>=0);this.isConnected=false;next.isConnected=true;root.children[i]=next;}};}
 const ctx=vm.createContext({key:'owner',active:'A',inlineMediaEpoch:0,inlineRecordedPlayers:new Map(),inlineRecordedPending:new Map(),inlineAttachmentPending:new Map(),inlineAttachmentCache:new Map(),inlinePreviewFailures:new Map(),inlineAttachmentBytes:16*1024*1024,AbortController,URL:{createObjectURL:()=>{const u='blob:'+urls.length;urls.push(u);return u;},revokeObjectURL:u=>revoked.push(u)},fetchVerifiedMedia:async(c,m,key,signal)=>{fetched.push([c,m.id,key,signal]);if(hold)await hold;return {blob:{size:m.media.size},mime:m.media.mime};},safeMediaMime:x=>x,node:make,recordIcon:()=>make('svg'),uiText:x=>x,resetInlinePreviewObserver(){},clearMediaDownloads(){},renderMessages(){renders++;},toast:t=>toasts.push(t),inlinePlayerFor:(kind,url)=>{const media=make(kind==='voice'?'audio':'video');media.src=url;return {node:media,media,url};}});
 vm.runInContext(code,ctx);
 const triggers=n=>{const t=ctx.recordedPlayTrigger('A',msg(n,n%2?'voice':'circle'),n%2?'voice':'circle');t.isConnected=true;root.children.push(t);return t;};
 return {ctx,root,triggers,fetched,revoked,urls,toasts,renders:()=>renders,hold:p=>hold=p};
}
test('exact 5×4MiB cache eviction restores explicit same-message trigger and reloads only on click',async()=>{
 const f=fixture();
 for(let i=1;i<=5;i++){const trigger=f.triggers(i);await trigger.onclick();}
 assert.equal(f.ctx.inlineRecordedPlayers.size,4);assert.equal(f.fetched.length,5);assert.deepEqual(f.revoked,['blob:0']);
 const oldest=f.root.children[0];assert.equal(oldest.tag,'button');assert.equal(oldest.attrs['aria-label'],'Воспроизвести голосовое');assert.equal(oldest.children[1].textContent,'Голосовое');
 await oldest.onclick();assert.equal(f.fetched.length,6);assert.deepEqual(f.fetched.at(-1).slice(0,3),['A','1','owner']);assert.equal(f.root.children[0].tag,'audio');assert.equal(f.root.children[0].src,'blob:5');assert.equal(f.root.children[1].tag,'button');assert.equal(f.root.children[1].attrs['aria-label'],'Воспроизвести видеокружок');
 assert.equal(f.ctx.inlineRecordedPlayers.size,4);assert.equal(new Set(f.revoked).size,f.revoked.length);
});
test('paused old player is evicted in preference to playing old player; no background download',async()=>{
 const f=fixture();for(let i=1;i<=4;i++)await f.triggers(i).onclick();f.root.children[1].pause();await f.triggers(5).onclick();
 assert.equal(f.root.children[0].tag,'audio');assert.equal(f.root.children[0].paused,false);assert.equal(f.root.children[1].tag,'button');assert.deepEqual(f.revoked,['blob:1']);assert.equal(f.fetched.length,5);
});
test('session switch aborts old recorded fetch and evicted trigger never loads another chat or owner',async()=>{
 const f=fixture();for(let i=1;i<=5;i++)await f.triggers(i).onclick();const old=f.root.children[0];let resolve;f.hold(new Promise(r=>resolve=r));const pending=old.onclick();await new Promise(r=>setImmediate(r));assert.equal(f.fetched.length,6);
 f.ctx.clearInlineRecordedPlayers();f.ctx.key='another';f.ctx.active='B';resolve();await pending;assert.equal(f.ctx.inlineRecordedPlayers.size,0);assert.equal(f.toasts.length,0);await old.onclick();assert.equal(f.fetched.length,6);assert.equal(new Set(f.revoked).size,f.revoked.length);assert.equal(f.urls.length,f.revoked.length);
});
test('late playback continuation will not mount a player revoked before it reaches DOM',async()=>{
 const f=fixture(),original=f.ctx.loadInlineRecorded;let release,ready;
 const gate=new Promise(r=>release=r),started=new Promise(r=>ready=r);
 f.ctx.loadInlineRecorded=async(...args)=>{const v=await original(...args);if(args[1].id==='1'){ready();await gate;}return v;};
 const old=f.triggers(1),pending=old.onclick();await started;
 for(let i=2;i<=5;i++)await f.triggers(i).onclick();assert.equal(f.revoked[0],'blob:0');
 release();await pending;assert.equal(f.root.children[0],old);assert.equal(old.disabled,false);assert.equal(f.fetched.length,5);
});
test('renderMedia uses the same explicit recorded play builder; no protocol or gate change',()=>{
 assert.match(app,/item.append\(cached\?cached.node:recordedPlayTrigger\(contact,m,kind\)\)/);
 assert.match(app,/removed\.node\.replaceWith\(recordedPlayTrigger\(removed.contact,removed.m,removed.kind\)\)/);
});
