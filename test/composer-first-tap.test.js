import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
const app=readFileSync(new URL('../public/app.js',import.meta.url),'utf8');
const css=readFileSync(new URL('../public/style.css',import.meta.url),'utf8');
const source=app.slice(app.indexOf('function installComposerSendFocus('),app.indexOf('// Measure the real textarea'));
function fixture(){
 const field={disabled:false,readOnly:false},document={activeElement:null},events={};let coarse=true,composing=false;
 const button={disabled:false,aria:'false',getAttribute:()=>button.aria,addEventListener(k,fn,opts){assert.equal(opts.passive,false);events[k]=fn;}};
 const context=vm.createContext({document,window:{matchMedia:q=>({matches:coarse&&q==='(hover: none) and (pointer: coarse)'})},button,field,composing:()=>composing});
 vm.runInContext(source+';installComposerSendFocus(button,field,composing);',context);
 const fire=(event='pointerdown',props={})=>{const e={button:0,isPrimary:true,pointerType:'touch',cancelable:true,preventDefault(){this.defaultPrevented=true;},...props};events[event](e);return !!e.defaultPrevented;};
 return {field,document,button,fire,composition:v=>composing=v,coarse:v=>coarse=v};
}
test('primary touch/pen focus preservation cancels no keyboard or other pointer input; disabled, IME and moved/canceled gestures never submit',()=>{
 const f=fixture();assert.equal(f.fire(),false);f.document.activeElement=f.field;assert.equal(f.fire(),true);assert.equal(f.fire('pointerdown',{pointerType:'pen'}),true);
 for(const props of [{pointerType:'mouse'},{button:1},{isPrimary:false},{cancelable:false},{isComposing:true}])assert.equal(f.fire('pointerdown',props),false);
 f.composition(true);assert.equal(f.fire(),false);f.composition(false);f.button.disabled=true;assert.equal(f.fire(),false);f.button.disabled=false;f.button.aria='true';assert.equal(f.fire(),false);f.button.aria='false';f.field.readOnly=true;assert.equal(f.fire(),false);f.field.readOnly=false;
 assert.equal(f.fire('mousedown'),true);f.coarse(false);assert.equal(f.fire('mousedown'),false);
 for(const name of ['click','requestSubmit','submit','dispatchEvent'])assert.ok(!source.includes(name+'('));
 assert.doesNotMatch(source,/pointerup|touchend|setTimeout|setInterval/);
});
test('all three actual composer send entrypoints use one narrow focus guard and touch-action, leaving native submit and Enter',()=>{
 assert.ok(app.includes("installComposerSendFocus($('composer').querySelector?.('.send'),$('message'),()=>composerComposing)"));
 assert.ok(app.includes("installComposerSendFocus(send,field,()=>composing)"));
 assert.ok(app.includes("installComposerSendFocus(send,message,()=>groupComposing)"));
 assert.ok(css.includes("#composer:not(.recording)>.send,#modal .ai-chat-compose>.ai-chat-send,#modal .group-chat-compose>.group-chat-send{touch-action:manipulation}"));
 assert.ok(app.includes("compose.onsubmit=e=>{e.preventDefault();if(!composing&&!send.disabled)void sendQuestion();}"));
 assert.ok(app.includes("compose.onsubmit=e=>{e.preventDefault();if(!send.disabled)void send.onclick();}"));
});
