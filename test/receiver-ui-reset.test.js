import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import {translateUi,localeCode} from '../public/i18n.js';
const app=readFileSync(new URL('../public/app.js',import.meta.url),'utf8');
const modalCode=app.slice(app.indexOf('const modalHistory=[];'),app.indexOf('function sheetCard('));
const catalogCode=app.slice(app.indexOf('// Independently gated API receiver source categories.'),app.indexOf('// Separate owner-only AI chats;'));
const screenCode=app.slice(app.indexOf('async function receiverOwnerMutation('),app.indexOf('function showSettings(){'));
const source=(id,name,active=true)=>({id:id.repeat(32),name,active,lastReceived:1,category:'service',deliveryMode:'quiet',allowedKind:'both',blockedTerms:[],priorityTerms:[]});
const defer=()=>{let resolve,reject;const promise=new Promise((a,b)=>{resolve=a;reject=b;});return {promise,resolve,reject};};
function makeNode(tag,text='',className=''){
 const classes=new Set();const e={tag,tagName:tag.toUpperCase(),textContent:text||'',className,dataset:{},attrs:{},children:[],parent:null,root:false,open:false,value:'',type:'',scrollTop:0,
  get childNodes(){return this.children;},get isConnected(){return this.root||!!this.parent?.isConnected;},
  classList:{add:x=>classes.add(x),toggle:(x,on)=>on?classes.add(x):classes.delete(x)},
  append(...items){for(const item of items){if(item.parent)item.parent.children=item.parent.children.filter(x=>x!==item);item.parent=this;this.children.push(item);}},
  replaceChildren(...items){for(const x of this.children)x.parent=null;this.children=[];this.append(...items);},
  setAttribute(k,v){this.attrs[k]=String(v);},showModal(){this.open=true;},close(){this.open=false;},
  querySelectorAll(selector){const pred=selector==='input'?x=>x.tag==='input':selector==='input[type="password"]'?x=>x.tag==='input'&&x.type==='password':()=>false;return this.children.flatMap(x=>[...(pred(x)?[x]:[]),...x.querySelectorAll(selector)]);},
  querySelector(){return null;}
 };return e;
}
const find=(e,p)=>p(e)?e:e.children.map(x=>find(x,p)).find(Boolean);
function fixture(language='ru'){
 const nodes=Object.fromEntries(['modal','modal-body','modal-title','close','app'].map(id=>[id,makeNode('div')]));nodes['modal'].root=true;nodes['modal'].append(nodes['modal-title'],nodes['modal-body']);nodes.app.hidden=false;
 let refreshes=0;const requests=[],copies=[],queued=[];
 const node=makeNode,btn=(text,fn,cl)=>({...makeNode('button',text,cl),onclick:fn});
 // Preserve actual node identity/connection semantics in button construction too.
 const realBtn=(text,fn,cl)=>{const b=makeNode('button',text,cl);b.onclick=fn;return b;};
 const context=vm.createContext({key:'owner-A',me:'A',receiverAvailable:true,receiverMutationBusy:0,homeSection:'chats',aiDialogFilter:'receiver',contactRenderSig:'',uiText:s=>translateUi(language,s),uiLocale:()=>localeCode(language),node,btn:realBtn,$:id=>nodes[id],
  cleanupMediaModal(){},aiDialogFilterBar(){},renderContacts(){refreshes++;},aiDialogFilterAllows:s=>s===context.aiDialogFilter,groupsMvpOpen:()=>false,showSettings(){},showAgentList(){},showPendingInvitations(){},showStorageSettings(){},aiDialogEntry:false,toast(){},copy:x=>copies.push(x),confirm:()=>true,
  settingsRow:(title,icon,color,fn,value)=>{const b=realBtn(title,fn,'settings-row');b.append(node('span',value));return b;},settingsGroup:(...rows)=>{const e=node('section');e.append(...rows);return e;},sheetCard:(...items)=>{const e=node('section');e.append(...items);return e;},
  location:{origin:'https://local.fixture.workers.dev'},document:{hidden:false},URLSearchParams,Date,api:(path,body)=>{requests.push({path,body});const next=queued.shift();return next?next.promise:Promise.resolve(path.startsWith('receiver/feed')?{events:[]}:path==='receiver/summary'?{summary:[]}:{sources:[]});}
 });
 vm.runInContext(modalCode+'\n'+catalogCode+'\n'+screenCode+'\nglobalThis.ui={modal,back:modalBack,close:closeModal,history:()=>modalHistory,reset:resetReceiverCatalog,gate:setReceiverAvailability,catalog:()=>receiverCatalog,apply:applyReceiverCatalog,poll:refreshReceiverCatalog,feed:showReceiverFeed,sources:showReceiverSources,summary:showReceiverSummary,secret:showReceiverSecret};',context);
 return {ctx:context,ui:context.ui,nodes,queued,requests,copies,refreshes:()=>refreshes,find:p=>find(nodes['modal-body'],p)};
}
test('receiver reset clears current and suspended Summary/key screens on both languages and drops stale catalog response',async()=>{
 for(const lang of ['ru','en']){
  const f=fixture(lang),{ui,nodes}=f;const t=s=>translateUi(lang,s);
  ui.modal(t('Сводка за 24 часа'),makeNode('p','private count'));ui.gate(false);assert.equal(nodes.modal.open,false);assert.equal(nodes['modal-body'].children.length,0);
  ui.gate(true);ui.modal(t('API-приёмник'),makeNode('p','private old feed'));ui.modal(t('Настройки'),makeNode('p','settings'));assert.equal(ui.history().length,1);ui.reset();assert.equal(nodes.modal.open,false);assert.equal(ui.history().length,0);
  ui.gate(true);const pending=defer();f.queued.push(pending);const old=ui.poll(true);ui.gate(false);f.ctx.key='owner-B';ui.gate(true);pending.resolve({sources:[source('a','old owner')]});await old;assert.equal(ui.catalog().length,0);
 }
});
test('one-time receiver key may be copied/revealed before Done but never becomes a Back snapshot',async()=>{
 const f=fixture(),{ui,nodes}=f,key='a'.repeat(64),id='b'.repeat(32);
 const response={id,secret:key,path:'/ingress/v1/'+id};ui.secret(response,f.ctx.key);assert.equal(response.secret,'');
 const field=f.find(e=>e.tag==='input'&&e.type==='password');assert.ok(field);assert.equal(field.value,key);
 f.find(e=>e.textContent==='Показать ключ').onclick();assert.equal(field.type,'text');
 const copyKey=f.find(e=>e.textContent==='Скопировать ключ');copyKey.onclick();assert.deepEqual(f.copies,[key]);
 // A new screen may be triggered asynchronously while the secret is revealed.
 ui.modal('Other',makeNode('p','new screen'));
 assert.equal(field.value,'');assert.ok(!ui.history().some(x=>x.title==='Ключ источника'));ui.back();assert.equal(nodes.modal.open,false);copyKey.onclick();assert.deepEqual(f.copies,[key]);
});
test('Back into a suspended receiver list starts a fresh read; delayed prior request cannot restore old source snapshot',async()=>{
 const f=fixture(),{ui,nodes}=f;
 const old=defer();f.queued.push(old);const older=ui.sources();assert.equal(f.requests.at(-1).path,'receiver/sources');
 await ui.summary();assert.equal(nodes['modal-title'].textContent,'Сводка за 24 часа');
 const newer=defer();f.queued.push(newer);ui.back();assert.equal(f.requests.filter(r=>r.path==='receiver/sources').length,2);
 newer.resolve({sources:[source('b','Fresh source')]});await Promise.resolve();await Promise.resolve();
 old.resolve({sources:[source('a','Old source')]});await older;
 assert.deepEqual(Array.from(ui.catalog(),s=>s.name),['Fresh source']);
 assert.equal(f.find(e=>e.textContent==='Old source'),undefined);
});
test('later catalog result wins even if an older explicit list is still connected',async()=>{
 const f=fixture(),{ui}=f;const older=defer(),newer=defer();
 f.queued.push(older);const old=ui.sources();f.queued.push(newer);const poll=ui.poll(true);
 newer.resolve({sources:[source('b','Fresh source')]});await poll;
 older.resolve({sources:[source('a','Old source')]});await old;
 assert.deepEqual(Array.from(ui.catalog(),s=>s.name),['Fresh source']);
 assert.equal(f.find(e=>e.textContent==='Old source'),undefined);
});
test('late receiver clear response cannot reopen dismissed screen and detached controls never mutate',async()=>{
 const f=fixture(),{ui,nodes}=f,src=source('a','Source');
 f.queued.push({promise:Promise.resolve({events:[{source_id:src.id,event_id:'c'.repeat(32),source_name:'Source',category:'service',kind:'message',title:'title',body:'body',priority:'normal',received_at:1,read_at:null}]})},{promise:Promise.resolve({sources:[src]})});
 await ui.feed(src.id);const clear=f.find(e=>e.textContent==='Очистить ленту');assert.ok(clear);
 const pending=defer();f.queued.push(pending);const mutation=clear.onclick();assert.equal(f.requests.at(-1).path,'receiver/clear');ui.close();
 pending.resolve({ok:true});await mutation;assert.equal(nodes.modal.open,false);
 const count=f.requests.length;await clear.onclick();assert.equal(f.requests.length,count);
});

test('Done keeps the legitimate copy flow, scrubs field, closes secret and opens fresh source list; gate removal also scrubs',async()=>{
 const f=fixture(),id='d'.repeat(32),key='e'.repeat(64);f.ui.secret({id,secret:key,path:'/ingress/v1/'+id},f.ctx.key);
 const field=f.find(e=>e.tag==='input'&&e.type==='password');f.find(e=>e.textContent==='Скопировать ключ').onclick();assert.deepEqual(f.copies,[key]);
 f.find(e=>e.textContent==='Готово').onclick();assert.equal(field.value,'');assert.equal(f.nodes['modal-title'].textContent,'Источники API');assert.ok(!f.ui.history().some(x=>x.title==='Ключ источника'));await Promise.resolve();
 f.ui.secret({id,secret:key,path:'/ingress/v1/'+id},f.ctx.key);const second=f.find(e=>e.tag==='input'&&e.type==='password');f.ui.gate(false);assert.equal(second.value,'');assert.equal(f.nodes.modal.open,false);
});
test('ordinary Back preserves ordinary input, receiver feed Back reloads same source and filters without old content',async()=>{
 const f=fixture(),input=makeNode('input');input.value='ordinary draft';f.ui.modal('One',input);f.ui.modal('Two',makeNode('p','other'));f.ui.back();assert.equal(f.nodes['modal-title'].textContent,'One');assert.equal(input.value,'ordinary draft');assert.equal(input.isConnected,true);
 const src=source('b','Fixture');f.queued.push({promise:Promise.resolve({events:[]})},{promise:Promise.resolve({sources:[src]})});await f.ui.feed(src.id,{priority:'urgent',unread:'1'});await f.ui.summary();f.ui.back();
 assert.ok(f.requests.filter(r=>r.path==='receiver/feed?source='+src.id+'&priority=urgent&unread=1').length===2);await Promise.resolve();assert.equal(f.nodes['modal-title'].textContent,'API-приёмник');
});

test('connection guide copies only explicit source-specific protocol in either language, no credentials, no network',async()=>{
 for(const lang of ['ru','en']){
  const f=fixture(lang),t=s=>translateUi(lang,s),a=source('a','First'),b={...source('b','Second'),lastReceived:0},rev=source('c','Revoked',false);
  f.queued.push({promise:Promise.resolve({sources:[a,b,rev]})});await f.ui.sources();
  const row=f.find(e=>e.textContent==='Second');row.onclick();
  assert.ok(f.find(e=>e.textContent===t('Источник настроен · нет видимых событий за последние 7 дней')));
  const button=f.find(e=>e.textContent===t('Скопировать инструкцию подключения'));assert.ok(button);
  assert.equal(f.copies.length,0);const count=f.requests.length;button.onclick();
  assert.equal(f.requests.length,count);assert.equal(f.copies.length,1);
  const guide=f.copies[0],origin=f.ctx.location.origin,path='/ingress/v1/'+b.id;
  assert.ok(guide.includes('POST '+origin+path));assert.ok(guide.includes('Source ID: '+b.id));assert.ok(!guide.includes(a.id));assert.ok(!guide.includes('owner-A'));assert.ok(!guide.includes('Second'));
  assert.ok(guide.includes(['svyaz-api-receiver-v1','POST',origin,path,'<X-Svyaz-Time>','<X-Svyaz-Event>','<SHA-256 hex of exact UTF-8 body bytes>'].join('\n')));
  assert.ok(guide.includes('HMAC-SHA256'));assert.ok(guide.includes('Content-Type: application/json; charset=utf-8'));assert.ok(guide.includes('Home Assistant'));
  f.ui.apply([a,rev]);button.onclick();assert.equal(f.copies.length,1);
  f.ui.close();button.onclick();assert.equal(f.copies.length,1);
  f.queued.push({promise:Promise.resolve({sources:[a,b,rev]})});await f.ui.sources();f.find(e=>e.textContent==='Revoked').onclick();assert.equal(f.find(e=>e.textContent===t('Скопировать инструкцию подключения')),undefined);
 }
});
test('one-time screen guide never copies raw source key; stale callbacks fail after navigation or gate or owner change',()=>{
 const f=fixture(),id='d'.repeat(32),secret='f'.repeat(64),label='Скопировать инструкцию подключения';
 const open=()=>{f.ui.secret({id,secret,path:'/ingress/v1/'+id},f.ctx.key);return f.find(e=>e.textContent===label);};
 let button=open(),field=f.find(e=>e.tag==='input'&&e.type==='password');assert.equal(f.copies.length,0);button.onclick();
 assert.equal(f.copies.length,1);assert.ok(f.copies[0].includes(id));assert.ok(!f.copies[0].includes(secret));assert.equal(field.value,secret);
 f.find(e=>e.textContent==='Скопировать ключ').onclick();assert.equal(f.copies[1],secret);
 assert.equal(f.requests.length,0);f.ui.modal('Other',makeNode('p','new'));assert.equal(field.value,'');button.onclick();assert.equal(f.copies.length,2);
 button=open();f.ui.gate(false);f.ui.gate(true);button.onclick();assert.equal(f.copies.length,2);
 button=open();f.ctx.key='owner-B';button.onclick();assert.equal(f.copies.length,2);
});

test('guide gives a matching JSON example for message-only and notification-only sources, and 202 is not visibility',async()=>{
 for(const lang of ['ru','en']){
  const f=fixture(lang),a={...source('a','Messages'),allowedKind:'message'},b={...source('b','Notifications'),allowedKind:'notification'};
  f.queued.push({promise:Promise.resolve({sources:[a,b]})});await f.ui.sources();
  f.find(e=>e.textContent==='Messages').onclick();
  const button=f.find(e=>e.textContent===translateUi(lang,'Скопировать инструкцию подключения'));button.onclick();
  const g=f.copies[0],examples=g.split('\n').filter(s=>s.startsWith('{')).map(s=>JSON.parse(s));
  assert.deepEqual(examples.map(x=>x.kind).sort(),['message','notification']);
  assert.match(g,lang==='ru'?/202 — событие принято приёмником, но фильтр может скрыть его из ленты/:/202 — event received, but filters may hide it from the feed/);
  assert.match(g,lang==='ru'?/Выбери один пример с разрешённым kind/:/Choose one example with an allowed kind/);
  assert.ok(!g.includes('Messages'));assert.ok(!g.includes('owner-A'));
  f.ui.secret({id:b.id,secret:'f'.repeat(64),path:'/ingress/v1/'+b.id},f.ctx.key);
  f.find(e=>e.textContent===translateUi(lang,'Скопировать инструкцию подключения')).onclick();
  assert.equal(f.copies[1].split('\n').filter(s=>s.startsWith('{')).length,2);
  assert.ok(!f.copies[1].includes('f'.repeat(64)));
 }
});

test('actual modal Back restores group picker header and closing scrubs detached header callback',async()=>{
 const f=fixture(),n=f.nodes;n['group-picker-count']=makeNode('span');n['group-picker-next']=makeNode('button');
 let calls=0;const count=makeNode('p','2 / 24','new-compose-count'),next=makeNode('button','Далее','new-compose-next');
 next.disabled=false;next.onclick=()=>{calls++;};
 f.ui.modal('Группа',count,next);assert.equal(n['group-picker-count'].textContent,'2 / 24');assert.equal(n['group-picker-next'].hidden,false);
 await n['group-picker-next'].onclick();assert.equal(calls,1);
 f.ui.modal('Новая группа',makeNode('input'));assert.equal(n['group-picker-next'].hidden,true);assert.equal(n['group-picker-next'].onclick,null);
 f.ui.back();assert.equal(n['modal-title'].textContent,'Группа');assert.equal(n['group-picker-count'].textContent,'2 / 24');assert.equal(n['group-picker-next'].hidden,false);
 const oldAction=n['group-picker-next'].onclick;f.ui.close();assert.equal(n.modal.open,false);assert.equal(n['group-picker-next'].hidden,true);assert.equal(n['group-picker-next'].onclick,null);assert.equal(n['group-picker-count'].textContent,'');await oldAction();assert.equal(calls,1);f.ui.modal('Другая страница',makeNode('p','safe'));await oldAction();assert.equal(calls,1);
});
