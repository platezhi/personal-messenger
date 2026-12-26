import {test} from 'node:test';import assert from 'node:assert/strict';import vm from 'node:vm';import {readFileSync} from 'node:fs';
const app=readFileSync(new URL('../public/app.js',import.meta.url),'utf8'),css=readFileSync(new URL('../public/style.css',import.meta.url),'utf8');
const player=app.slice(app.indexOf('function recordingTime('),app.indexOf('function mediaSlot('));
function node(tag,text='',cls=''){return {getContext(){return {drawImage(){}};},toDataURL(){return 'data:image/jpeg;base64,fixture';},tag,textContent:text,cls,style:{setProperty(k,v){this[k]=v;}},children:[],attrs:{},disabled:false,paused:true,currentTime:0,duration:NaN,plays:0,classList:{add(){},toggle(){}},setAttribute(k,v){this.attrs[k]=v;},replaceChildren(...items){this.children=items;},append(...items){this.children.push(...items);},play(){this.plays++;this.paused=false;this.onplay?.();return Promise.resolve();},pause(){this.paused=true;this.onpause?.();}};}
const ctx=(extra={})=>{const c=vm.createContext({node,recordIcon:kind=>node('svg',kind),uiText:x=>x,toast(){},...extra});vm.runInContext(player,c);return c;};
test('voice shows actual metadata/progress only, compact play/pause and keyboard-seek',()=>{
 const c=ctx(),p=c.inlinePlayerFor('voice','blob:verified'),[audio,play,details]=p.node.children,[track,stamp]=details.children,[wave,rail]=track.children;
 assert.equal(audio.tag,'audio');assert.equal(audio.hidden,true);assert.equal(rail.disabled,true);assert.equal(stamp.textContent,'—');assert.equal(audio.plays,0);
 audio.duration=73.4;audio.onloadedmetadata();assert.equal(rail.disabled,false);assert.equal(stamp.textContent,'1:13');assert.equal(wave.hidden,true);play.onclick();rail.value='24';rail.oninput();audio.ontimeupdate();assert.equal(audio.currentTime,24);assert.equal(stamp.textContent,'0:24 / 1:13');
 assert.equal(audio.plays,1);assert.equal(play.attrs['aria-label'],'Приостановить запись');play.onclick();assert.equal(audio.paused,true);
});
test('circle uses paused local first frame, explicit click only plays, no fake duration or image',()=>{
 const c=ctx(),p=c.inlinePlayerFor('circle','blob:verified'),[video,play]=p.node.children;assert.equal(video.tag,'video');assert.equal(video.preload,'auto');assert.equal(video.playsInline,true);assert.equal(video.plays,0);video.duration=10;video.onloadedmetadata();assert.equal(video.currentTime,.08);assert.equal(video.paused,true);video.readyState=2;video.videoWidth=360;video.videoHeight=360;video.onseeked();assert.equal(video.poster,'data:image/jpeg;base64,fixture');play.onclick();assert.equal(video.currentTime,0);assert.equal(video.plays,1);play.onclick();assert.equal(video.paused,true);
});
test('compact recording rendering has small honest security/save, circle reuse bounded verified viewport scheduler',()=>{
 assert.match(app,/if\(kind\)\{const cached=inlineAttachmentCache.get\(slot\)/);
 assert.match(app,/kind==='circle'\?mime.startsWith\('video\/'\):mime.startsWith\('audio\/'\)/);
 assert.match(app,/recordingMessageChrome\(item,kind,\(\)=>openMediaMessage/);
 assert.match(app,/inlineAttachmentConcurrent=2/);
 assert.match(app,/play.previewBytes=descriptor.size;previews\?\.observe\(play\)/);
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


test('waveform measures actual decoded energy, rejects unbounded and silent data, and only renders decoded local bars',async()=>{
 const data=Float32Array.from({length:4000},(_,i)=>i<2000?.05:.8),buffer={length:4000,numberOfChannels:1,getChannelData:()=>data};
 let reads=0,decodes=0;const AC=class{async decodeAudioData(){decodes++;return buffer;}};
 const c=ctx({window:{OfflineAudioContext:AC}}),blob={size:100,arrayBuffer:async()=>{reads++;return new ArrayBuffer(100);}};
 const bins=c.voiceWaveBins(buffer);assert.equal(bins.length,40);assert.ok(bins[0]<bins[39]);assert.equal(c.voiceWaveBins({length:3_000_001,numberOfChannels:1}),null);
 assert.ok(c.voiceWaveBins({length:4000,numberOfChannels:1,getChannelData:()=>new Float32Array(4000)}).every(x=>x===0));
 assert.equal(await c.decodeVoiceWave(blob,181),null);assert.equal(reads,0);
 const p=c.inlinePlayerFor('voice','blob:verified',blob),[media,,details]=p.node.children,wave=details.children[0].children[0];assert.equal(wave.hidden,true);media.duration=7;media.onloadedmetadata();await new Promise(r=>setImmediate(r));assert.equal(wave.hidden,false);assert.equal(wave.children.length,40);assert.notEqual(wave.children[0].style['--wave-height'],wave.children[39].style['--wave-height']);assert.equal(reads,1);assert.equal(decodes,1);assert.equal(media.plays,0);
});
