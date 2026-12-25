import {test} from 'node:test';
import assert from 'node:assert/strict';
import {initialLanguage,profileLanguage,saveLanguage,readLanguage,LANGUAGE_KEY,translateUi,translateServerError,translateAgentError,localeCode,staticShell} from '../public/i18n.js';
import {readFileSync} from 'node:fs';
const memory=initial=>{const map=new Map(Object.entries(initial||{}));return {getItem:k=>map.get(k)??null,setItem:(k,v)=>map.set(k,v),map};};
test('new setup defaults to English but existing profiles without preference keep Russian',()=>{
 const fresh=memory();assert.equal(initialLanguage(fresh),'en');assert.equal(profileLanguage(fresh,false),'en');assert.equal(profileLanguage(fresh,true),'ru');
 const existing=memory({'svyaz-key':'synthetic'});assert.equal(initialLanguage(existing),'ru');assert.equal(profileLanguage(existing,true),'ru');assert.equal(profileLanguage(existing,false),'en');
 assert.equal(readLanguage(existing),null);assert.equal(saveLanguage(existing,'en'),true);assert.equal(profileLanguage(existing,true),'en');assert.equal(initialLanguage(existing),'en');assert.equal(existing.map.get('svyaz-key'),'synthetic');
 assert.equal(saveLanguage(existing,'ru'),true);assert.equal(initialLanguage(existing),'ru');assert.equal(saveLanguage(existing,'xx'),false);assert.equal(readLanguage(existing),'ru');
 assert.equal(readLanguage(memory({[LANGUAGE_KEY]:'broken'})),null);
});
test('blocked storage is handled without clearing any profile or authentication data',()=>{
 const denied={getItem(){throw Error('storage denied')},setItem(){throw Error('storage denied')}};
 assert.equal(initialLanguage(denied),'en');assert.equal(profileLanguage(denied,true),'ru');assert.equal(saveLanguage(denied,'en'),false);
});
test('UI vocabulary and server errors translate locally, unknown diagnostics are unchanged',()=>{
 const labels=[['Контакты','Contacts'],['Чаты','Chats'],['Мой профиль','My profile'],['Язык интерфейса','Interface language'],['Сообщение…','Message…'],['Длительность записи','Recording duration'],['Входящий звонок','Incoming call'],['Приглашение','Invitation'],['Шифрование','Encryption'],['Память и очистка','Storage and cleanup']];
 for(const [ru,en] of labels){assert.equal(translateUi('en',ru),en);assert.equal(translateUi('ru',ru),ru);}
 assert.equal(translateServerError('en','Неверный личный ключ'),'Invalid personal key');
 assert.equal(translateServerError('en','Собеседник должен обновиться'),'Your contact needs to update');
 assert.equal(translateServerError('ru','Собеседник должен обновиться'),'Собеседник должен обновиться');
 assert.equal(translateServerError('en','Неизвестная ошибка 999'),'Неизвестная ошибка 999');
 assert.equal(translateUi('en','__proto__'),'__proto__');
 assert.equal(localeCode('ru'),'ru-RU');assert.equal(localeCode('en'),'en-US');
 assert.notEqual(new Date('2026-12-24T12:00:00Z').toLocaleDateString(localeCode('ru'),{month:'long'}),new Date('2026-12-24T12:00:00Z').toLocaleDateString(localeCode('en'),{month:'long'}));
});
test('static shell only translates initial app elements and restores original RU, not asynchronously inserted messages',()=>{
 const title={nodeValue:'Чаты',isConnected:true},shellAvatar={nodeValue:'С',isConnected:true},input={isConnected:true,attrs:{placeholder:'Сообщение…','aria-label':'Сообщение'},getAttribute(k){return this.attrs[k]??null},setAttribute(k,v){this.attrs[k]=v}};
 const nodes=[title,shellAvatar],document={documentElement:{},body:{querySelectorAll:()=>[input]},createTreeWalker(){let i=0;return {nextNode:()=>nodes[i++]||null}}};
 const apply=staticShell(document);
 const userMessage={nodeValue:'Чаты',isConnected:true};nodes.push(userMessage);
 apply('en');assert.equal(title.nodeValue,'Chats');assert.equal(shellAvatar.nodeValue,'S');assert.equal(input.attrs.placeholder,'Message…');assert.equal(document.documentElement.lang,'en');assert.equal(userMessage.nodeValue,'Чаты');
 apply('ru');assert.equal(title.nodeValue,'Чаты');assert.equal(shellAvatar.nodeValue,'С');assert.equal(input.attrs.placeholder,'Сообщение…');assert.equal(userMessage.nodeValue,'Чаты');
});
test('language picker only writes UI preference and protects unsent data before reload',()=>{
 const app=readFileSync(new URL('../public/app.js',import.meta.url),'utf8');
 const from=app.indexOf('function changeInterfaceLanguage'),to=app.indexOf('function showProfile',from);assert.ok(from>0&&to>from);
 const run=(o={})=>{let writes=[],reloads=0,toasts=[];const f=new Function('uiLanguage','currentCall','inlineRecord','recordUpload','mediaUploadBusy','busy','$','recordDrafts','mediaUploadDrafts','groupsMvpBusy','groupsMvpInvite','groupsMvpDraft','aiDialogBusy','aiDialogDrafts','saveLanguage','localStorage','location','toast','uiText',app.slice(from,to)+'\nreturn changeInterfaceLanguage;')('ru',o.call,o.record,o.upload,o.mediaBusy,o.busy,()=>({value:o.text||''}),new Map(o.recordDraft?[['x',1]]:[]),new Map(o.mediaDraft?[['x',1]]:[]),o.groupsBusy,o.groupInvite,o.groupDraft?{text:'group draft'}:null,new Set(o.aiBusy?['gpt']:[]),new Map(o.aiDraft?[['gpt',{text:'draft'}]]:[]),(s,l)=>{writes.push(l);return !o.denied},{},{reload(){reloads++}},x=>toasts.push(x),x=>x);f(o.language||'en');return {writes,reloads,toasts};};
 for(const o of [{call:true},{record:true},{upload:true},{mediaBusy:true},{busy:true},{text:'Черновик'},{recordDraft:true},{mediaDraft:true},{groupsBusy:true},{groupInvite:true},{groupDraft:true},{aiBusy:true},{aiDraft:true}]){const r=run(o);assert.deepEqual(r.writes,[]);assert.equal(r.reloads,0);assert.equal(r.toasts.length,1);}
 assert.deepEqual(run(),{writes:['en'],reloads:1,toasts:[]});
 assert.equal(run({denied:true}).reloads,0);assert.equal(run({language:'ru'}).reloads,0);
});
test('group status and call diagnostic localization are presentation-only, including cold-login locale change',()=>{
 const app=readFileSync(new URL('../public/app.js',import.meta.url),'utf8');
 let lang='en';const t=s=>translateUi(lang,s);
 const group=app.slice(app.indexOf('function groupStatusLabel'),app.indexOf('function groupsMvpOpen'));
 const label=new Function('uiText',group+'\nreturn groupStatusLabel;')(t);
 const row={status:'revoked'};assert.equal(label(row.status),'Revoked');assert.equal(row.status,'revoked');assert.equal(label('joining'),'Joining');assert.equal(label('toString'),'Unknown status');
 const diag=app.slice(app.indexOf('const CALL_DIAGNOSTICS='),app.indexOf('function setCallDiagnostic'));
 const format=new Function('uiText',diag+'\nreturn callDiagnosticText;')(t);
 assert.match(format('ICE-FAILED'),/^Direct connection failed\..*\[ICE-FAILED\]$/);
 lang='ru';assert.equal(label(row.status),'Отозвано');assert.match(format('ICE-FAILED'),/^Прямое соединение не удалось\..*\[ICE-FAILED\]$/);
});

test('structured provider diagnostics are distinct, localized and do not expose unknown payloads',()=>{
 for(const [code,kind,word] of [[401,'auth','rejected'],[403,'permissions','access'],[402,'billing','funds'],[429,'rate','requests'],[400,'request','format'],[404,'model','model']]){
  const v={provider:'grok',diagnostic:kind,providerStatus:code,error:'RU'};assert.match(translateAgentError('en',v),new RegExp('HTTP '+code));assert.match(translateAgentError('en',v),new RegExp(word));assert.equal(translateAgentError('ru',v),'RU');
 }
 assert.equal(translateAgentError('en',{provider:'unknown',diagnostic:'auth',error:'unknown diagnostic'}),'unknown diagnostic');
});

test('local AI/photo errors translate with an allowlisted name, not arbitrary text',()=>{
 assert.equal(translateServerError('en','Выбери доступную модель Grok в профиле'),'Choose an available Grok model in your profile');
 assert.equal(translateServerError('en','Фото повреждено или несовместимо. Выбери PNG или JPEG.'),'Photo is damaged or incompatible. Choose PNG or JPEG.');
 assert.equal(translateServerError('en','Настройки неизвестный секрет изменились'),'Настройки неизвестный секрет изменились');
});

test('call diagnostics localize the visible text without changing the stable error code',()=>{
 const app=readFileSync(new URL('../public/app.js',import.meta.url),'utf8');
 const diag=app.slice(app.indexOf('const CALL_DIAGNOSTICS='),app.indexOf('function setCallDiagnostic'));
 let language='en';const format=new Function('uiText',diag+'\nreturn callDiagnosticText;')(s=>translateUi(language,s));
 assert.match(format('ICE-FAILED'),/^Direct connection failed\..*\[ICE-FAILED\]$/);
 language='ru';assert.match(format('ICE-FAILED'),/^Прямое соединение не удалось\..*\[ICE-FAILED\]$/);
});

test('existing profile locale resolution refreshes top-level inline AI controls',()=>{
 const app=readFileSync(new URL('../public/app.js',import.meta.url),'utf8');
 const start=app.indexOf('function refreshInlineGptLabels'),end=app.indexOf("\n$('message').addEventListener('input'",start);
 assert.ok(start>0&&end>start);const code=app.slice(start,end);let language='en';
 const buttons=[{},{},{}],privateButton={};
 const refresh=new Function('gptPhotoButtons','gptPrivateButton','uiText',code+'\nreturn refreshInlineGptLabels;')(buttons,privateButton,s=>translateUi(language,s));
 refresh();assert.deepEqual([...buttons,privateButton].map(x=>x.textContent),['Latest PNG/JPEG photo','Choose photo','No photos','Private with history']);
 language='ru';refresh();assert.deepEqual([...buttons,privateButton].map(x=>x.textContent),['Последнее фото PNG/JPEG','Выбрать фото','Без фото','Лично с историей']);
 assert.match(app.slice(app.indexOf('function settleProfileLanguage'),app.indexOf('const $=')),/refreshInlineGptLabels\(\)/);
 assert.match(app,/const loginAboutButton=btn\(uiText\('Как это работает'\),showAbout,'older'\)/);
});
