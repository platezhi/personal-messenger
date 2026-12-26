import {test} from 'node:test';import assert from 'node:assert/strict';import vm from 'node:vm';import {readFileSync} from 'node:fs';
const app=readFileSync(new URL('../public/app.js',import.meta.url),'utf8'),css=readFileSync(new URL('../public/style.css',import.meta.url),'utf8');
const player=app.slice(app.indexOf('function recordingTime('),app.indexOf('function mediaSlot('));
function node(tag,text='',cls=''){return {getContext(){return {drawImage(){}};},toDataURL(){return 'data:image/jpeg;base64,fixture';},tag,textContent:text,cls,children:[],attrs:{},disabled:false,paused:true,currentTime:0,duration:NaN,plays:0,classList:{add(){},toggle(){}},setAttribute(k,v){this.attrs[k]=v;},replaceChildren(...items){this.children=items;},append(...items){this.children.push(...items);},play(){this.plays++;this.paused=false;this.onplay?.();return Promise.resolve();},pause(){this.paused=true;this.onpause?.();}};}
const ctx=()=>{const c=vm.createContext({node,recordIcon:kind=>node('svg',kind),uiText:x=>x,toast(){}});vm.runInContext(player,c);return c;};
test('voice shows actual metadata/progress only, compact play/pause and keyboard-seek',()=>{
 const c=ctx(),p=c.inlinePlayerFor('voice','blob:verified'),[audio,play,rail,stamp]=p.node.children;
 assert.equal(audio.tag,'audio');assert.equal(audio.hidden,true);assert.equal(rail.disabled,true);assert.equal(stamp.textContent,'—');assert.equal(audio.plays,0);
 audio.duration=73.4;audio.onloadedmetadata();assert.equal(rail.disabled,false);assert.equal(stamp.textContent,'0:00 / 1:13');rail.value='24';rail.oninput();audio.ontimeupdate();assert.equal(audio.currentTime,24);assert.equal(stamp.textContent,'0:24 / 1:13');
 play.onclick();assert.equal(audio.plays,1);assert.equal(play.attrs['aria-label'],'Приостановить запись');play.onclick();assert.equal(audio.paused,true);
});
test('circle uses paused local first frame, explicit click only plays, no fake duration or image',()=>{
 const c=ctx(),p=c.inlinePlayerFor('circle','blob:verified'),[video,play]=p.node.children;assert.equal(video.tag,'video');assert.equal(video.preload,'auto');assert.equal(video.playsInline,true);assert.equal(video.plays,0);video.duration=10;video.onloadedmetadata();assert.equal(video.currentTime,.08);assert.equal(video.paused,true);video.readyState=2;video.videoWidth=360;video.videoHeight=360;video.onseeked();assert.equal(video.poster,'data:image/jpeg;base64,fixture');play.onclick();assert.equal(video.currentTime,0);assert.equal(video.plays,1);play.onclick();assert.equal(video.paused,true);
});
test('compact recording rendering has small honest security/save, circle reuse bounded verified viewport scheduler',()=>{
 assert.match(app,/if\(kind==='circle'\)\{const cached=inlineAttachmentCache.get\(slot\)/);
 assert.match(app,/if\(recordedKind\(m\)==='circle'&&mime.startsWith\('video\/'\)\)/);
 assert.match(app,/recordingMessageChrome\(item,kind,\(\)=>openMediaMessage/);
 assert.match(app,/inlineAttachmentConcurrent=2/);
 assert.match(app,/if\(kind==='circle'\)previews\?\.observe\(play\)/);
 assert.match(css,/recording-circle-message\{background:transparent;padding:0/);
 assert.match(css,/voice-inline-progress\{flex:1/);
});


test('group visible-circle queue starts at most two and never schedules after close',async()=>{
 let callback;const seen=[],observer=class{constructor(fn,opts){callback=fn;assert.equal(opts.rootMargin,'0px');}observe(){}unobserve(){}disconnect(){}};
 const c=vm.createContext({IntersectionObserver:observer,document:{hidden:false}});vm.runInContext(app.slice(app.indexOf('function groupRecordingPreviewQueue('),app.indexOf('function renderGroupRecording(')),c);
 let live=true;const q=c.groupRecordingPreviewQueue({},()=>live),releases=[],targets=[0,1,2].map(id=>({isConnected:true,groupPreview(){seen.push(id);return new Promise(r=>releases.push(r));}}));targets.forEach(q.observe);
 callback(targets.map(target=>({target,isIntersecting:false})));assert.deepEqual(seen,[]);
 callback(targets.map(target=>({target,isIntersecting:true})));assert.deepEqual(seen,[0,1]);
 live=false;q.close();releases.forEach(r=>r());await new Promise(r=>setImmediate(r));assert.deepEqual(seen,[0,1]);
});
