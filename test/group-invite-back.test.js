import {test} from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFileSync} from 'node:fs';
import {translateUi} from '../public/i18n.js';
const app=readFileSync(new URL('../public/app.js',import.meta.url),'utf8');
const take=(start,end)=>app.slice(app.indexOf(start),app.indexOf(end,app.indexOf(start)));
class E{
 constructor(tag,text='',cl=''){this.tagName=tag.toUpperCase();this.textContent=text??'';this.className=cl;this.children=[];this.dataset={};this.attrs={};this.open=false;this.value='';this.checked=false;this.scrollTop=0;this.classList={add(){},toggle(){},contains(){return false;}};}
 get childNodes(){return this.children;}
 append(...nodes){this.children.push(...nodes);}
 replaceChildren(...nodes){this.children=nodes;}
 querySelector(){return null;}
 querySelectorAll(){return [];}
 setAttribute(k,v){this.attrs[k]=v;}
}
const node=(...a)=>new E(...a),find=(e,p)=>p(e)?e:e.children.map(c=>find(c,p)).find(Boolean);
function fixture(language='ru',enabled=true){
 const uiText=s=>translateUi(language,s),elements={modal:node('dialog'),'modal-body':node('section'),'modal-title':node('h2'),close:node('button'),'update-button':node('button'),'login-error':node('p'),key:node('input')};
 elements.modal.showModal=()=>elements.modal.open=true;elements.modal.close=()=>elements.modal.open=false;
 const requests=[],toasts=[],pending=[],origin='https://fixture.workers.dev';
 let outcome={status:'active'};
 const context=vm.createContext({uiText,node,btn:(text,fn,cl)=>Object.assign(node('button',text,cl),{onclick:fn}),$:id=>elements[id],key:'synthetic-not-a-real-key',me:'Owner',location:{origin},Date,URL,URLSearchParams,
  clearTimeout(){},cleanupMediaModal(){},syncGroupPickerHeader(){},syncGroupChatHeader(){},ensureCurrentStyles:()=>Promise.resolve(),getTheme:()=> 'light',
  settingsGroup:(...rows)=>{const x=node('div');x.append(...rows);return x;},settingsRow:(label,icon,color,fn)=>Object.assign(node('button',label),{onclick:fn}),
  showProfile(){},showAgentList(){},showReceiverFeed(){},showNotifications(){},showThemeSettings(){},showStorageSettings(){},showVersionInfo(){},showAbout(){},checkUpdates(){},linkBox:()=>[],CLIENT_VERSION:'fixture',homeSection:'contacts',
  toast:t=>toasts.push(t),workerOrigin:s=>s,pendingKey:'fixture-pending',sessionStorage:{setItem:(...v)=>pending.push(v)},validInvite:s=>s,
  api:async(path,body)=>{requests.push({path,body});return outcome;}
 });
 vm.runInContext([take('const modalHistory=[];','// Mirror picker controls'),take('function renderModalScreen(','function sheetCard('),take('function showSettings(){','void startSettingsClay();'),
  take("const groupsMvpWarning=",'function groupChatAvatar('),take('function invitationEntry(beforeLogin=false){',"$('new-compose').onclick="),
  'groupsMvpEntry='+enabled+';groupsMvpKey=key;function groupsMvpView(group){groupsMvpDialog(uiText("Группы · чат"),node("p",group));}globalThis.ui={settings:showSettings,join:groupsMvpJoin,personal:invitationEntry,back:modalBack,close:closeModal,history:modalHistory};'].join('\n'),context);
 const click=text=>{const el=find(elements['modal-body'],x=>x.tagName==='BUTTON'&&x.textContent===uiText(text));assert.ok(el,text);return el.onclick();};
 const invite={v:3,contact:'a'.repeat(32),host:'https://host.workers.dev',group:'b'.repeat(32),member:'c'.repeat(32),nonce:'d'.repeat(64),recipient:origin,title:'Fixture Group',expires:Date.now()+60000};
 function fillInvite(){find(elements['modal-body'],e=>e.tagName==='TEXTAREA').value=JSON.stringify(invite);find(elements['modal-body'],e=>e.tagName==='INPUT').checked=true;}
 return {ui:context.ui,elements,click,uiText,invite,fillInvite,requests,toasts,pending,outcome:x=>outcome=x};
}
test('actual Settings invitation entry has ordinary Back in RU and EN, discarded input and no network or hidden invite in modal history',()=>{
 for(const lang of ['ru','en']){
  const f=fixture(lang);f.ui.settings();f.click('Вступить по приглашению');
  assert.equal(f.elements['modal-title'].textContent,f.uiText('Группы · приглашение'));assert.deepEqual(Array.from(f.ui.history,x=>x.title),[f.uiText('Настройки')]);
  f.fillInvite();const old=find(f.elements['modal-body'],e=>e.tagName==='TEXTAREA');
  f.ui.back();assert.equal(f.elements.modal.open,true);assert.equal(f.elements['modal-title'].textContent,f.uiText('Настройки'));assert.equal(f.ui.history.length,0);assert.deepEqual(f.requests,[]);assert.deepEqual(f.pending,[]);
  f.click('Вступить по приглашению');const fresh=find(f.elements['modal-body'],e=>e.tagName==='TEXTAREA');assert.notEqual(fresh,old);assert.equal(fresh.value,'');f.ui.back();f.ui.back();assert.equal(f.elements.modal.open,false);
 }
 const disabled=fixture('ru',false);disabled.ui.settings();assert.ok(!find(disabled.elements['modal-body'],e=>e.textContent==='Вступить по приглашению'));
});
test('rejected retry preserves the Settings origin; actual success clears it and transitions to group chat',async()=>{
 const f=fixture();f.ui.settings();f.click('Вступить по приглашению');f.fillInvite();f.outcome({code:'group_unjoined_denied',status:'rejected'});
 await f.click('Вступить');assert.equal(f.elements['modal-title'].textContent,'Группы · приглашение');assert.deepEqual(Array.from(f.ui.history,x=>x.title),['Настройки']);assert.equal(find(f.elements['modal-body'],e=>e.tagName==='TEXTAREA').value,'');
 f.ui.back();assert.equal(f.elements['modal-title'].textContent,'Настройки');assert.equal(f.requests.length,1);
 f.click('Вступить по приглашению');f.fillInvite();f.outcome({status:'active'});await f.click('Вступить');
 assert.equal(f.elements['modal-title'].textContent,'Группы · чат');assert.equal(f.ui.history.length,0);assert.equal(f.requests.length,2);
});
test('external group invite and ordinary prelogin invite retain standalone close behavior',()=>{
 const f=fixture();f.ui.settings();f.ui.join(f.invite);assert.equal(f.ui.history.length,0);f.ui.back();assert.equal(f.elements.modal.open,false);
 f.ui.personal(true);assert.equal(f.elements['modal-title'].textContent,'Подключиться по приглашению');assert.equal(f.ui.history.length,0);f.ui.back();assert.equal(f.elements.modal.open,false);assert.deepEqual(f.pending,[]);assert.deepEqual(f.requests,[]);
});
