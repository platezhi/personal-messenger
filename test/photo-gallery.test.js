import './ui-locale-fixture.js';
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const app=readFileSync(new URL('../public/app.js',import.meta.url),'utf8'),css=readFileSync(new URL('../public/style.css',import.meta.url),'utf8');
const mediaCode=app.slice(app.indexOf('// Media controls:'),app.indexOf("let recordingMode='audio'"));
const modals=app.slice(app.indexOf('// Menu history'),app.indexOf('function sheetCard'));
const png=Uint8Array.from([137,80,78,71,13,10,26,10,3,4,5]);
const jpg=Uint8Array.from([255,216,255,224,4,5]);
const makeMessage=async (bytes,mime='image/png',direction='in',name='secret-filename.png')=>({id:'1'.repeat(32),direction,media:{name,mime,size:bytes.length,digest:Buffer.from(await crypto.subtle.digest('SHA-256',bytes)).toString('hex')}});
function el(tag,text,cl){
 const classes=new Set((cl||'').split(' ').filter(Boolean)),events={},e={tagName:tag.toUpperCase(),children:[],textContent:text||'',attrs:{},dataset:{},hidden:false,parent:null,disabled:false,root:false,
  get className(){return [...classes].join(' ');},get isConnected(){return this.root||!!this.parent?.isConnected;},
  classList:{add(x){classes.add(x);},remove(x){classes.delete(x);},contains:x=>classes.has(x),toggle(x,v=!classes.has(x)){if(v)classes.add(x);else classes.delete(x);return v;}},
  append(...nodes){for(const n of nodes){if(typeof n!=='string'){n.remove();n.parent=this;}this.children.push(n);}},
  remove(){if(this.parent){this.parent.children=this.parent.children.filter(n=>n!==this);this.parent=null;}},
  replaceChildren(...nodes){for(const n of this.children)if(typeof n!=='string')n.parent=null;this.children=[];this.append(...nodes);},
  replaceWith(n){const p=this.parent;if(p){const i=p.children.indexOf(this);this.remove();n.remove();n.parent=p;p.children.splice(i,0,n);}},
  setAttribute(k,v){this.attrs[k]=String(v);},removeAttribute(k){delete this[k];},addEventListener(t,fn){events[t]=fn;},emit(t){events[t]?.();},querySelector(){return null;},
  querySelectorAll(){return [];}, get childNodes(){return this.children;}, pause(){},load(){},click(){this.onclick?.();}
 };return e;
}
function harness({nav={},bytes=png}={}){
 const dialog=el('dialog'),title=el('h2'),body=el('div'),close=el('button'),domBody=el('body'),urls=[],revoked=[],downloads=[],calls=[];
 dialog.root=true;domBody.root=true;dialog.open=false;dialog.append(title,body,close);dialog.showModal=()=>dialog.open=true;dialog.close=()=>dialog.open=false;
 const document={body:domBody,createElementNS:(_,tag)=>el(tag)};
 const URL={createObjectURL(blob){urls.push(blob);return 'blob:verified-'+urls.length;},revokeObjectURL(u){revoked.push(u);}};
 const fetch=async(path,init)=>{calls.push({path,init});return new Response(bytes);};
 const $=id=>({'modal':dialog,'modal-title':title,'modal-body':body,close,'media-upload-draft':null}[id]);
 const node=(tag,text,cl)=>{const n=el(tag,text,cl);if(tag==='a')n.click=()=>downloads.push({href:n.href,name:n.download});return n;};
 const btn=(text,fn,cl)=>Object.assign(node('button',text,cl),{onclick:fn});
 const client=new Function('node','document','URL','navigator','fetch','$','btn','toast','key','active','contacts',modals+mediaCode+`
 return {openMediaMessage,renderMediaBubble,loadInlineAttachment,inlineAttachmentCache,clearInlineRecordedPlayers,closeMediaViewIfOpen,closeModal,modalBack,modal,setActive:v=>active=v,setKey:v=>key=v};`)(node,document,URL,nav,fetch,$,btn,()=>{},'private-owner','fixture',[{id:'fixture',peer:'fixture'}]);
 return {client,dialog,title,body,urls,revoked,downloads,calls};
}
const gallery=h=>h.body.children[0],action=h=>gallery(h).children[1],image=h=>gallery(h).children[0].children[0];
const flush=()=>new Promise(r=>setImmediate(r));

test('verified incoming/outgoing PNG/JPEG enter photo-only gallery, file-only system share is called on click',async()=>{
 for(const [bytes,mime,direction] of [[png,'image/png','in'],[jpg,'image/jpeg','out']]){
  let sharePayload;const h=harness({bytes,nav:{canShare:p=>p.files.length===1,share:p=>{sharePayload=p;return Promise.resolve();}}}),m=await makeMessage(bytes,mime,direction);
  await h.client.openMediaMessage('fixture',m);
  assert.equal(h.title.textContent,'Фото');assert.ok(h.dialog.classList.contains('photo-gallery'));
  assert.equal(image(h).alt,'Фото');assert.equal(gallery(h).children[2].textContent,'Без сквозного шифрования');
  assert.equal(action(h).attrs['aria-label'],'Поделиться фото');assert.equal(sharePayload,undefined);
  action(h).click();assert.deepEqual(Object.keys(sharePayload),['files']);assert.equal(sharePayload.files[0].type,mime);assert.deepEqual(new Uint8Array(await sharePayload.files[0].arrayBuffer()),bytes);
  assert.ok(h.calls.every(x=>!x.path.includes('private-owner')&&x.init.headers.Authorization==='Bearer private-owner'&&x.init.cache==='no-store'));
  gallery(h).children[0].click();assert.ok(h.dialog.classList.contains('gallery-chrome-hidden'));gallery(h).children[0].click();assert.ok(!h.dialog.classList.contains('gallery-chrome-hidden'));
  h.client.modalBack();assert.equal(h.dialog.open,false);assert.deepEqual(h.revoked,['blob:verified-1']);
 }
});
test('canShare false or unavailable selects authorized save; share cancellation does not auto-save',async()=>{
 const m=await makeMessage(png);
 for(const nav of [{},{canShare:()=>false,share(){throw Error('must not share');}},{canShare(){throw Error('unsupported');},share(){throw Error('must not share');}}]){
  const h=harness({nav});await h.client.openMediaMessage('fixture',m);assert.equal(action(h).attrs['aria-label'],'Сохранить фото');
  action(h).click();assert.equal(h.downloads.length,1);assert.match(h.downloads[0].href,/^blob:verified-/);h.client.closeMediaViewIfOpen();h.client.clearInlineRecordedPlayers();assert.equal(h.revoked.length,2);
 }
 const h=harness({nav:{canShare:()=>true,share:()=>Promise.reject(Object.assign(Error('cancel'),{name:'AbortError'}))}});
 await h.client.openMediaMessage('fixture',m);action(h).click();await flush();assert.equal(h.downloads.length,0);assert.equal(action(h).attrs['aria-label'],'Поделиться фото');h.client.closeModal();
});
test('share error requires another explicit save click; a stale action cannot release a photo after change/close',async()=>{
 const h=harness({nav:{canShare:()=>true,share:()=>Promise.reject(Error('no share'))}}),m=await makeMessage(png);
 await h.client.openMediaMessage('fixture',m);const button=action(h);button.click();await flush();
 assert.equal(button.attrs['aria-label'],'Сохранить фото');assert.equal(h.downloads.length,0);assert.equal(gallery(h).children[3].hidden,false);
 h.client.setKey('other');button.click();assert.equal(h.downloads.length,0);h.client.closeMediaViewIfOpen();assert.equal(h.dialog.open,false);
 h.client.setKey('private-owner');await h.client.openMediaMessage('fixture',m);action(h).click();await flush();action(h).click();assert.equal(h.downloads.length,1);h.client.closeModal();h.client.clearInlineRecordedPlayers();
});
test('verified image decode failure and mismatched/unsupported MIME retain named document download and revoke gallery URL',async()=>{
 const m=await makeMessage(png),h=harness();await h.client.openMediaMessage('fixture',m);image(h).emit('error');
 assert.equal(h.title.textContent,'Вложение');assert.match(h.body.children[0].textContent,/secret-filename\.png/);assert.equal(h.revoked.length,1);assert.ok(!h.dialog.classList.contains('photo-gallery'));
 h.body.children[3].click();assert.equal(h.downloads.length,1);h.client.closeModal();h.client.clearInlineRecordedPlayers();
 const wrong=harness({bytes:jpg});await wrong.client.openMediaMessage('fixture',await makeMessage(jpg,'image/png'));
 assert.equal(wrong.title.textContent,'Вложение');assert.match(wrong.body.children[0].textContent,/secret-filename/);
 const invalid=harness({bytes:jpg});await invalid.client.openMediaMessage('fixture',m);assert.equal(invalid.title.textContent,'Вложение');assert.equal(invalid.urls.length,0);assert.match(invalid.body.children[0].textContent,/повреждён|Размер/);
});
test('photo bubble switches on image decode only; error restores old filename and open/save, all aspect ratios use same natural fit',async()=>{
 for(const [direction,w,h] of [['in',1200,500],['out',500,1200],['in',100,3000],['out',3000,100]]){
  const rig=harness(),m=await makeMessage(png,'image/png',direction),entry=await rig.client.loadInlineAttachment('fixture',m),bubble=el('div',undefined,'bubble '+direction);bubble.root=true;rig.client.renderMediaBubble(bubble,'fixture',m);
  assert.equal(bubble.children[0].className,'media-file-label');assert.ok(!entry.node.classList.contains('photo-inline-ready'));entry.media.naturalWidth=w;entry.media.naturalHeight=h;entry.media.emit('load');assert.ok(entry.node.classList.contains('photo-inline-ready'));assert.equal(entry.media.alt,'Фото');
  entry.media.emit('error');assert.ok(!entry.node.classList.contains('photo-inline-ready'));assert.match(bubble.children[0].textContent,/secret-filename/);assert.ok(bubble.children[2].classList.contains('media-open'));rig.client.clearInlineRecordedPlayers();
 }
 assert.match(css,/\.bubble:has\(>\.photo-inline-ready\)\{padding:0;overflow:hidden/);
 assert.match(css,/\.photo-inline-ready \.media-inline-image\{width:100%;height:auto;max-height:none;object-fit:contain/);
 assert.match(css,/\.photo-gallery-image\{[^}]*object-fit:contain/);
 assert.match(css,/\.photo-gallery-stage\{[^}]*touch-action:auto/);
 assert.match(css,/photo-gallery-content\{[^}]*safe-area-inset-top/);
});
