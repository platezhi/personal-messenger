import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
const app=fs.readFileSync('public/app.js','utf8');
const css=fs.readFileSync('public/style.css','utf8');
const segment=app.slice(app.indexOf('// Outside a soft keyboard'),app.indexOf('\nfunction show(name)'));
function fixture(){
 const listeners={},vvListeners={},docListeners={},props=new Map(),timers=new Map(),frames=new Map();let serial=0,mobile=true;
 const area={scrollHeight:1000,clientHeight:450,scrollTop:120};
 const appEl={hidden:false,classList:{contains:k=>k==='chat-open',toggle(k,on){this[k]=on;}}};
 const field={tagName:'TEXTAREA',addEventListener(){}};
 const root={clientWidth:390,clientHeight:844,style:{setProperty:(k,v)=>props.set(k,v),removeProperty:k=>props.delete(k)}};
 const vv={width:390,height:844,offsetTop:0,scale:1,addEventListener:(k,fn)=>vvListeners[k]=fn};
 const window={innerHeight:844,innerWidth:390,matchMedia:()=>({matches:mobile}),visualViewport:vv,addEventListener:(k,fn)=>listeners[k]=fn};
 const document={documentElement:root,activeElement:null,addEventListener:(k,fn)=>docListeners[k]=fn};
 const ctx={window,document,$:k=>({app:appEl,messages:area,message:field})[k],queueComposerResize(){},resizeComposerInput(){},setTimeout(fn,delay){const id=++serial;timers.set(id,{fn,delay});return id;},clearTimeout:id=>timers.delete(id),requestAnimationFrame(fn){const id=++serial;frames.set(id,fn);return id;},cancelAnimationFrame:id=>frames.delete(id)};
 vm.runInNewContext(segment,ctx);
 const flush=()=>{for(const [id,fn] of [...frames]){frames.delete(id);fn();}};
 const resize=(w,h,isMobile)=>{root.clientWidth=window.innerWidth=w;root.clientHeight=window.innerHeight=h;mobile=isMobile;};
 const timer=()=>{for(const [id,{fn}] of [...timers]){timers.delete(id);fn();}};
 return {listeners,vvListeners,docListeners,vv,window,document,root,appEl,field,area,props,timers,flush,resize,timer,sync:()=>ctx.syncViewport()};
}
test('landscape to portrait stale viewport cannot displace idle home; native CSS owns full viewport',()=>{
 const f=fixture();f.appEl.classList.contains=()=>false;
 f.vv.height=530;f.vv.offsetTop=102;f.sync();
 assert.equal(f.props.size,0);
 f.resize(844,390,false);f.listeners.orientationchange();
 assert.equal(f.props.size,0);
 f.resize(390,844,true);Object.assign(f.vv,{width:844,height:390,offsetTop:100,scale:1.1});f.listeners.resize();
 assert.equal(f.props.size,0);f.timer();
 Object.assign(f.vv,{width:390,height:844,offsetTop:0,scale:1});f.vvListeners.resize();
 assert.equal(f.props.size,0);assert.equal(f.area.scrollTop,120);
 assert.match(css,/#app\{position:fixed;inset-inline:0;top:var\(--app-vtop,0px\);height:var\(--app-vh,100dvh\)/);
});
test('focused ordinary chat keyboard uses bounded visual viewport; blur and zoom remove both overrides',()=>{
 const f=fixture();f.document.activeElement=f.field;Object.assign(f.vv,{height:493,offsetTop:67});
 f.docListeners.focusin();f.flush();
 assert.equal(f.props.get('--app-vh'),'493px');assert.equal(f.props.get('--app-vtop'),'67px');assert.equal(f.props.get('--compose-bottom-gap'),'8px');assert.equal(f.appEl.classList['keyboard-open'],true);
 assert.equal(f.area.scrollTop,1000);
 f.vv.scale=1.2;f.vvListeners.resize();assert.equal(f.props.size,0);
 f.vv.scale=1;f.vvListeners.resize();assert.equal(f.props.get('--app-vh'),'493px');
 f.document.activeElement=null;f.docListeners.focusout();f.timer();
 assert.equal(f.props.size,0);assert.equal(f.appEl.classList['keyboard-open'],false);
});
test('AI/group/search input keyboard is supported but stale old width and out-of-bounds offset never pin app',()=>{
 const f=fixture();f.document.activeElement={tagName:'TEXTAREA'};Object.assign(f.vv,{height:480,offsetTop:900});
 f.sync();assert.equal(f.props.get('--app-vtop'),'364px');assert.equal(f.props.get('--app-vh'),'480px');assert.equal(f.appEl.classList['keyboard-open'],false);assert.equal(f.props.get('--compose-bottom-gap'),'8px');
 f.resize(844,390,false);f.listeners.orientationchange();assert.equal(f.props.size,0);
 f.resize(390,844,true);Object.assign(f.vv,{width:844,height:390,offsetTop:100});f.listeners.resize();assert.equal(f.props.size,0);
 Object.assign(f.vv,{width:390,height:500,offsetTop:40});f.timer();assert.equal(f.props.get('--app-vh'),'500px');
 f.document.activeElement={tagName:'INPUT',type:'search'};f.sync();assert.equal(f.props.get('--app-vh'),'500px');
 f.vv.height=844;f.vv.offsetTop=100;f.vvListeners.scroll();assert.equal(f.props.size,0);
});
test('rotation/pageshow settles are bounded; old desktop/hidden state cannot cache stale geometry and older history stays put',()=>{
 const f=fixture();f.document.activeElement={tagName:'INPUT',type:'search'};Object.assign(f.vv,{height:490,offsetTop:30});f.sync();f.flush();
 assert.equal(f.area.scrollTop,120);
 f.listeners.orientationchange();f.listeners.pageshow();assert.equal(f.timers.size,2);
 f.resize(844,390,false);f.listeners.resize();assert.equal(f.props.size,0);
 f.resize(390,844,true);f.listeners.resize();assert.equal(f.props.get('--app-vh'),'490px');f.flush();assert.equal(f.area.scrollTop,120);
 f.appEl.hidden=true;f.sync();assert.equal(f.props.size,0);f.timer();assert.equal(f.props.size,0);assert.equal(f.timers.size,0);
});
