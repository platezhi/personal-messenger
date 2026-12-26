import './ui-locale-fixture.js';
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const app=readFileSync(new URL('../public/app.js',import.meta.url),'utf8');
const css=readFileSync(new URL('../public/style.css',import.meta.url),'utf8');
const source=app.slice(app.indexOf('// Media controls:'),app.indexOf("let recordingMode='audio'"));
const PNG=Uint8Array.from([137,80,78,71,13,10,26,10]),JPEG=Uint8Array.from([255,216,255,224]),MAX=4*1024*1024,PART=512*1024;
const bytes=(n,magic=PNG)=>{const data=new Uint8Array(n);data.set(magic);return data;};
const mid=n=>n.toString(16).padStart(32,'0');
const tick=()=>new Promise(r=>setTimeout(r,0));
function fakeNode(tag,text,cl){
 const names=new Set((cl||'').split(' ').filter(Boolean));
 const e={tagName:tag.toUpperCase(),textContent:text||'',className:cl||'',children:[],attrs:{},dataset:{},isConnected:false,hidden:false,disabled:false,
  classList:{add(...x){for(const n of x)names.add(n);},remove(n){names.delete(n);},toggle(n,on){if(on??!names.has(n))names.add(n);else names.delete(n);},contains:n=>names.has(n)},
  connect(on=true){this.isConnected=on;for(const c of this.children)c.connect?.(on);},
  append(...x){this.children.push(...x);for(const c of x)c.connect?.(this.isConnected);},replaceChildren(...x){for(const c of this.children)c.connect?.(false);this.children=[];this.append(...x);},
  setAttribute(k,v){this.attrs[k]=v;},removeAttribute(k){delete this[k];},addEventListener(name,fn){this['on'+name]=fn;},pause(){},load(){},play(){return Promise.resolve();}
 };return e;
}
function harness({fetch=async()=>{throw Error('unexpected network');},Image=globalThis.Image,document={},check=async()=>false}={}){
 const key='fixture-owner',active='fixture-chat',contacts=[{id:active,peer:'fixture-node',archived:false,e2ee_secure:0},{id:'other',peer:'fixture-other',archived:false,e2ee_secure:0}],revoked=[],urls=[],toasts=[],area=fakeNode('div'),modal=fakeNode('dialog'),title=fakeNode('h2'),calls=[];let serial=0,client;modal.open=false;const form=fakeNode('form'),send=fakeNode('button',undefined,'send'),field=fakeNode('textarea');field.value='';form.connect(true);form.append(area,send,field);form.querySelector=()=>send;const captions=[];form.onsubmit=async e=>{captions.push({text:field.value,caption:e.mediaCaption});};
 const URL={createObjectURL(blob){urls.push(blob);return 'blob:fixture-'+urls.length;},revokeObjectURL:u=>revoked.push(u)};
 const close=()=>{client.closeInlineMediaDraftView();client.cleanupMediaModal();modal.replaceChildren();modal.open=false;};
 const show=(t,...children)=>{client.cleanupMediaModal();modal.open=true;modal.connect(true);title.textContent=t;modal.replaceChildren(...children);};
 const $=id=>id==='composer'?form:id==='message'?field:id==='media-upload-draft'?area:id==='modal'?modal:id==='modal-title'?title:fakeNode('div');
 const names=['key','active','contacts','fetch','node','document','URL','Image','IntersectionObserver','e2eeRequiresProtection','id','$','toast','closeModal','refresh','scrollLatest','btn','recordIcon','modal'];
 const values=[key,active,contacts,async(path,init)=>{calls.push({path,body:typeof init.body==='string'?JSON.parse(init.body):null,signal:init.signal});return fetch(path,init);},fakeNode,document,URL,Image,undefined,check,()=>mid(++serial),$,v=>toasts.push(v),close,async()=>{},()=>{},(txt,fn,cl)=>Object.assign(fakeNode('button',txt,cl),{onclick:fn}),()=>fakeNode('svg'),show];
 client=new Function(...names,source+`\nreturn {showMediaPreview,openMediaUploadDraft,submitInlineMediaDraft,closeInlineMediaDraftView,attemptMediaUploadDraft,cancelMediaUploadDraft,stopMediaDraftAttempt,cleanupMediaModal,clearMediaUploadDrafts,mediaUploadDrafts,mediaObjectUrl,getView:()=>mediaDraftView,setKey:v=>key=v,setActive:v=>active=v,contacts};`)(...values);
 return {client,key,cid:active,contacts,revoked,urls,toasts,modal,calls,close,form,field,send,captions};
}
function responder(path,init){
 if(path==='/api/media-start')return Response.json({partBytes:PART,parts:[],complete:false});
 if(path.startsWith('/api/media-part?'))return Response.json({ok:true});
 if(path==='/api/media-finish')return Response.json({complete:true,delivered:true});
 if(path==='/api/media-cancel')return Response.json({ok:true,complete:false});
 throw Error('unexpected path');
}

test('compact preview opens before hashing/resize/network, contains small metadata, visible E2EE caveat and one circular send',async()=>{
 const h=harness(),f=new File([bytes(900)],'A very long photo name.png',{type:'image/png'});
 await h.client.showMediaPreview(f,h.cid);await tick();
 const v=h.client.getView(),draft=h.client.mediaUploadDrafts.get(h.cid);
 assert.ok(v?.root.isConnected);assert.equal(h.calls.length,0);
 assert.equal(v.fileName.textContent,f.name);assert.match(v.fileSize.textContent,/КБ/);assert.equal(v.warn.textContent,'Без сквозного шифрования');
 assert.equal(v.send,h.send);assert.equal(h.modal.open,false);assert.equal(h.form.dataset.mediaDraft,'true');assert.equal(v.send.attrs['aria-label'],'Отправить вложение');assert.equal(v.send.disabled,false);
 assert.equal(v.preview.tagName,'IMG');assert.ok(v.preview.classList.contains('attachment-preview-media'));
 assert.equal(draft.file,f);assert.equal(draft.prepared,true);
 const url=v.url;h.close();assert.equal(h.client.getView(),null);assert.ok(h.revoked.includes(url));assert.equal(h.client.mediaUploadDrafts.get(h.cid),draft);
 await h.client.openMediaUploadDraft(h.cid);await tick();assert.notEqual(h.client.getView().url,url);
 assert.equal(h.client.mediaUploadDrafts.get(h.cid).messageId,draft.messageId);h.close();
 const rule=css.match(/\.attachment-preview-slot \.attachment-preview-media\{[^}]+\}/)?.[0]||'';
 assert.match(rule,/width:auto;height:auto/);assert.match(rule,/object-fit:contain/);assert.match(rule,/border-radius:15px;background:transparent/);assert.match(css,/\.attachment-inline-content \.attachment-preview-slot \.attachment-preview-media\{width:64px;height:64px/);
 assert.match(css,/attachment-sheet[^{]*\{[^}]*max-height:78vh/);assert.match(css,/--app-vh/);assert.match(css,/safe-area-inset-bottom/);
});
test('a large JPEG is previewed immediately; bounded lazy resize runs only on Send and keeps one encoded file/message ID after failure',async()=>{
 let decodes=0,resizes=0,fail=true;const canvas={width:0,height:0,getContext:()=>({fillRect(){},drawImage(){}}),toBlob(cb,type){resizes++;cb(new Blob([bytes(600,JPEG)],{type}));}};
 class FakeImage{naturalWidth=2000;naturalHeight=4000;decode(){decodes++;return Promise.resolve();}}
 const h=harness({Image:FakeImage,document:{createElement:()=>canvas},fetch:async(path,init)=>path==='/api/media-start'&&fail?Response.json({error:'Лимит временно недоступен'},{status:409}):responder(path,init)});
 const original=new File([bytes(MAX+50,JPEG)],'portrait.jpg',{type:'image/jpeg'});
 await h.client.showMediaPreview(original,h.cid);await tick();const draft=h.client.mediaUploadDrafts.get(h.cid),mid=draft.messageId;
 assert.equal(decodes,0);assert.equal(resizes,0);assert.equal(draft.file,original);assert.equal(draft.prepared,false);assert.match(h.client.getView().fileSize.textContent,/будет уменьшено/);assert.equal(h.client.getView().preview.tagName,'IMG');
 await h.client.attemptMediaUploadDraft(draft);await tick();assert.equal(decodes,1);assert.equal(resizes,1);assert.equal(draft.prepared,true);assert.ok(draft.file.size<=MAX);assert.equal(draft.messageId,mid);assert.match(h.client.getView().progress.textContent,/Лимит временно недоступен/);assert.equal(h.client.getView().send.attrs['aria-label'],'Повторить отправку');
 const prepared=draft.file;fail=false;await h.client.attemptMediaUploadDraft(draft);
 assert.equal(resizes,1);assert.equal(draft.file,prepared);assert.equal(h.client.mediaUploadDrafts.size,0);assert.equal(h.modal.open,false);
 const starts=h.calls.filter(x=>x.path==='/api/media-start');assert.equal(starts.length,2);assert.deepEqual(starts[0].body,starts[1].body);assert.equal(starts[1].body.id,mid);assert.ok(h.calls.some(x=>x.path==='/api/media-finish'));
});
test('stop/close aborts an in-flight part without deleting staging; explicit retry reuses same ID and explicit delete is separate',async()=>{
 let entered,partWait=new Promise(r=>entered=r),hold=true;
 const h=harness({fetch:async(path,init)=>{
  if(path.startsWith('/api/media-part?')&&hold){entered();return new Promise((_,rej)=>init.signal.addEventListener('abort',()=>rej(new Error('aborted')),{once:true}));}
  return responder(path,init);
 }});
 await h.client.showMediaPreview(new File([bytes(PART+12)],'landscape.png',{type:'image/png'}),h.cid);const draft=h.client.mediaUploadDrafts.get(h.cid),id=draft.messageId;
 const pending=h.client.attemptMediaUploadDraft(draft);await partWait;
 assert.equal(h.client.getView().remove.textContent,'Остановить');h.close();await pending;
 assert.equal(h.client.mediaUploadDrafts.get(h.cid),draft);assert.match(draft.error,/остановлена/);assert.ok(!h.calls.some(x=>x.path==='/api/media-cancel'||x.path==='/api/media-finish'));
 assert.equal(h.calls.find(x=>x.path.startsWith('/api/media-part?')).signal.aborted,true);
 hold=false;await h.client.openMediaUploadDraft(h.cid);await h.client.attemptMediaUploadDraft(draft);
 assert.equal(h.client.mediaUploadDrafts.size,0);assert.equal(h.calls.filter(x=>x.path==='/api/media-start').length,2);assert.ok(h.calls.filter(x=>x.path==='/api/media-start').every(x=>x.body.id===id));
 // An unattempted selection deletes locally; no cancellation API needed.
 await h.client.showMediaPreview(new File([bytes(12)],'next.png',{type:'image/png'}),h.cid);
 const next=h.client.mediaUploadDrafts.get(h.cid);await h.client.cancelMediaUploadDraft(next);assert.equal(h.client.mediaUploadDrafts.size,0);assert.ok(!h.calls.some(x=>x.path==='/api/media-cancel'));
});

test('E2EE change, protected reopening and stale session refuse network and never leak old preview URLs into another chat',async()=>{
 const h=harness({fetch:async()=>{throw Error('network forbidden');}});
 await h.client.showMediaPreview(new File([bytes(50)],'private.png',{type:'image/png'}),h.cid);await tick();const draft=h.client.mediaUploadDrafts.get(h.cid),url=h.client.getView().url;
 h.contacts[0].e2ee_secure=1;await h.client.attemptMediaUploadDraft(draft);assert.match(draft.error,/Защищённый чат/);assert.equal(h.calls.length,0);h.close();assert.ok(h.revoked.includes(url));
 await h.client.openMediaUploadDraft(h.cid);assert.equal(h.client.getView().send.disabled,true);assert.equal(h.client.getView().warn.textContent,'Отправка недоступна');assert.match(h.client.getView().slot.children[0].textContent,/Защищённый чат/);
 await h.client.attemptMediaUploadDraft(draft);assert.equal(h.calls.length,0);h.close();
 h.contacts[0].e2ee_secure=0;await h.client.openMediaUploadDraft(h.cid);await tick();const newer=h.client.getView().url;
 h.client.setActive('other');h.close();assert.ok(h.revoked.includes(newer));
 await h.client.openMediaUploadDraft(h.cid);assert.equal(h.client.getView(),null);assert.equal(h.calls.length,0);
 h.client.setKey('other-session');h.client.clearMediaUploadDrafts();assert.equal(h.client.mediaUploadDrafts.size,0);
 assert.ok(app.includes('choice.sessionKey===key&&choice.contact===active'));
});

test('close or switch while preview signature is pending cannot create stale object URL; modal style is reset for ordinary screens',async()=>{
 const h=harness();let finish,started;const begun=new Promise(r=>started=r);const f=new File([bytes(50)],'pending.png',{type:'image/png'});
 // Override just the local sniff to model slow file-provider reads.
 f.slice=()=>({arrayBuffer:()=>{started();return new Promise(r=>finish=r);}});
 await h.client.showMediaPreview(f,h.cid);await begun;h.close();assert.equal(h.urls.length,0);
 finish(bytes(50).buffer);await tick();assert.equal(h.urls.length,0);
 assert.ok(app.includes("classList.toggle('attachment-sheet',attachment)"));
 assert.ok(app.includes("title===uiText('Отправить вложение')||previous===uiText('Отправить вложение')"));
 assert.match(css,/#modal\.detail-sheet\.attachment-sheet::backdrop/);
});

test('closing during large-photo decoding stops lazy preparation and revokes its source, preserving original for retry',async()=>{
 let started,decodeStarted=new Promise(r=>started=r);const canvas={width:0,height:0,getContext:()=>({}),toBlob(){throw Error('must not encode after cancel');}};
 class SlowImage{decode(){started();return new Promise(()=>{});}}
 const h=harness({Image:SlowImage,document:{createElement:()=>canvas},fetch:async()=>{throw Error('network forbidden');}});
 const original=new File([bytes(MAX+10,JPEG)],'large.jpg',{type:'image/jpeg'});await h.client.showMediaPreview(original,h.cid);await tick();
 const draft=h.client.mediaUploadDrafts.get(h.cid),pending=h.client.attemptMediaUploadDraft(draft);await decodeStarted;
 h.close();await pending;
 assert.equal(h.client.mediaUploadDrafts.get(h.cid),draft);assert.equal(draft.file,original);assert.equal(draft.prepared,false);assert.equal(draft.attempted,false);assert.match(draft.error,/остановлена/);
 assert.equal(h.calls.length,0);assert.equal(h.urls.length,2);assert.equal(h.revoked.length,2);assert.equal(canvas.width,1);assert.equal(canvas.height,1);
});

const heifHeader=()=>Uint8Array.from([0,0,0,24,102,116,121,112,104,101,105,99,0,0,0,0,109,105,102,49,105,115,111,109]);
test('pasted HEIC stays in local preview and is checked and converted to JPEG only after explicit Send',async()=>{
 let decodes=0;
 class ImageMock{naturalWidth=256;naturalHeight=256;decode(){decodes++;return Promise.resolve();}}
 const canvas={width:0,height:0,getContext:()=>({fillRect(){},drawImage(){}}),toBlob(cb,type){cb(new Blob([bytes(80,JPEG)],{type}));}};
 const h=harness({Image:ImageMock,document:{createElement:()=>canvas},fetch:responder});
 const original=new File([heifHeader()],'Sticker.heic',{type:'image/heic'});
 await h.client.showMediaPreview(original,h.cid,{pastedImageType:'image/heic'});await tick();const draft=h.client.mediaUploadDrafts.get(h.cid);
 assert.equal(draft.prepared,false);assert.equal(draft.forcePhotoConversion,true);assert.equal(h.calls.length,0);assert.equal(decodes,0);
 assert.equal(h.client.getView().preview.tagName,'IMG');assert.match(h.client.getView().fileSize.textContent,/преобразование в JPG/);
 await h.client.attemptMediaUploadDraft(draft);assert.equal(decodes,1);const start=h.calls.find(c=>c.path==='/api/media-start');assert.equal(start.body.mime,'image/jpeg');assert.equal(start.body.name,'Sticker.jpg');assert.equal(start.body.size,80);assert.equal(h.client.mediaUploadDrafts.size,0);
});
test('invalid clipboard image and unsupported HEIC conversion fail closed without uploading any raw file',async()=>{
 const h=harness();await assert.rejects(h.client.showMediaPreview(new File([bytes(80,JPEG)],'fake.png',{type:'image/png'}),h.cid,{pastedImageType:'image/png'}),/Не удалось распознать изображение/);
 assert.equal(h.calls.length,0);assert.equal(h.client.mediaUploadDrafts.size,0);
 class NoDecode{decode(){return Promise.reject(Error('unsupported'));}}
 const h2=harness({Image:NoDecode,document:{createElement:()=>({})}});
 await h2.client.showMediaPreview(new File([heifHeader()],'sticker.heic',{type:'image/heic'}),h2.cid,{pastedImageType:'image/heic'});
 const draft=h2.client.mediaUploadDrafts.get(h2.cid);await h2.client.attemptMediaUploadDraft(draft);assert.match(draft.error,/Сохрани фото как JPG или PNG/);assert.equal(h2.calls.length,0);assert.equal(h2.client.mediaUploadDrafts.get(h2.cid),draft);
});
test('pasted PNG/JPEG/WebP use the ordinary verified image preview and never upload before explicit Send',async()=>{
 const webp=Uint8Array.from([82,73,70,70,0,0,0,0,87,69,66,80]);
 for(const [type,magic,name] of [['image/png',PNG,'a.png'],['image/jpeg',JPEG,'a.jpg'],['image/webp',webp,'a.webp']]){
  const h=harness();await h.client.showMediaPreview(new File([bytes(40,magic)],name,{type}),h.cid,{pastedImageType:type});await tick();
  assert.equal(h.client.getView().preview.tagName,'IMG');assert.equal(h.client.mediaUploadDrafts.get(h.cid).prepared,true);assert.equal(h.calls.length,0);h.close();
 }
});

test('one explicit composer send uploads first and sends the unchanged caption once; a failed upload keeps it',async()=>{
 let fail=true;const h=harness({fetch:async(path,init)=>path==='/api/media-start'&&fail?Response.json({error:'fixture failure'},{status:409}):responder(path,init)});
 h.field.value='caption';await h.client.showMediaPreview(new File([bytes(50)],'photo.png',{type:'image/png'}),h.cid);assert.equal(h.calls.length,0);
 assert.equal(h.client.submitInlineMediaDraft(),true);for(let i=0;i<50&&h.client.mediaUploadDrafts.get(h.cid)?.attempt;i++)await tick();
 assert.equal(h.captions.length,0);assert.equal(h.field.value,'caption');assert.equal(h.field.readOnly,false);
 fail=false;assert.equal(h.client.submitInlineMediaDraft(),true);for(let i=0;i<50&&!h.captions.length;i++)await tick();
 assert.deepEqual(h.captions,[{text:'caption',caption:true}]);assert.equal(h.client.mediaUploadDrafts.size,0);
 const starts=h.calls.filter(x=>x.path==='/api/media-start');assert.equal(starts.length,2);assert.equal(starts[0].body.id,starts[1].body.id);
});
