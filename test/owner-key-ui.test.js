import {test} from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFileSync} from 'node:fs';
import {translateUi} from '../public/i18n.js';
const app=readFileSync(new URL('../public/app.js',import.meta.url),'utf8');
const css=readFileSync(new URL('../public/style.css',import.meta.url),'utf8');
const section=(start,end)=>app.slice(app.indexOf(start),app.indexOf(end,app.indexOf(start)));
const line=start=>section(start,'\n');
const secret='synthetic-only-key-not-a-real-credential-123456';
class Element{
 constructor(tag,text='',cl=''){this.tagName=tag.toUpperCase();this._text=text??'';this.className=cl;this.children=[];this.parent=null;this.attrs={};this.dataset={};this.hidden=false;this.disabled=false;this.scrollTop=0;this.classList={add(){},toggle(){}};}
 get childNodes(){return this.children;}
 get textContent(){return this._text+this.children.map(c=>c.textContent).join('');}
 set textContent(v){this.replaceChildren();this._text=v;}
 get isConnected(){return !!this.root||!!this.parent?.isConnected;}
 append(...nodes){for(const n of nodes){if(n.parent)n.parent.children=n.parent.children.filter(c=>c!==n);n.parent=this;this.children.push(n);}}
 replaceChildren(...nodes){for(const c of this.children)c.parent=null;this.children=[];this._text='';this.append(...nodes);}
 contains(n){return n===this||this.children.some(c=>c.contains(n));}
 setAttribute(k,v){this.attrs[k]=v;}
 querySelector(){return null;}
 querySelectorAll(sel){return sel==='input'?this.children.flatMap(c=>[...(c.tagName==='INPUT'?[c]:[]),...c.querySelectorAll(sel)]):[];}
}
const make=(...args)=>new Element(...args);
const find=(e,fn)=>fn(e)?e:e.children.map(c=>find(c,fn)).find(Boolean);
function fixture(language='ru'){
 const uiText=x=>translateUi(language,x),root=make('main');root.root=true;
 const e={app:make('main'),modal:make('dialog'),'modal-title':make('h1'),'modal-body':make('section'),close:make('button')};
 root.append(e.app,e.modal);e.modal.append(e['modal-title'],e['modal-body'],e.close);
 const events={},windowEvents={},dialogEvents={},timers=new Map(),toasts=[],writes=[];
 let nextTimer=0,selectionClears=0;
 const selection={anchorNode:null,focusNode:null,removeAllRanges(){selectionClears++;this.anchorNode=null;this.focusNode=null;}};
 e.modal.showModal=()=>{e.modal.open=true;};e.modal.close=()=>{e.modal.open=false;dialogEvents.close?.();};e.modal.addEventListener=(name,fn)=>{const previous=dialogEvents[name];dialogEvents[name]=(...args)=>{previous?.(...args);fn(...args);};};
 const ctx=vm.createContext({key:secret,me:'Fixture Owner',syncSession:42,syncTransition:false,uiLanguage:language,uiText,$:id=>e[id],node:make,
  document:{hidden:false,addEventListener:(name,fn)=>events[name]=fn,getSelection:()=>selection},window:{addEventListener:(name,fn)=>windowEvents[name]=fn},
  setTimeout:(fn,ms)=>{const id=++nextTimer;timers.set(id,{fn,ms});return id;},clearTimeout:id=>timers.delete(id),
  cleanupMediaModal(){},syncGroupPickerHeader(){},syncGroupChatHeader(){},
  toast:t=>toasts.push(t),ownDetails:{},ownAvatarPresent:false,deepActionGlyph(){},avatarImage(){},showAgentList(){},showLanguageSettings(){},
  profileFields:()=>{const box=make('div'),field=make('input');field.value='';box.append(field);return {element:box,value:()=>({})};},
  sheetCard:(...nodes)=>{const c=make('div');c.append(...nodes);return c;},
  settingsRow:(label,icon,color,fn)=>Object.assign(make('button',label),{icon,onclick:fn}),
  settingsGroup:(...nodes)=>{const c=make('section');c.append(...nodes);return c;},
  api(){writes.push('api');throw Error('Unexpected network');},fetch(){writes.push('fetch');throw Error('Unexpected network');},
  localStorage:{setItem(){writes.push('storage');throw Error('Unexpected storage');}},
  navigator:{clipboard:{writeText(){writes.push('clipboard');throw Error('Unexpected clipboard');}}},
  syncToken:null,syncContact:null,syncLastFull:0,syncLastSeen:null,syncUnsupportedUntil:0,syncIdle:0,syncFailures:0,syncRerun:false,syncTimer:0,syncDue:0,syncActivity:0});
 vm.runInContext([
 section('const modalHistory=[];','// Mirror picker controls'),
 section('function renderModalScreen(','function sheetCard('),
 line('function btn('),section('// Personal access key is shown','let storageByChat='),
 line('function resetSyncSession(){'),
 line("$('modal').addEventListener('cancel',e=>{e.preventDefault();modalBack();});"),
 'globalThis.owner={profile:showProfile,open:showOwnerKey,back:modalBack,close:closeModal,modal,render:renderModalScreen,reset:resetSyncSession,history:modalHistory,view:()=>ownerKeyView};'
 ].join('\n'),ctx);
 const click=label=>{const b=find(e['modal-body'],x=>x.tagName==='BUTTON'&&x.textContent===uiText(label));assert.ok(b);return b.onclick();};
 const open=()=>{ctx.owner.profile();click('Личный ключ');return ctx.owner.view();};
 return {ctx,e,root,uiText,click,open,timers,toasts,writes,events,windowEvents,dialogEvents,selection,selectionClears:()=>selectionClears};
}
test('actual own-profile entry opens warning only, explicit Show reveals selectable synthetic credential, Hide clears it',()=>{
 const f=fixture();f.ctx.owner.profile();
 const row=find(f.e['modal-body'],x=>x.textContent==='Личный ключ'&&x.tagName==='BUTTON');assert.equal(row.icon,'lock');
 assert.ok(!f.root.textContent.includes(secret));row.onclick();const v=f.ctx.owner.view();assert.ok(v);
 assert.equal(v.output.textContent,'');assert.equal(v.output.hidden,true);assert.ok(!f.root.textContent.includes(secret));
 assert.match(f.root.textContent,/Любой, у кого есть личный ключ/);
 f.click('Показать личный ключ');assert.equal(v.output.textContent,secret);assert.equal(v.output.hidden,false);assert.equal(v.output.attrs['aria-label'],'Личный ключ');
 assert.ok(!JSON.stringify(v.output.attrs).includes(secret));assert.equal([...f.timers.values()][0].ms,60000);
 f.selection.anchorNode=v.output;f.click('Скрыть личный ключ');
 assert.equal(v.output.textContent,'');assert.equal(v.output.hidden,true);assert.equal(f.selectionClears(),1);assert.equal(f.timers.size,0);
 f.click('Показать личный ключ');const timeout=[...f.timers.values()][0];timeout.fn();assert.equal(v.output.textContent,'');
 assert.deepEqual(f.writes,[]);assert.match(css,/\.owner-key-screen>\.owner-key-value:not\(\[hidden\]\)\{display:block/);
});
test('close, Back, replacement and direct rendering scrub synchronously; no secret view in retained history or stale callbacks',()=>{
 for(const change of [f=>f.ctx.owner.back(),f=>f.ctx.owner.close(),f=>f.ctx.owner.modal('Другой экран',make('p','safe')),f=>f.ctx.owner.render('Другой экран',[make('p','safe')]),f=>f.e.modal.close(),f=>f.dialogEvents.cancel({preventDefault(){}})]){
  const f=fixture(),v=f.open();f.click('Показать личный ключ');const stale=v.toggle.onclick,timeout=[...f.timers.values()][0].fn;change(f);
  assert.equal(v.output.textContent,'');assert.equal(f.timers.size,0);assert.equal(f.ctx.owner.view(),null);
  stale();timeout();assert.equal(v.output.textContent,'');assert.ok(!f.root.textContent.includes(secret));assert.ok(f.ctx.owner.history.every(x=>x.title!=='Личный ключ'&&x.children.every(c=>!c.textContent.includes(secret))));
 }
 const f=fixture();f.open();f.click('Показать личный ключ');f.ctx.owner.back();assert.equal(f.e['modal-title'].textContent,'Мой профиль');assert.ok(!f.root.textContent.includes(secret));
 f.click('Личный ключ');assert.equal(f.ctx.owner.view().output.textContent,'');
});
test('visibility/pagehide/session epoch transition scrub and deny old view or unauthenticated access',()=>{
 for(const change of [f=>{f.ctx.document.hidden=true;f.events.visibilitychange();},f=>f.windowEvents.pagehide(),f=>f.ctx.owner.reset()]){
  const f=fixture(),v=f.open();f.click('Показать личный ключ');change(f);assert.equal(v.output.textContent,'');assert.equal(f.ctx.owner.view(),null);v.toggle.onclick();assert.equal(v.output.textContent,'');
 }
 for(const change of [f=>{f.ctx.me='';},f=>{f.ctx.key='';},f=>{f.ctx.syncTransition=true;},f=>{f.ctx.document.hidden=true;},f=>{f.e.app.hidden=true;}]){
  const f=fixture();change(f);f.ctx.owner.open();assert.equal(f.ctx.owner.view(),null);
 }
 const f=fixture(),v=f.open();f.ctx.syncSession++;v.toggle.onclick();assert.equal(v.output.textContent,'');assert.deepEqual(f.writes,[]);
 assert.match(app,/function show\(name\)\{if\(name!=='app'&&typeof clearOwnerKeyView==='function'\)clearOwnerKeyView\(\)/);
 assert.match(app,/settingsRow\(uiText\('Выйти'\)[^\n]+resetSyncSession\(\)/);
});
test('dirty unsaved profile and stale row are blocked; English warning and label translated',()=>{
 const f=fixture('en');f.ctx.owner.profile();const field=find(f.e['modal-body'],x=>x.tagName==='INPUT'&&x.value==='Fixture Owner');field.value='Unsaved edit';f.click('Личный ключ');assert.equal(f.ctx.owner.view(),null);assert.deepEqual(f.toasts,[f.uiText('Сначала сохрани изменения профиля.')]);
 field.value='Fixture Owner';const old=find(f.e['modal-body'],x=>x.tagName==='BUTTON'&&x.icon==='lock');f.ctx.owner.modal('Other',make('p','safe'));old.onclick();assert.equal(f.ctx.owner.view(),null);
 f.ctx.owner.profile();f.click('Личный ключ');assert.match(f.root.textContent,/Anyone with your personal key can control your account/);f.click('Показать личный ключ');assert.equal(f.ctx.owner.view().output.attrs['aria-label'],'Personal key');f.click('Скрыть личный ключ');
 assert.deepEqual(f.writes,[]);
});
