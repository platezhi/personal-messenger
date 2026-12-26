import {translateUi} from '../public/i18n.js';
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const app=readFileSync(new URL('../public/app.js',import.meta.url),'utf8'),css=readFileSync(new URL('../public/style.css',import.meta.url),'utf8');
const code=app.slice(app.indexOf('function installComposerSendFocus('),app.indexOf('// Measure the real textarea'))+'\n'+app.slice(app.indexOf('// Ordinary text drafts'),app.indexOf('// End ordinary draft helpers.'))+'\n'+app.slice(app.indexOf('// Standard Unicode emoji stay plain text'),app.indexOf('// Inline @GPT:'))+app.slice(app.indexOf("$('composer').onsubmit=async e=>"),app.indexOf("$('messages').addEventListener('scroll'"));
const emoji='👩🏽‍💻 🧑🏻‍🚀 🏳️‍🌈 ❤️ 🇷🇺 😄 👨‍👩‍👦';
const image=(type='image/png',name='pic.png')=>new File([new Uint8Array([1,2,3,4])],name,{type});
function harness(language="ru"){
 let pasted=[],toasts=[],sent=[],gpt=[],resized=[],focused=0,key='owner',active='p',inlineRecord=null,recordUpload=null;
 const contacts=[{id:'p',peer:'fixture',archived:false,e2ee_secure:0}];
 const field={value:'Мой черновик',listeners:new Map(),addEventListener(t,fn){this.listeners.set(t,fn);},focus(){focused++;}};
 const composer={hidden:false,requestSubmit(){}};
 const $=id=>({message:field,composer})[id];
 const view=new Function('uiText','$','key','active','contacts','inlineRecord','recordUpload','photoSourceMax','showMediaPreview','toast','busy','gptMention','sendInlineGpt','id','setComposerText','prepareE2eeText','api','refresh','scrollLatest','composerComposing','currentChatTag',code+'\nordinarySelect(contacts[0]);$(\'message\').value=\'Мой черновик\';return {setKey:v=>key=v,setActive:v=>active=v,setRecording:v=>inlineRecord=v,setRecordUpload:v=>recordUpload=v};')(
  x=>translateUi(language,x),$,key,active,contacts,inlineRecord,recordUpload,20*1024*1024,async(...args)=>{pasted.push(args);},t=>toasts.push(t),false,/@gpt/,async(...args)=>{gpt.push(args);},()=> 'id',v=>{field.value=v;resized.push(v);},async(c,id,t)=>t,async(path,b)=>{sent.push([path,b]);return {delivered:true};},async()=>{},()=>{},false,c=>contacts.find(x=>x.id===c)?.peer);
 resized.length=0;
 function paste({text='',files=[],items=[],types=[],html=''}={}){
  const event={clipboardData:{files,items,types,getData:t=>t==='text/plain'?text:t==='text/html'?html:''},defaultPrevented:false,preventDefault(){this.defaultPrevented=true;}};
  field.listeners.get('paste')(event);return event.defaultPrevented;
 }
 return {field,composer,view,contacts,paste,pasted,toasts,sent,gpt,resized,focused:()=>focused,input:()=>field.listeners.get('input')(),submit:()=>composer.onsubmit({preventDefault(){}})};
}
test('Unicode emoji, ZWJ, skin-tone and flags remain native paste and exact text submission',async()=>{
 const h=harness();assert.equal(h.paste({text:emoji}),false);assert.equal(h.pasted.length,0);assert.equal(h.toasts.length,0);
 h.field.value=emoji;h.input();await h.submit();assert.deepEqual(h.sent,[['send',{contact:'p',id:'id',text:emoji}]]);assert.equal(h.field.value,'');assert.equal(h.focused(),1);assert.deepEqual(h.resized,['']);
 assert.match(css,/#composer #message,#messages \.bubble\{font-family:[^}]*"Apple Color Emoji","Noto Color Emoji","Segoe UI Emoji"/);
});
test('only direct clipboard File opens existing preview; draft stays unchanged, supported types and file-item fallback',async()=>{
 const h=harness();for(const [mime,ext] of [['image/png','png'],['image/jpeg','jpg'],['image/webp','webp'],['image/heic','heic'],['image/heif','heif']]){
  const f=image(mime,'photo.'+ext);assert.equal(h.paste({text:'\uFFFC',files:[f],items:[{kind:'file',type:mime,getAsFile:()=>f}]}),true);
  assert.deepEqual(h.pasted.at(-1),[f,'p',{pastedImageType:mime}]);assert.equal(h.field.value,'Мой черновик');
 }
 const unnamed=image('','');assert.equal(h.paste({items:[{kind:'file',type:'image/png',getAsFile:()=>unnamed}]}),true);
 assert.equal(h.pasted.at(-1)[0].type,'image/png');assert.match(h.pasted.at(-1)[0].name,/\.png$/);assert.equal(h.pasted.length,6);assert.equal(h.sent.length,0);
 assert.equal(h.paste({files:[image(),image('image/jpeg','other.jpg')]}),true);assert.match(h.toasts.at(-1),/одну картинку/);assert.equal(h.pasted.length,6);
});
test('a bare object placeholder, HTML-only Genmoji or missing File has an actionable warning and never submits placeholder',async()=>{
 const h=harness();
 assert.equal(h.paste({text:'\uFFFC'}),true);assert.match(h.toasts.at(-1),/Стикер не передался/);
 assert.equal(h.paste({types:['Files']}),true);assert.match(h.toasts.at(-1),/не передал картинку/);
 assert.equal(h.paste({types:['text/html'],html:'<picture><source type="image/heic; codecs=apple-adaptive-glyph"><img src="https://ignored.invalid/file"></picture>'}),true);
 assert.equal(h.pasted.length,0);
 assert.equal(h.paste({text:'привет \uFFFC!'}),false); // mixed text isn't silently stripped
 h.field.value='привет \uFFFC!';h.input();const count=h.toasts.length;h.input();assert.equal(h.toasts.length,count);
 await h.submit();assert.equal(h.field.value,'привет \uFFFC!');assert.equal(h.sent.length,0);assert.equal(h.resized.length,0);
 h.field.value='\uFFFC';await h.submit();assert.equal(h.sent.length,0);h.field.value='@gpt \uFFFC';await h.submit();assert.equal(h.gpt.length,0);
 h.field.value='обычный текст';h.input();h.field.value='\uFFFC';h.input();assert.match(h.toasts.at(-1),/Стикер не передался/);
});
test('pasted files do not bypass protected/archived/recording guards or read external clipboard HTML/URLs',()=>{
 const h=harness(),f=image();h.contacts[0].e2ee_secure=1;assert.equal(h.paste({files:[f]}),true);assert.match(h.toasts.at(-1),/защищённом/);
 h.contacts[0].e2ee_secure=0;h.contacts[0].archived=true;assert.equal(h.paste({files:[f]}),true);
 h.contacts[0].archived=false;h.view.setRecording({});assert.equal(h.paste({files:[f]}),true);assert.match(h.toasts.at(-1),/заверши запись/);
 h.view.setRecording(null);assert.equal(h.paste({text:'https://external.invalid/image.png'}),false);
 assert.equal(h.paste({text:'обычный текст',types:['text/html'],html:'<img src="https://external.invalid/image.png">'}),false);assert.equal(h.pasted.length,0);assert.equal(h.sent.length,0);
 assert.doesNotMatch(code,/navigator\.clipboard|fetch\(|innerHTML|DOMParser/);
});

test('English clipboard warning does not submit a placeholder',async()=>{const h=harness('en');h.field.value='@gpt \uFFFC';await h.submit();assert.match(h.toasts.at(-1),/sticker/);assert.equal(h.sent.length,0);assert.equal(h.gpt.length,0);assert.equal(h.field.value,'@gpt \uFFFC');});
