import './ui-locale-fixture.js';
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const app=readFileSync(new URL('../public/app.js',import.meta.url),'utf8');
const html=readFileSync(new URL('../public/index.html',import.meta.url),'utf8');
const css=readFileSync(new URL('../public/style.css',import.meta.url),'utf8');
const source=app.slice(app.indexOf("let recordingMode='audio'"),app.indexOf("$('modal').addEventListener('cancel'"));
const max=4*1024*1024;
const settle=()=>new Promise(resolve=>setImmediate(resolve));
// Synthetic bytes only: exercise container/state handling, not real recorded audio or video.
const chunk=(type='audio/mp4',size=24,brand='isom')=>{const b=new Uint8Array(size);if(size>=24){new DataView(b.buffer).setUint32(0,24);b.set(new TextEncoder().encode('ftyp'+brand),4);b.set(new TextEncoder().encode('mp42'),16);}return new Blob([b],{type});};
const actualMime=new Function('safeMediaMime',app.slice(app.indexOf('function mediaActualMime'),app.indexOf('function validMediaDescriptor'))+'\nreturn mediaActualMime;')(x=>String(x||'').split(';')[0]);
function fixture(opts={}){
 let time=1000,next=1,amplitude=0,rec=null,wave=[],mediaCalls=[],uploadCalls=[],cancelCalls=[],toasts=[],tracks=[],urls=new Set(),revoked=[],contexts=[],elements=new Map(),previewCleanup=[],pagehideListeners=[],visibilityListeners=[],timers=new Map(),frames=new Map();
 const classes=()=>{const set=new Set();return {add:(...xs)=>xs.forEach(x=>set.add(x)),remove:(...xs)=>xs.forEach(x=>set.delete(x)),contains:x=>set.has(x)};};
 class Element{
  constructor(tag='div'){this.tag=tag;this.hidden=false;this.classList=classes();this.children=[];this.listeners=new Map();this.attrs={};this.dataset={};this.style={};this.width=160;this.height=36;this.videoWidth=480;this.videoHeight=480;}
  addEventListener(name,fn){this.listeners.set(name,fn);}
  emit(name,event={isTrusted:true,detail:0}){this.listeners.get(name)?.(event);}
  setAttribute(k,v){this.attrs[k]=v;}
  removeAttribute(k){delete this.attrs[k];if(k==='src')this.src='';}
  replaceChildren(...children){this.children=children;}
  append(...children){this.children.push(...children);}
  remove(){this.removed=true;} click(){this.clicked=true;}
  querySelector(){return this.send??=new Element('button');}
  canPlayType(){return opts.playable===false?'':'maybe';}
  load(){} pause(){this.paused=true;} play(){return Promise.resolve();}
  getContext(){return {clearRect(){},fillRect:(...args)=>wave.push(args),save(){},restore(){},beginPath(){},arc(){},clip(){},translate(){},scale(){},drawImage(){}};}
  captureStream(){return stream([track('canvas')]);}
 }
 function track(kind){const t={kind,stops:0,stop(){this.stops++;},addEventListener(type,fn){if(type==='ended')this.end=fn;}};tracks.push(t);return t;}
 function stream(ts){return {getTracks:()=>ts,getAudioTracks:()=>ts.filter(t=>t.kind==='audio'),addTrack:t=>ts.push(t)};}
 const $=id=>{if(!elements.has(id))elements.set(id,new Element(id));return elements.get(id);};
 const makeNode=(tag,text,cl)=>{const el=new Element(tag);el.textContent=text;el.className=cl;return el;};
 class MR{
  static isTypeSupported(){return true;}
  constructor(s,opt){this.stream=s;this.mimeType=opt?.mimeType||'audio/mp4';this.state='inactive';this.requested=0;rec=this;}
  start(){this.state='recording';}
  pause(){this.state='paused';}
  resume(){this.state='recording';}
  requestData(){this.requested++;}
  stop(){this.state='inactive';this.stopCalled=true;}
  emit(b){this.ondataavailable?.({data:b});}
  completed(b){if(b)this.emit(b);this.onstop?.();}
 }
 class AC{
  constructor(){this.state='suspended';contexts.push(this);}
  resume(){this.state='running';return Promise.resolve();}
  close(){this.state='closed';return Promise.resolve();}
  createMediaStreamSource(){return {connect(){},disconnect(){}};}
  createAnalyser(){return {fftSize:1024,getByteTimeDomainData(buf){buf.fill(128+amplitude);},disconnect(){}};}
 }
 const doc={hidden:false,getSelection:()=>opts.selection,createElementNS:()=>new Element('svg'),body:new Element('body'),addEventListener:(e,f)=>{if(e==='visibilitychange')visibilityListeners.push(f);elements.set('doc:'+e,f);}};
 const win={MediaRecorder:MR,AudioContext:opts.analyser===false?undefined:AC,addEventListener:(e,f)=>{if(e==='pagehide')pagehideListeners.push(f);elements.set('window:'+e,f);}};
 const nav={mediaDevices:{getUserMedia(constraints){mediaCalls.push(constraints);if(opts.permissionError)return Promise.reject(opts.permissionError);const raw=stream([track('audio'),...(constraints.video?[track('video')]:[])]);return opts.permission?opts.permission.then(()=>raw):Promise.resolve(raw);}}};
 const local={getItem(){return null;},setItem(){}};
 const url={createObjectURL(){const u='blob:mock-'+next++;urls.add(u);return u;},revokeObjectURL(u){urls.delete(u);revoked.push(u);}};
 const setTimer=(fn,ms)=>{const id=next++;timers.set(id,{fn,at:time+ms,interval:false});return id;};
 const clearTimer=id=>timers.delete(id);
 const setIntervalMock=(fn,ms)=>{const id=next++;timers.set(id,{fn,at:time+ms,interval:true,ms});return id;};
 const requestFrame=fn=>{const id=next++;frames.set(id,fn);return id;};
 const cancelFrame=id=>frames.delete(id);
 const check=()=>opts.allowed?opts.allowed:Promise.resolve();
 async function send(file,contact,progress,id){uploadCalls.push({file,contact,id});progress.textContent='Загружено';if(opts.failUploads&&uploadCalls.length<=opts.failUploads)throw opts.uploadError||Error('Сеть недоступна');}
 const session=new Function('$','node','btn','toast','window','document','navigator','MediaRecorder','localStorage','URL','setTimeout','clearTimeout','setInterval','clearInterval','requestAnimationFrame','cancelAnimationFrame','Date','key','active','contacts','mediaUploadBusy','checkMediaAllowed','sendMediaFile','mediaDownload','mediaSize','safeMediaMime','mediaActualMime','mediaMax','id','mediaJson','clearInlineRecordedPlayers','mediaChosenContact','closeMediaViewIfOpen','mediaUploadDrafts','stopMediaDraftAttempt',source+'\nreturn {beginInlineRecording,finishInlineRecording,toggleRecordPause,sendInlineRecorded,discardRecordDraft,saveRecordDraft,cancelInlineRecording,resetRecordingOwnerSession,recordDrafts,record:()=>inlineRecord,upload:()=>recordUpload,switchChat(next){cancelInlineRecording();active=next;renderRecordDraft();},active:()=>active};')(
 $,makeNode,(label,fn)=>Object.assign(makeNode('button',label),{onclick:fn}),text=>toasts.push(text),win,doc,nav,MR,local,url,setTimer,clearTimer,setIntervalMock,clearTimer,requestFrame,cancelFrame,{now:()=>time},'owner','a',[{id:'a',peer:'https://a.workers.dev',e2ee_secure:false},{id:'b',peer:'https://b.workers.dev'}],false,check,send,()=>{},n=>String(n),x=>String(x||'').split(';')[0],actualMime,max,()=>String(next++),async(path,data,sessionKey)=>{assert.equal(sessionKey,'owner');cancelCalls.push({path,data});if(opts.failCancelOnce&&cancelCalls.length===1)throw Error('Связь прервалась');return {ok:true,complete:!!opts.cancelComplete};},()=>{}, {contact:'a'},()=>previewCleanup.push('closed'),new Map([['a',{id:'attachment'}]]),draft=>previewCleanup.push(draft.id));
 function advance(ms){time+=ms;for(const [id,t] of [...timers])if(t.at<=time){if(t.interval)t.at=time+t.ms;else timers.delete(id);t.fn();}}
 function frame(level){amplitude=level;wave.length=0;for(const [id,fn] of [...frames]){frames.delete(id);fn();}return wave.slice();}
 return {$,session,mediaCalls,uploadCalls,cancelCalls,tracks,urls,revoked,contexts,toasts,advance,frame,rec:()=>rec,click:id=>$(id).emit('click'),switchMode:()=> $('voice-record').emit('keydown',{isTrusted:true,key:'Enter',shiftKey:true,repeat:false,preventDefault(){}}),previewCleanup,lateSelection:()=>elements.get('doc:selectionchange')?.(),pagehide:()=>pagehideListeners.forEach(fn=>fn()),blur:()=>elements.get('window:blur')?.(),hide:()=>{doc.hidden=true;visibilityListeners.forEach(fn=>fn());}};
}
test('native recording UI has independent accessible buttons and responsive inline waveform',()=>{
 for(const id of ['record-timer','record-wave','record-delete','record-pause','record-send','voice-record','record-pause-preview'])assert.match(html,new RegExp('id="'+id+'"'));
 for(const id of ['record-delete','record-pause','record-send','voice-record'])assert.match(html,new RegExp('id="'+id+'" type="button"[^>]*aria-label='));
 assert.match(css,/\.record-line\{display:flex/);assert.match(css,/#composer\.recording #record-status\{display:grid/);
 assert.doesNotMatch(html,/id="record-mode"/);assert.match(source,/pointerup/);assert.doesNotMatch(source,/setTimeout\(\(\)=>void beginInlineRecording/);
});
test('permission starts in native click before awaited protection check; cancellation closes late stream and analyser',async()=>{
 let allow,permission;const f=fixture({allowed:new Promise(r=>allow=r),permission:new Promise(r=>permission=r)});
 f.click('voice-record');assert.equal(f.mediaCalls.length,1);assert.equal(f.rec(),null);
 f.click('record-delete');permission();allow();await settle();
 assert.equal(f.session.record(),null);assert.ok(f.tracks.every(x=>x.stops===1));assert.equal(f.contexts[0].state,'closed');assert.equal(f.uploadCalls.length,0);
 const denied=fixture({allowed:Promise.reject(Error('Защищённый чат'))});denied.click('voice-record');await settle();
 assert.equal(denied.rec(),null);assert.ok(denied.tracks.every(x=>x.stops===1));assert.equal(denied.contexts[0].state,'closed');
});
test('real analyser amplitudes alter waveform; pausing keeps time stable, previews, resumes and never sends',async()=>{
 const f=fixture();f.click('voice-record');await settle();
 const silent=f.frame(0),loud=f.frame(50);assert.equal(silent.length,26);assert.ok(loud[0][3]>silent[0][3]);
 f.advance(1300);f.click('record-pause');assert.equal(f.rec().state,'paused');assert.equal(f.rec().requested,1);assert.equal(f.$('record-timer').textContent,'0:01,30');
 f.rec().emit(chunk());await settle();const media=f.$('record-pause-preview').children.at(-1);media.emit('canplay');assert.equal(media.hidden,false);
 f.advance(8000);assert.equal(f.$('record-timer').textContent,'0:01,30');assert.equal(f.uploadCalls.length,0);assert.equal(f.urls.size,1);
 f.click('record-pause');assert.equal(f.rec().state,'recording');assert.equal(f.urls.size,0);f.advance(1100);assert.equal(f.$('record-timer').textContent,'0:02,40');
 f.click('record-send');assert.equal(f.rec().stopCalled,true);assert.equal(f.uploadCalls.length,0);
 f.rec().emit(chunk());assert.equal(f.uploadCalls.length,0);f.rec().completed();await settle();
 assert.equal(f.uploadCalls.length,1);assert.equal(f.uploadCalls[0].file.size,48);assert.equal(f.uploadCalls[0].file.type,'audio/mp4');assert.ok(f.tracks.every(t=>t.stops===1));assert.equal(f.contexts[0].state,'closed');
});
test('unsupported partial playback shows honest fallback; sending from pause waits for final data',async()=>{
 const f=fixture({playable:false,analyser:false});f.click('voice-record');await settle();
 assert.equal(f.$('record-wave-fallback').hidden,false);f.click('record-pause');f.rec().emit(chunk());await settle();
 assert.match(f.$('record-pause-preview').children[0].textContent,/недоступен/);
 assert.equal(f.uploadCalls.length,0);f.click('record-send');assert.equal(f.uploadCalls.length,0);f.rec().completed(chunk());await settle();
 assert.equal(f.uploadCalls.length,1);
});
test('upload failure retains identical stable draft; explicit retry and discard behavior',async()=>{
 const f=fixture({failUploads:2});f.click('voice-record');await settle();f.click('record-send');f.rec().completed(chunk());await settle();
 const d=f.session.recordDrafts.get('a');assert.ok(d);assert.match(d.error,/Сеть/);assert.equal(f.cancelCalls.length,0);assert.equal(f.uploadCalls[0].id,d.messageId);
 await f.session.sendInlineRecorded(d.file,'a','owner',d.messageId);assert.equal(f.uploadCalls.length,2);assert.equal(f.uploadCalls[1].file,d.file);assert.equal(f.uploadCalls[1].id,d.messageId);
 await f.session.discardRecordDraft(f.session.recordDrafts.get('a'));assert.equal(f.session.recordDrafts.size,0);assert.deepEqual(f.cancelCalls,[{path:'media-cancel',data:{contact:'a',id:d.messageId}}]);assert.equal(f.urls.size,0);
});
test('duration limit stops into draft, never auto-sends; byte overflow never uploads a truncated file',async()=>{
 const f=fixture();f.click('voice-record');await settle();f.rec().emit(chunk());f.advance(120000);assert.equal(f.rec().stopCalled,true);f.rec().completed(chunk());await settle();
 assert.equal(f.uploadCalls.length,0);assert.ok(f.session.recordDrafts.has('a'));assert.match(f.session.recordDrafts.get('a').error,/предел времени/);
 const o=fixture();o.click('voice-record');await settle();o.rec().emit(chunk('audio/mp4',max+1));assert.equal(o.rec().stopCalled,true);o.rec().completed();await settle();assert.equal(o.uploadCalls.length,0);assert.equal(o.session.recordDrafts.size,0);assert.match(o.toasts.at(-1),/4 МБ/);
});
test('delete, switching chat and logout release microphone, context and preview without sending; video keeps real codec choice',async()=>{
 const f=fixture();f.switchMode();f.click('voice-record');await settle();
 assert.ok(f.mediaCalls[0].video);assert.equal(f.rec().mimeType,'video/mp4');f.click('record-pause');f.rec().emit(chunk('video/mp4'));await settle();
 assert.equal(f.urls.size,1);f.session.switchChat('b');assert.equal(f.urls.size,0);assert.ok(f.tracks.every(t=>t.stops===1));assert.equal(f.contexts[0].state,'closed');f.rec().completed();await settle();assert.equal(f.uploadCalls.length,0);
 f.click('voice-record');await settle();f.click('record-send');f.rec().completed(chunk('video/mp4'));await settle();assert.equal(f.uploadCalls[0].file.type,'video/mp4');assert.match(f.uploadCalls[0].file.name,/^circle-/);
 f.click('voice-record');await settle();f.session.resetRecordingOwnerSession();f.rec().completed();await settle();assert.equal(f.uploadCalls.length,1);assert.equal(f.session.recordDrafts.size,0);
});

test('paused unplayable container can finish into a local draft, and unknown final MIME is kept only for download',async()=>{
 const f=fixture({playable:false});f.click('voice-record');await settle();f.click('record-pause');f.rec().emit(chunk());await settle();
 const finishButton=f.$('record-pause-preview').children.find(x=>x.tag==='button');assert.ok(finishButton);finishButton.onclick();f.rec().completed(chunk());await settle();
 assert.equal(f.uploadCalls.length,0);assert.equal(f.session.recordDrafts.get('a').file.size,48);
 const unknown=fixture();unknown.click('voice-record');await settle();unknown.rec().mimeType='';unknown.click('record-send');unknown.rec().completed(new Blob(['unknown']));await settle();
 const draft=unknown.session.recordDrafts.get('a');assert.ok(draft.unsupported);assert.equal(draft.file.type,'application/octet-stream');assert.equal(unknown.uploadCalls.length,0);
 unknown.session.saveRecordDraft(draft);assert.equal(unknown.urls.size,1);unknown.session.switchChat('b');assert.equal(unknown.urls.size,0);
});

test('1.9.6 settled cancellation retains stable recording draft when cancellation fails and never retracts completed media',async()=>{
 const f=fixture({failUploads:1,failCancelOnce:true,cancelComplete:true});f.click('voice-record');await settle();f.click('record-send');f.rec().completed(chunk());await settle();
 const draft=f.session.recordDrafts.get('a');await assert.rejects(f.session.discardRecordDraft(draft),/Связь прервалась/);
 assert.equal(f.session.recordDrafts.get('a'),draft);assert.equal(f.uploadCalls.length,1);
 await f.session.discardRecordDraft(draft);assert.equal(f.session.recordDrafts.size,0);assert.equal(f.cancelCalls.length,2);assert.deepEqual(f.cancelCalls[0],f.cancelCalls[1]);assert.match(f.toasts.at(-1),/останется в чате/);
});
test('recording reuses 1.9.6 media-byte validation: false MP4 declaration and HEIF container cannot be sent as audio or video',async()=>{
 const f=fixture();f.switchMode();f.click('voice-record');await settle();f.click('record-send');f.rec().completed(chunk('video/mp4',24,'heic'));await settle();
 assert.equal(f.uploadCalls.length,0);assert.ok(f.session.recordDrafts.get('a').unsupported);
 const g=fixture();g.click('voice-record');await settle();g.click('record-send');g.rec().completed(new Blob(['fake bytes'],{type:'audio/mp4'}));await settle();
 assert.equal(g.uploadCalls.length,0);assert.equal(g.session.recordDrafts.get('a').file.type,'application/octet-stream');
});

test('integrated pagehide runs both recording and attachment-preview cleanup listeners',async()=>{
 const h=fixture();await h.session.beginInlineRecording();
 assert.equal(h.rec().state,'recording');h.pagehide();
 assert.equal(h.session.record(),null);
 assert.ok(h.tracks.every(t=>t.stops>0));assert.ok(h.contexts.every(c=>c.state==='closed'));
 assert.deepEqual(h.previewCleanup,['closed','attachment']);assert.equal(h.uploadCalls.length,0);
});

test('combined production lifecycle keeps both independent draft families wired',()=>{
 const removal=app.slice(app.indexOf('function confirmRemoveContact'),app.indexOf('function callDialog'));
 assert.match(removal,/removeRecordContact\(c\.id\);discardMediaUploadDraft\(c\.id\)/);
 const login=app.slice(app.indexOf('async function login('),app.indexOf("$('login-form')"));
 assert.equal((login.match(/resetRecordingOwnerSession\(\)/g)||[]).length,2);
 assert.equal((login.match(/clearMediaUploadDrafts\(\)/g)||[]).length,2);
 const refresh=app.slice(app.indexOf('async function refresh(force=true){'),app.indexOf('async function pasteInvitation'));
 assert.match(refresh,/recordDrafts\.keys\(\)[\s\S]*removeRecordContact\(cid\)[\s\S]*mediaUploadDrafts\.keys\(\)[\s\S]*discardMediaUploadDraft\(cid\)/);
 assert.match(refresh,/chatTag\(prior\)!==chatTag\(c\).*cancelInlineRecording\(\);closeMediaViewIfOpen\(\);clearInlineRecordedPlayers\(\)/);
 assert.match(app,/mediaChosenContact=null;cancelInlineRecording\(\);closeMediaViewIfOpen\(\);clearInlineRecordedPlayers\(\)/);
 assert.match(app,/resetCalls\(\);resetRecordingOwnerSession\(\);cleanupMediaModal\(\).*clearMediaUploadDrafts\(\)/);
 assert.match(app,/sendMediaFile\(file,contact,progress,messageId\)/);
});

test('single record control: short release toggles without permission, long release starts selected camera even with no click',async()=>{
 const f=fixture(),b=f.$('voice-record'),p={isTrusted:true,isPrimary:true,button:0,pointerId:7,clientX:10,clientY:10};
 b.emit('pointerdown',p);f.advance(100);b.emit('pointerup',p);assert.equal(b.dataset.recordGlyph,'video');b.emit('click',{isTrusted:true,detail:1});assert.equal(b.dataset.recordGlyph,'video');assert.equal(f.mediaCalls.length,0);
 b.emit('pointerdown',p);f.advance(500);assert.equal(b.dataset.recordHold,'armed');assert.equal(f.mediaCalls.length,0);
 b.emit('pointerup',p);b.emit('lostpointercapture',p);assert.equal(b.dataset.recordHold,undefined);assert.equal(f.mediaCalls.length,1);
 b.emit('click',{isTrusted:true,detail:1});assert.equal(f.mediaCalls.length,1);assert.ok(f.mediaCalls[0].video);await settle();
 assert.equal(f.uploadCalls.length,0);f.click('record-delete');await settle();assert.ok(f.tracks.every(t=>t.stops===1));
});
test('pointer movement, cancellation, capture loss, untrusted click and chat switch never start or toggle',()=>{
 const f=fixture(),b=f.$('voice-record'),p={isTrusted:true,isPrimary:true,button:0,pointerId:7,clientX:10,clientY:10};
 for(const cancel of ['pointermove','pointercancel','lostpointercapture']){
  b.emit('pointerdown',p);f.advance(500);b.emit(cancel,{...p,clientX:40});b.emit('pointerup',p);b.emit('click',{isTrusted:true,detail:1});b.emit('click',{isTrusted:true,detail:0,pointerType:'touch'});b.emit('click',{isTrusted:true,detail:0});assert.equal(b.dataset.recordGlyph,'audio');assert.equal(f.mediaCalls.length,0);
 }
 b.emit('pointerdown',p);f.advance(500);f.session.switchChat('b');b.emit('pointerup',p);b.emit('click',{isTrusted:true,detail:1});assert.equal(f.mediaCalls.length,0);
 b.emit('click',{isTrusted:false,detail:0});assert.equal(f.mediaCalls.length,0);
 f.switchMode();assert.equal(b.dataset.recordGlyph,'video');assert.equal(f.mediaCalls.length,0);
 b.emit('keydown',{isTrusted:true,key:'Enter',shiftKey:false,repeat:false});b.emit('click',{isTrusted:true,detail:0});assert.equal(f.mediaCalls.length,1);f.click('record-delete');
});

test('iPhone-style trust pointer release without synthetic click starts microphone, and existing explicit send completes verified media',async()=>{
 const f=fixture(),b=f.$('voice-record'),touch={isTrusted:true,isPrimary:true,button:0,pointerType:'touch',pointerId:8,clientX:12,clientY:12};
 b.emit('pointerdown',touch);f.advance(600);assert.equal(f.mediaCalls.length,0);
 b.emit('contextmenu',{isTrusted:true,preventDefault(){}});b.emit('pointerup',touch);assert.deepEqual(f.mediaCalls,[{audio:true}]);
 await settle();assert.equal(f.rec().state,'recording');f.rec().emit(chunk('audio/mp4'));f.click('record-send');f.rec().completed(chunk('audio/mp4'));await settle();
 assert.equal(f.uploadCalls.length,1);assert.equal(f.uploadCalls[0].file.type,'audio/mp4');assert.ok(f.tracks.every(x=>x.stops===1));
 b.emit('click',{isTrusted:true,detail:0,pointerType:'touch'});b.emit('click',{isTrusted:true,detail:0});assert.equal(f.mediaCalls.length,1);
});
test('iPhone-style camera release without click opens video, finalizes and uploads a verified circle',async()=>{
 const f=fixture(),b=f.$('voice-record'),touch={isTrusted:true,isPrimary:true,button:0,pointerType:'touch',pointerId:8,clientX:12,clientY:12};
 b.emit('pointerdown',touch);f.advance(100);b.emit('pointerup',touch);assert.equal(b.dataset.recordGlyph,'video');assert.equal(f.mediaCalls.length,0);
 b.emit('pointerdown',touch);f.advance(600);b.emit('pointerup',touch);assert.ok(f.mediaCalls[0].video);await settle();
 assert.equal(f.rec().state,'recording');f.rec().emit(chunk('video/mp4'));f.click('record-send');f.rec().completed(chunk('video/mp4'));await settle();
 assert.equal(f.uploadCalls.length,1);assert.equal(f.uploadCalls[0].file.type,'video/mp4');assert.match(f.uploadCalls[0].file.name,/^circle-/);assert.ok(f.tracks.every(x=>x.stops>=1));
});

test('press canceled by blur, pagehide or hidden-tab transition cannot request capture on late release',()=>{
 const touch={isTrusted:true,isPrimary:true,button:0,pointerType:'touch',pointerId:8,clientX:12,clientY:12};
 for(const cancel of ['blur','pagehide','hide']){
  const f=fixture(),b=f.$('voice-record');f.advance(900);f[cancel]();assert.equal(f.mediaCalls.length,0);
  if(cancel==='hide')continue;
  const g=fixture(),c=g.$('voice-record');c.emit('pointerdown',touch);g.advance(600);g[cancel]();c.emit('pointerup',touch);c.emit('click',{isTrusted:true,detail:0});assert.equal(g.mediaCalls.length,0);
 }
 const f=fixture(),b=f.$('voice-record');b.emit('pointerdown',touch);f.advance(600);f.hide();b.emit('pointerup',touch);b.emit('click',{isTrusted:true,detail:1});assert.equal(f.mediaCalls.length,0);
});

test('record long-touch selection is scoped to its controls and never clears message/editor selection',async()=>{
 const body={},button={contains:n=>n===b},status={contains:n=>n===t},b={},t={},message={},editor={};let clears=0;
 const selection={rangeCount:1,isCollapsed:false,anchorNode:b,focusNode:t,removeAllRanges(){clears++;}};
 const helper=new Function('document',app.slice(app.indexOf('function clearRecordSelection'),app.indexOf('function paintRecordMode'))+'\nreturn {clearRecordSelection,guardRecordSelection};')({getSelection:()=>selection});
 helper.clearRecordSelection([button,status]);assert.equal(clears,1);
 for(const [a,z] of [[message,message],[editor,editor],[message,t],[body,body]]){selection.anchorNode=a;selection.focusNode=z;helper.clearRecordSelection([button,status]);assert.equal(clears,1);}
 selection.anchorNode=selection.focusNode=t;selection.isCollapsed=true;helper.clearRecordSelection([status]);assert.equal(clears,1);
 selection.isCollapsed=false;const events={};status.addEventListener=(k,fn)=>{events[k]=fn;};helper.guardRecordSelection(status);
 let prevented=0;events.selectstart({preventDefault(){prevented++;}});events.contextmenu({preventDefault(){prevented++;}});assert.equal(prevented,2);assert.equal(clears,3);
 // iOS may select across the message/control boundary, with one endpoint
 // outside the panel. Only clear such a range during active capture.
 selection.anchorNode=message;selection.focusNode=t;selection.getRangeAt=()=>({intersectsNode:n=>n===status});
 helper.clearRecordSelection([button,status],false);assert.equal(clears,3);
 helper.clearRecordSelection([button,status],true);assert.equal(clears,4);
 selection.anchorNode=selection.focusNode=message;selection.getRangeAt=()=>({intersectsNode:()=>false});
 helper.clearRecordSelection([button,status],true);assert.equal(clears,4);
 assert.match(css,/:is\(#voice-record,#record-status,#record-preview,#modal \.group-record-button,#modal \.group-record-area\) \*\{\s*-webkit-user-select:none;user-select:none;-webkit-touch-callout:none/);
 assert.match(source,/guardRecordSelection\(control,\(\)=>!!inlineRecord\)/);assert.match(source,/clearRecordSelection\(\[\$\('voice-record'\),\$\('record-status'\),\$\('record-preview'\)\],!!inlineRecord\)/);
 const f=fixture();f.click('voice-record');await settle();assert.equal(f.rec().state,'recording');f.click('record-send');f.rec().completed(chunk());await settle();assert.equal(f.uploadCalls.length,1);
});

test('late native selectionchange only clears a range crossing the current capture panel',async()=>{
 let clears=0;let intersect;
 const selection={rangeCount:1,isCollapsed:false,anchorNode:{},focusNode:{},getRangeAt:()=>({intersectsNode:n=>n===intersect}),removeAllRanges(){clears++;this.isCollapsed=true;}};
 const f=fixture({selection});intersect=f.$('record-status');f.lateSelection();assert.equal(clears,0);
 f.click('voice-record');await settle();assert.equal(f.rec().state,'recording');
 // A late WebKit selection after the panel has appeared must also clear.
 selection.isCollapsed=false;f.lateSelection();assert.equal(clears,2);
 f.lateSelection();assert.equal(clears,2);
 // Selection in the transcript only does not intersect the panel.
 intersect={};selection.isCollapsed=false;f.lateSelection();assert.equal(clears,2);
 f.click('record-delete');intersect=f.$('record-status');selection.isCollapsed=false;f.lateSelection();assert.equal(clears,2);
});

test('declining actual microphone/camera permission silently restores composer without retry or upload',async()=>{
 for(const [mode,name] of [['audio','NotAllowedError'],['video','AbortError']]){
  const f=fixture({permissionError:new DOMException('Raw browser technical message',name)});if(mode==='video')f.switchMode();
  f.click('voice-record');await settle();assert.equal(f.mediaCalls.length,1);assert.equal(f.session.record(),null);assert.equal(f.rec(),null);assert.equal(f.toasts.length,0);assert.equal(f.uploadCalls.length,0);assert.equal(f.contexts[0].state,'closed');
  assert.equal(f.$('record-status').hidden,true);assert.equal(f.$('attach-media').disabled,false);
 }
});
test('real device and protection failures are localized, and later upload abort remains visible and retryable',async()=>{
 const missing=fixture({permissionError:new DOMException('Raw hardware failure','NotFoundError')});missing.click('voice-record');await settle();assert.match(missing.toasts.at(-1),/Микрофон или камера не найдены/);
 const protectedFailure=fixture({allowed:Promise.reject(new DOMException('Raw key storage failure','AbortError'))});protectedFailure.click('voice-record');await settle();assert.match(protectedFailure.toasts.at(-1),/Не удалось проверить защиту чата/);assert.equal(protectedFailure.uploadCalls.length,0);
 const upload=fixture({failUploads:1,uploadError:new DOMException('Raw storage failure','AbortError')});upload.click('voice-record');await settle();upload.click('record-send');upload.rec().completed(chunk());await settle();assert.equal(upload.uploadCalls.length,1);assert.equal(upload.toasts.at(-1),'Ошибка отправки');assert.ok(upload.session.recordDrafts.get('a'));assert.equal(upload.session.recordDrafts.get('a').error,'Ошибка отправки');
});
