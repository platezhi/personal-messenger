import './ui-locale-fixture.js';
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const app=readFileSync(new URL('../public/app.js',import.meta.url),'utf8'),html=readFileSync(new URL('../public/index.html',import.meta.url),'utf8'),css=readFileSync(new URL('../public/style.css',import.meta.url),'utf8');
test('contacts then chats in actual DOM; standard login still selects chats, invitation still opens conversation',()=>{
 const nav=html.slice(html.indexOf('class="bottom-nav"'),html.indexOf('</div></aside>'));
 assert.ok(nav.indexOf('id="nav-contacts"')<nav.indexOf('id="nav-chats"'));assert.match(nav,/id="nav-chats"[^>]+aria-pressed="true"/);assert.match(nav,/id="nav-contacts"[^>]+aria-pressed="false"/);assert.ok(nav.indexOf('id="nav-unread"')>nav.indexOf('id="nav-chats"'));
 const login=app.slice(app.indexOf('async function login'),app.indexOf('function setHomeSection'));
 assert.match(login,/setHomeSection\('chats'\)/);assert.match(login,/await acceptPending\(\)/);assert.match(app.slice(app.indexOf('async function acceptPending')),/if\(c\)select\(c\)/);
});
test('header audio and video are separate from recording, block duplicates, pending/archived or removed contacts',async()=>{
 const ids=Object.fromEntries(['chat-call-actions','chat-call-audio','chat-call-video'].map(id=>[id,{}])),calls=[],toasts=[];
 const contacts=[{id:'a',peer:'fixture'},{id:'archive',peer:'fixture',archived:1},{id:'pending',peer:null}];
 const code=app.slice(app.indexOf('function updateChatCallActions('),app.indexOf('function contactProfileAvatar('));
 const f=new Function('$','contacts','active','currentCall','toast','startCall',code+'\nreturn {updateChatCallActions,setActive:v=>active=v,setCall:v=>currentCall=v};')(id=>ids[id],contacts,'a',null,t=>toasts.push(t),(...args)=>calls.push(args));
 f.updateChatCallActions(contacts[0]);assert.equal(ids['chat-call-actions'].hidden,false);
 ids['chat-call-audio'].onclick();ids['chat-call-video'].onclick();assert.deepEqual(calls.map(([c,m])=>[c.id,m]),[['a','audio'],['a','video']]);
 f.setCall({});ids['chat-call-audio'].onclick();assert.equal(toasts.length,1);f.setCall(null);
 for(const c of [contacts[1],contacts[2],undefined]){f.setActive(c?.id||'gone');f.updateChatCallActions(c);assert.equal(ids['chat-call-actions'].hidden,!c?.peer);assert.equal(ids['chat-call-audio'].hidden,true);assert.equal(ids['chat-call-video'].hidden,true);ids['chat-call-video'].onclick();}
 assert.equal(calls.length,2);assert.match(html,/id="chat-call-actions"[^>]+hidden/);assert.ok(html.indexOf('id="chat-call-video"')<html.indexOf('id="composer"'));assert.match(html,/id="voice-record"/);assert.match(html,/id="e2ee-toggle"/);assert.match(html,/id="chat-menu"/);assert.doesNotMatch(css,/\.chat-head #chat-search-toggle\{display:none\}/);assert.doesNotMatch(app,/actions.append\(action\('search'/);
});
function el(tag,text,cls){return {tag,cls,textContent:text,children:[],attrs:{},isConnected:true,get childNodes(){return this.children;},append(...x){this.children.push(...x)},setAttribute(k,v){this.attrs[k]=v;}}}
test('memory overview uses actual stored counts and bytes, leaves archived/other data read only, never deletes on opening',async()=>{
 let screen,requests=[],toasts=[];
 const contacts=[{id:'a',name:'Alpha',peer:'one'},{id:'b',name:'Beta',peer:'two',archived:1},{id:'c',name:'Empty',peer:'three'},{id:'d',name:'Pending'}],result={a:{text:{count:1,bytes:7},media:{count:1,bytes:10}},b:{text:{count:1,bytes:3},media:{count:0,bytes:0}},orphan:{text:{count:1,bytes:2},media:{count:0,bytes:0}}};
 const code=app.slice(app.indexOf('let storageByChat='),app.indexOf('// Calls use direct WebRTC'));
 const f=new Function('key','contacts','node','btn','modal','$','api','sheetCard','toast',code+'\nreturn {showStorageSettings,storageTotals};')('owner',contacts,el,(t,fn,c)=>({...el('button',t,c),onclick:fn}),(title,...children)=>{screen={title,children};},()=>({open:true}),async(path,body)=>{requests.push({path,body});return result;},(...x)=>({...el('div'),children:x}),x=>toasts.push(x));
 await f.showStorageSettings();assert.equal(screen.title,'Память и очистка');assert.deepEqual(requests,[{path:'chat-storage',body:undefined}]);assert.equal(screen.children[0].children[0].textContent,'22 Б');
 const list=screen.children.at(-1).children;assert.deepEqual(list.map(r=>r.children[0].textContent),['Alpha','Beta · архив','Empty','Другие данные']);assert.equal(list[0].attrs['aria-label'],'Очистка чата: Alpha, 17 Б');assert.equal(list[1].tag,'div');assert.equal(list[2].children[1].textContent,'0 Б');assert.equal(list[3].tag,'div');assert.equal(toasts.length,0);
});
