import {test} from 'node:test';import assert from 'node:assert/strict';import vm from 'node:vm';import {readFileSync} from 'node:fs';
const app=readFileSync(new URL('../public/app.js',import.meta.url),'utf8'),css=readFileSync(new URL('../public/style.css',import.meta.url),'utf8');
const code=app.slice(app.indexOf('function recordingTime('),app.indexOf('function mediaSlot('))+app.slice(app.indexOf('function clearRecordSelection'),app.indexOf('function paintRecordMode'))+app.slice(app.indexOf('// Local group capture uses'),app.indexOf('const groupAiProviders='));
const element=(tag,text,cls)=>({tag,text,cls,events:{},dataset:{},children:[],disabled:false,paused:true,attrs:{},classList:{add(){},toggle(){}},setAttribute(k,v){this.attrs[k]=v;},replaceChildren(...xs){this.children=xs;},play(){this.paused=false;return Promise.resolve();},pause(){this.paused=true;},append(...xs){this.children.push(...xs);},replaceWith(x){this.replacement=x;},addEventListener(k,f){this.events[k]=f;},setPointerCapture(){}});
const event=(extra={})=>({isTrusted:true,isPrimary:true,button:0,pointerId:1,clientX:5,clientY:5,...extra});
test('group recording controls: trusted release (not click), short tap, canceled motion and blur, keyboard activation',()=>{
 let now=0,mode='audio',starts=0,toggles=0,idle=true,active=true;const listeners={},context=vm.createContext({window:{addEventListener(k,f){listeners[k]=f;},removeEventListener(){}},document:{hidden:false},setTimeout:()=>1,clearTimeout:()=>{},Date,Math});vm.runInContext(code+'\nglobalThis.gesture=groupRecordGesture;',context);
 const b=element('button');context.gesture(b,{current:()=>active,idle:()=>idle,mode:()=>mode,toggle:()=>{mode=mode==='audio'?'video':'audio';toggles++;},start:()=>starts++,now:()=>now});
 b.events.pointerdown(event());now=100;b.events.pointerup(event());assert.equal(toggles,1);assert.equal(mode,'video');assert.equal(starts,0);
 b.events.pointerdown(event());now=600;b.events.pointerup(event());assert.equal(starts,1);b.events.click(event({detail:0}));assert.equal(starts,1);
 b.events.pointerdown(event());now=1300;b.events.pointermove(event({clientX:60}));b.events.pointerup(event());assert.equal(starts,1);assert.equal(toggles,1);
 b.events.pointerdown(event());listeners.blur();now=1800;b.events.pointerup(event());assert.equal(starts,1);
 now=3000;b.events.click(event({detail:0}));assert.equal(starts,2);idle=false;b.events.pointerdown(event());b.events.pointerup(event());assert.equal(starts,2);
});
test('explicit recording descriptor renders one fetch, fake text does not, no AI and bounded player layout',async()=>{
 let requests=0,active=true;const context=vm.createContext({node:element,recordIcon:()=>element('svg'),uiText:s=>s,groupsMvpCurrent:()=>active,groupsMvpOpen:()=>true,api:async(p,b)=>{requests++;assert.equal(p,'group-media/get');assert.equal(b.seq,2);return {seq:2,mime:'audio/mp4',digest:'a'.repeat(64),data:'AA=='};},mediaDigest:async()=> 'a'.repeat(64),mediaActualMime:m=>m,URL,Blob,Uint8Array,atob,mediaModalUrls:new Set(),toast:()=>{}});vm.runInContext(code+'\nglobalThis.paint=renderGroupRecording;',context);
 const bubble=element('div'),players=new Set();
 assert.equal(context.paint('g',{seq:1,body:{text:'[Голосовое сообщение]'}},bubble,1,1,players),false);
 assert.equal(context.paint('g',{seq:2,body:{text:'[Голосовое сообщение]',recording:{v:1,mime:'audio/mp4',size:1,digest:'a'.repeat(64)}}},bubble,1,1,players),true);assert.equal(requests,0);await bubble.children[0].onclick();assert.equal(requests,1);assert.equal(bubble.children[0].replacement.cls,'voice-inline-player');assert.equal(bubble.children[0].replacement.children[0].tag,'audio');for(const u of players)URL.revokeObjectURL(u);
 assert.match(app,/if\(groupRecordAvailable\)\{const area=node\('div'/);assert.match(css,/group-record-enabled\{grid-template-columns:minmax\(0,1fr\) 44px 44px/);assert.match(css,/video\.group-record-player[^\n]+border-radius:50%/);
});

test('unread-only polling preserves media player identity; actual message change invalidates',()=>{
 const c=vm.createContext({});vm.runInContext(code+'\nglobalThis.identity=groupMediaPageIdentity;',c);
 const page={cursor:2,clearSeq:0,more:false,members:[],events:[{seq:2,body:{text:'recording'},unread:true}]};const initial=c.identity(page,0,new Map());
 page.events[0].unread=false;assert.equal(c.identity(page,0,new Map()),initial);page.events[0].body={text:'changed'};assert.notEqual(c.identity(page,0,new Map()),initial);
});

test('group recording panel has selection guard, not the message input or history',()=>{assert.match(code,/guardRecordSelection\(button,\(\)=>groupRecordSession\?\.group===group\);guardRecordSelection\(area,\(\)=>groupRecordSession\?\.group===group\)/);assert.match(code,/clearRecordSelection\(\[button,area\],!!s\)/);assert.match(css,/#modal \.group-record-button,#modal \.group-record-area\) \*\{\s*-webkit-user-select:none/);});

test('late selection callback uses current group controls only during capture',()=>{assert.match(app,/groupRecordCurrentRender=\{group,epoch,fn:render,button,area\}/);assert.match(app,/groupRecordCurrentRender\?\.group===groupRecordSession.group/);assert.match(app,/clearRecordSelection\(\[groupRecordCurrentRender.button,groupRecordCurrentRender.area\],true\)/);});

test('actual group record entry silently handles a dismissed permission prompt and reports device failures',async()=>{
 for(const [name,expected] of [['NotAllowedError',null],['AbortError',null],['NotReadableError','Микрофон или камера не найдены либо заняты другим приложением.']]){
  let requests=0,uploads=0;const toasts=[],now=1000;
  const context=vm.createContext({window:{MediaRecorder:function(){},addEventListener(){},removeEventListener(){}},document:{hidden:false},navigator:{mediaDevices:{getUserMedia(){requests++;return Promise.reject(Object.assign(Error('Raw system exception'),{name}));}}},node:element,recordIcon:()=>element('svg'),uiText:s=>s,groupsMvpCurrent:()=>true,groupsMvpOpen:()=>true,toast:s=>toasts.push(s),id:()=> 'a'.repeat(32),recordNow:()=>now,btn:(text,fn)=>Object.assign(element('button',text),{onclick:fn}),api:()=>{uploads++;},setTimeout:()=>1,clearTimeout(){},clearInterval(){},Date,Math});
  vm.runInContext(code+'\nglobalThis.install=installGroupRecording;',context);
  const area=element('div'),button=element('button');context.install('g',1,1,area,button,'member',async()=>{})();
  button.events.click(event({detail:0}));await new Promise(resolve=>setImmediate(resolve));
  assert.equal(requests,1);assert.equal(uploads,0);assert.equal(area.hidden,true);assert.equal(button.disabled,false);assert.deepEqual(toasts,expected?[expected]:[]);
 }
});
