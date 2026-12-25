import './ui-locale-fixture.js';
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const app=readFileSync(new URL('../public/app.js',import.meta.url),'utf8'),css=readFileSync(new URL('../public/style.css',import.meta.url),'utf8'),html=readFileSync(new URL('../public/index.html',import.meta.url),'utf8');
const source=app.slice(app.indexOf('// Only desktop-style primary input'),app.indexOf('// Keep the mobile chat inside the visual viewport'));
const keySource=app.slice(app.indexOf("$('message').onkeydown="),app.indexOf("$('messages').addEventListener('scroll'"));
function fixture(){
 let shown=true,width=180,line=21.6,padding=24,borders=2,minHeight=46,frames=[],focus=null,resizeObserver,submits=0,desktop=true;
 const area={scrollHeight:1000,clientHeight:450,scrollTop:550};
 const el={style:{},value:'',selectionStart:0,selectionEnd:0,scrollTop:0,listeners:new Map(),addEventListener(event,fn){this.listeners.set(event,fn);},emit(event){this.listeners.get(event)?.();},getClientRects(){return shown?[{width}]:[];},get offsetHeight(){return shown?Math.max(minHeight,parseFloat(this.style.height)||minHeight):0;},get scrollHeight(){
  const perLine=Math.max(1,Math.floor((width-22)/8)),rows=this.value.split('\n').reduce((n,s)=>n+Math.max(1,Math.ceil(s.length/perLine)),0);
  return Math.round(Math.max(this.offsetHeight-borders,rows*line+padding));
 },}
 const vv={height:800,scale:1};
 const win={matchMedia:q=>({matches:desktop&&q==='(hover: hover) and (pointer: fine)'}),innerHeight:800,visualViewport:vv,getComputedStyle(){return {lineHeight:line+'px',fontSize:'16px',paddingTop:padding/2+'px',paddingBottom:padding/2+'px',borderTopWidth:borders/2+'px',borderBottomWidth:borders/2+'px',minHeight:minHeight+'px'};}};
 class Observer{constructor(cb){resizeObserver=cb;}observe(target){assert.equal(target,el);}}
 const doc={get activeElement(){return focus;}};
 const composer={hidden:false,requestSubmit(){submits++;}};
 const $=id=>({message:el,messages:area,composer})[id];
 const c=new Function('$','window','document','requestAnimationFrame','ResizeObserver',source+'\nlet busy=false;\n'+keySource+'\nreturn {resizeComposerInput,setComposerText,queueComposerResize};')($,win,doc,fn=>(frames.push(fn),frames.length),Observer);
 return {el,area,vv,win,c,focus:()=>{focus=el;},blur:()=>{focus=null;},setWidth:w=>width=w,setShown:v=>shown=v,setLine:v=>line=v,observe:w=>resizeObserver([{contentRect:{width:w}}]),flush:()=>{const fs=frames;frames=[];fs.forEach(f=>f());},pending:()=>frames.length,submits:()=>submits,setDesktop:v=>desktop=v};
}
test('production auto-grow measures wrapping, explicit newlines, paste-like input, and shrinks to one line after clearing',()=>{
 const f=fixture();f.focus();f.c.setComposerText('');assert.equal(f.el.style.height,'48px');assert.equal(f.el.style.overflowY,'hidden');
 f.c.setComposerText('длинноеслободлинноеслободлинноеслово');assert.ok(parseInt(f.el.style.height)>48);
 f.el.value='1\n2\n3\n4';f.el.selectionStart=f.el.selectionEnd=f.el.value.length;f.el.emit('input');assert.equal(f.el.style.height,'112px');assert.equal(f.el.style.overflowY,'hidden');
 f.c.setComposerText('1\n2\n3\n4\n5\n6');assert.equal(f.el.style.height,'156px');assert.equal(f.el.style.overflowY,'hidden');
 f.el.value+='\n7';f.el.selectionStart=f.el.selectionEnd=f.el.value.length;f.el.emit('input');assert.equal(f.el.style.height,'156px');assert.equal(f.el.style.overflowY,'auto');assert.ok(f.el.scrollTop>0);
 f.c.setComposerText('');assert.equal(f.el.style.height,'48px');assert.equal(f.el.style.overflowY,'hidden');assert.equal(f.el.scrollTop,0);
});
test('keyboard visual viewport caps field, larger viewport and rotate recalculate, editing mid-text preserves selection and old scroll',()=>{
 const f=fixture();f.focus();f.el.value='1\n2\n3\n4\n5\n6\n7\n8';f.el.selectionStart=2;f.el.selectionEnd=4;f.el.scrollTop=20;
 f.vv.height=220;f.c.resizeComposerInput();assert.equal(f.el.style.height,'92px');assert.equal(f.el.style.overflowY,'auto');assert.equal(f.el.scrollTop,20);assert.equal(f.el.selectionStart,2);assert.equal(f.el.selectionEnd,4);
 f.vv.height=750;f.c.queueComposerResize();f.c.queueComposerResize();assert.equal(f.pending(),1);f.flush();assert.equal(f.el.style.height,'156px');
 f.c.setComposerText('x'.repeat(50));const narrow=parseInt(f.el.style.height);f.setWidth(340);f.observe(340);f.flush();assert.ok(parseInt(f.el.style.height)<narrow);
 f.setLine(30);f.c.resizeComposerInput();assert.ok(parseInt(f.el.style.height)>=56);assert.equal(f.el.value,'x'.repeat(50));
});
test('hidden recording/search field is not measured; observing return and width restores sizing; history position is preserved unless near bottom',()=>{
 const f=fixture();f.c.setComposerText('1\n2\n3');const original=f.el.style.height;
 f.setShown(false);f.observe(0);f.el.value='1\n2\n3\n4\n5\n6';f.c.resizeComposerInput();assert.equal(f.el.style.height,original);
 f.area.scrollTop=120;f.setShown(true);f.observe(180);f.flush();assert.equal(f.el.style.height,'156px');assert.equal(f.area.scrollTop,120);
 f.area.scrollTop=550;f.c.setComposerText('');assert.equal(f.area.scrollTop,f.area.scrollHeight);
});
test('IME Enter does not send, Shift+Enter remains newline and ordinary Enter is unchanged',()=>{
 const f=fixture();const e=(props={})=>({key:'Enter',preventDefault(){this.prevented=true;},...props});
 f.el.emit('compositionstart');const composing=e({isComposing:false});f.el.onkeydown(composing);assert.equal(f.submits(),0);assert.equal(composing.prevented,undefined);
 f.el.emit('compositionend');f.el.onkeydown(e({keyCode:229}));f.el.onkeydown(e({isComposing:true}));f.el.onkeydown(e({shiftKey:true}));assert.equal(f.submits(),0);
 for(const props of [{ctrlKey:true},{altKey:true},{metaKey:true},{repeat:true},{defaultPrevented:true}])f.el.onkeydown(e(props));assert.equal(f.submits(),0);f.setDesktop(false);const mobile=e();f.el.onkeydown(mobile);assert.equal(mobile.prevented,undefined);assert.equal(f.submits(),0);f.setDesktop(true);const ordinary=e();f.el.onkeydown(ordinary);assert.equal(f.submits(),1);assert.equal(ordinary.prevented,true);
});
test('real markup and style keep independent recording/attachment controls; all production value resets use resize hook',()=>{
 assert.match(html,/<textarea id="message"[^>]+rows="1"/);assert.match(html,/id="voice-record"/);assert.match(html,/id="attach-media"/);
 assert.match(css,/#composer #message\{max-height:none;[^}]*overflow-x:hidden;[^}]*white-space:pre-wrap;overflow-wrap:anywhere/);
 assert.match(css,/#composer:not\(\.recording\) \.media-tool,#composer:not\(\.recording\) \.send\{align-self:flex-end/);
 assert.match(css,/#composer\.recording #message,#composer\.recording #attach-media[^}]*display:none/);
 assert.match(app,/const adjustViewport=\(\)=>\{syncViewport\(\);queueComposerResize\(\);\}/);assert.match(app,/addEventListener\('orientationchange',settleViewport/);
 assert.match(app,/window.visualViewport\?\.addEventListener\('resize',adjustViewport/);
 assert.match(app,/if\(open\)\{\$\('app'\)\.classList\.add\('chat-open'\);if\(typeof ordinaryHistoryOpen==='function'\)ordinaryHistoryOpen\(\);\}resizeComposerInput\(\)/);
 assert.match(app,/ordinarySending=operation;busy=true;setComposerText\(''\)/);assert.match(app,/ordinaryRestoreFailed\(operation,ambiguous\)/);
 assert.match(app,/if\(active===contact&&\$\('message'\)\.value\.trim\(\)===text\)setComposerText\(''\)/);
 assert.equal((app.match(/\$\('message'\)\.value=(?!=)/g)||[]).length,1);
});

test('composer focus keeps one neutral border on touch and preserves keyboard focus affordances',()=>{
 assert.match(css,/#composer #message:focus,#composer #message:focus-visible\{outline:none;box-shadow:none\}/);
 assert.match(css,/@media\(hover:hover\) and \(pointer:fine\)\{#composer #message:focus-visible\{border-color:var\(--muted\)\}\}/);
 assert.match(css,/@media\(forced-colors:active\)\{#composer #message:focus-visible\{outline:2px solid Highlight/);
 assert.match(css,/button:focus-visible,input:focus-visible,textarea:focus-visible/);
});

test('all three composer cards use a neutral focus border, forced colors retain Highlight',()=>{
 assert.match(css,/\.group-chat-compose:has\(>\.group-chat-field:focus-visible\)\{border-color:var\(--muted\)\}/);
 assert.match(css,/\.group-chat-compose>\.group-chat-field:focus-visible\{outline:2px solid Highlight/);
});
