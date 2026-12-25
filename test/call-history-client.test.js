import './ui-locale-fixture.js';
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const app=readFileSync(new URL('../public/app.js',import.meta.url),'utf8'),html=readFileSync(new URL('../public/index.html',import.meta.url),'utf8'),css=readFileSync(new URL('../public/style.css',import.meta.url),'utf8');
const code=app.slice(app.indexOf('// Owner-only call history metadata.'),app.indexOf('// One address = one contact card.'));
const contactsCode=app.slice(app.indexOf('function contactConnections('),app.indexOf('function contactCallBytes('));
const a={id:'a'.repeat(32),name:'Первый',peer:'https://synthetic.invalid',avatar_present:0},b={id:'b'.repeat(32),name:'Второй',peer:'https://archived.invalid',archived:1},c={id:'c'.repeat(32),name:'Ожидает'},d={id:'d'.repeat(32),name:'Другой',peer:'https://other.invalid'};
const base={contact:a.id,direction:'in',mode:'audio',created:1700000000000,signaled_at:1700000000000,answered_at:null,connected_at:null,ended_at:null,connected_ms:null,outcome:null};
const row=(n,extra={})=>({...base,callId:n.toString(16).padStart(32,'0'),...extra});
function el(tag,text,cl){return {tag,textContent:text??'',cl,hidden:false,children:[],attrs:{},scrollTop:0,value:'',append(...x){this.children.push(...x);},replaceChildren(...x){this.children=x;},setAttribute(k,v){this.attrs[k]=String(v);}}}
function harness(rows=[]){
 let screen,requests=[],dials=[],toasts=[],closed=0,queryHook=null;
 const contacts=[a,b,c,d,{...a,id:'e'.repeat(32),name:'Дубликат',archived:1}].map(x=>({...x}));
 const elements=Object.fromEntries(['call-history-list','home-search-input','call-history-all','call-history-missed','call-history-clear','modal','modal-title'].map(id=>[id,el('div')]));
 const btn=(t,fn,cl)=>Object.assign(el('button',t,cl),{onclick:fn});
 const modal=(title,...children)=>{elements.modal.open=true;elements['modal-title'].textContent=title;screen={title,children};};
 const api=async(path,body)=>{requests.push({path,body});if(path==='call-history-clear'){rows=[];return {ok:true};}if(queryHook)return queryHook();return {calls:rows};};
 const client=new Function('$','node','btn','modal','api','contacts','paintAvatar','uiIcon','startCall','currentCall','toast','closeModal','homeSection','key','me','syncTransition','syncSession','document',contactsCode+code+'\nreturn {refreshCallHistory,renderCallHistory,setCallHistoryFilter,callHistoryLabel,showNewCall,resetCallHistory,setSection:v=>homeSection=v,setSession:v=>{key=v;syncSession++;},setCurrent:v=>currentCall=v};')(
  k=>elements[k],el,btn,modal,api,contacts,()=>{},(icon)=>el('svg',icon),(...args)=>dials.push(args),null,t=>toasts.push(t),()=>{closed++;elements.modal.open=false;},'calls','owner','owner',false,0,{hidden:false});
 return {client,elements,requests,dials,toasts,screen:()=>screen,closed:()=>closed,setHook:v=>queryHook=v,contacts};
}
const buttons=h=>h.elements['call-history-list'].children.filter(r=>r.cl==='call-history-row').map(r=>r.children[0]);
const label=button=>button.children[1].children[1].children[1].textContent;
test('three tabs in order; normal login remains Chats, UI styles compact and scoped to history',()=>{
 const nav=html.slice(html.indexOf('class="bottom-nav"'),html.indexOf('</div></aside>'));
 assert.ok(nav.indexOf('id="nav-contacts"')<nav.indexOf('id="nav-calls"')&&nav.indexOf('id="nav-calls"')<nav.indexOf('id="nav-chats"'));
 assert.match(nav,/id="nav-calls"[^>]+aria-pressed="false"/);assert.match(nav,/id="nav-chats"[^>]+aria-pressed="true"/);
 assert.match(app,/show\('app'\);setHomeSection\('chats'\)/);assert.match(app.slice(app.indexOf('async function acceptPending')),/if\(c\)select\(c\)/);
 assert.match(css,/\.bottom-nav\{grid-template-columns:repeat\(3,minmax\(0,1fr\)\)\}/);
 assert.match(css,/\.call-history-main>\.avatar,\.call-history-picker>\.avatar\{width:42px;height:42px/);
});
test('historical row descriptions are evidence-based; duration only when connected, filter contains only proven missed incoming',async()=>{
 const rows=[row(1,{outcome:'missed',ended_at:1700000001000}),row(2,{direction:'out',connected_at:1700000001000,connected_ms:65000,ended_at:1700000066000,mode:'video'}),row(3,{outcome:'declined'}),row(4,{direction:'out',outcome:'unanswered'}),row(5,{direction:'out',outcome:'cancelled'}),row(6,{ended_at:1700000001000}),row(7,{outcome:'failed'}),row(8,{outcome:'missed',answered_at:1700000001000})];
 const h=harness(rows);await h.client.refreshCallHistory(true);
 assert.deepEqual(buttons(h).map(label),['Пропущенный','Исходящий (1:05)','Входящий · Отклонён','Исходящий · Без ответа','Исходящий · Отменён','Входящий · Завершён, соединение не подтверждено','Входящий · Сбой','Входящий · Ответ отправлен']);
 assert.ok(buttons(h)[0].children[2].dateTime);h.elements['call-history-missed'].onclick();assert.equal(h.elements['call-history-missed'].attrs['aria-pressed'],'true');assert.equal(h.elements['call-history-missed'].attrs['aria-label'],'Пропущенные');assert.equal(h.elements['call-history-all'].attrs['aria-pressed'],'false');assert.deepEqual(buttons(h).map(label),['Пропущенный']);
 h.elements['call-history-all'].onclick();h.elements['home-search-input'].value='отсутствует';h.client.renderCallHistory();assert.equal(buttons(h).length,0);assert.equal(h.dials.length,0);
});
test('new call selection requires explicit type, filters pending/archived, and tapping history never directly dials',async()=>{
 const h=harness([row(1),row(2,{contact:b.id})]);await h.client.refreshCallHistory(true);
 assert.equal(buttons(h)[1].disabled,true);await buttons(h)[0].onclick();assert.equal(h.screen().title,'Тип звонка');assert.equal(h.dials.length,0);
 await h.screen().children.find(n=>n.cl==='deep-call-choices').children.find(n=>n.attrs['aria-label']==='Видеозвонок').onclick();assert.deepEqual(h.dials,[[a,'video']]);
 h.client.showNewCall();assert.equal(h.screen().title,'Новый звонок');assert.deepEqual(h.screen().children[0].children.map(x=>x.children[1].textContent),['Другой','Первый']);
 await h.screen().children[0].children[0].onclick();assert.equal(h.screen().title,'Тип звонка');assert.equal(h.dials.length,1);
 h.contacts.find(x=>x.id===d.id).archived=1;await h.screen().children.find(n=>n.cl==='deep-call-choices').children.find(n=>n.attrs['aria-label']==='Аудиозвонок').onclick();assert.equal(h.dials.length,1);assert.match(h.toasts.at(-1),/недоступен/);
});
test('clearing is explicit and only history API used; old session/invisible section never loads another owner',async()=>{
 const h=harness([row(1)]);await h.client.refreshCallHistory(true);
 h.elements['call-history-clear'].onclick();assert.equal(h.screen().title,'Очистить журнал звонков?');assert.equal(h.requests.filter(r=>r.path==='call-history-clear').length,0);
 await h.screen().children.find(n=>n.textContent==='Очистить').onclick();assert.deepEqual(h.requests.filter(r=>r.path==='call-history-clear'),[{path:'call-history-clear',body:{confirm:true}}]);
 assert.equal(h.closed(),1);assert.equal(buttons(h).length,0);h.client.setSection('chats');const count=h.requests.length;await h.client.refreshCallHistory(true);assert.equal(h.requests.length,count);
 const other=harness([]);let release;other.setHook(()=>new Promise(r=>release=r));const pending=other.client.refreshCallHistory(true);other.client.setSession('other');other.client.resetCallHistory();release({calls:[row(1)]});await pending;other.client.renderCallHistory();assert.equal(buttons(other).length,0);
});
test('current groups gate and personal composer/compact contacts remain isolated from the Calls tab',()=>{
 const section=app.slice(app.indexOf('function setHomeSection('),app.indexOf('// Owner-only call history metadata.'));
 const elems=Object.fromEntries(['nav-chats','nav-calls','nav-contacts','contacts-title','home-search-input','sidebar','contacts','call-history-panel','call-history-list'].map(id=>[id,el('div')]));
 const classes=new Set();elems.sidebar.classList={toggle:(name,on)=>on?classes.add(name):classes.delete(name)};
 let refreshed=0;
 const f=new Function('$','homeSection','clearHomeSearch','refreshCallHistory','aiDialogFilterAllows','aiDialogFilterBar','aiDialogEntry',section+'\nreturn {setHomeSection};')(id=>elems[id],'chats',()=>{},()=>{refreshed++;},()=>true,()=>{},null);
 f.setHomeSection('calls');assert.equal(elems.contacts.hidden,true);assert.equal(elems['call-history-panel'].hidden,false);assert.equal(refreshed,1);assert.ok(classes.has('calls-section'));assert.ok(!classes.has('contacts-section'));
 f.setHomeSection('contacts');assert.equal(elems.contacts.hidden,false);assert.ok(classes.has('contacts-section'));
 f.setHomeSection('chats');assert.equal(elems['call-history-panel'].hidden,true);assert.equal(elems['nav-chats'].attrs['aria-pressed'],'true');
 assert.match(css,/#sidebar\.contacts-section #contacts\{--chat-list-avatar:42px/);
 assert.match(css,/#composer #message\{max-height:none;[^}]*overflow-wrap:anywhere/);
 assert.match(app,/if\(open\)\{\$\('app'\)\.classList\.add\('chat-open'\);if\(typeof ordinaryHistoryOpen==='function'\)ordinaryHistoryOpen\(\);\}resizeComposerInput\(\)/);
});


test('Calls uses icon-only all/missed filters, no duplicated new-call row, stale owner or section chooser cannot dial',async()=>{
 assert.match(html,/id="call-history-all"[^>]+class="home-unread-filter"[^>]+aria-label="Все"[^>]*><span class="home-unread-sphere green" aria-hidden="true"><\/span><\/button>/);
 assert.match(html,/id="call-history-missed"[^>]+aria-label="Пропущенные"[^>]*><span class="home-unread-sphere red" aria-hidden="true"><\/span><\/button>/);
 assert.doesNotMatch(html,/id="new-call"/);assert.match(css,/\.call-history-filters\{display:flex;align-items:center;gap:0;height:44px;flex:0 0 44px/);assert.match(css,/#sidebar.calls-section>\.list-title\{display:none\}/);assert.match(css,/#call-history-list\{padding-inline:16px[^}]+\}\s*@media\(max-width:350px\)\{\.call-history-filters\{margin-inline:12px\}#call-history-list\{padding-inline:12px\}/);
 const h=harness([row(1)]);await h.client.refreshCallHistory(true);h.client.showNewCall();const old=h.screen().children[0].children[0];h.client.setSection('contacts');await old.onclick();assert.equal(h.screen().title,'Новый звонок');assert.equal(h.dials.length,0);
 h.client.setSection('calls');h.client.showNewCall();await h.screen().children[0].children[0].onclick();const action=h.screen().children.find(n=>n.cl==='deep-call-choices').children[0];h.client.setSession('other');await action.onclick();assert.equal(h.dials.length,0);
});
