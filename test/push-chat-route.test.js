import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
const worker=readFileSync(new URL('../src/worker.js',import.meta.url),'utf8');
const app=readFileSync(new URL('../public/app.js',import.meta.url),'utf8');
const a='a'.repeat(32),b='b'.repeat(32),origin='https://owner.workers.dev';
const sw=JSON.parse(worker.slice(worker.indexOf('const pushScript=')+17,worker.indexOf('\nconst bytes=')).replace(/;$/,''));
function setupSW(clients=[]){
 const events={},notifications=[],opened=[],badges=[];
 const self={location:{origin},navigator:{setAppBadge:n=>badges.push(n)},registration:{showNotification:async(title,options)=>notifications.push({title,...options})},clients:{matchAll:async()=>clients,openWindow:async url=>opened.push(url)},addEventListener:(name,fn)=>events[name]=fn};
 new Function('self','URL',sw)(self,URL);
 const trigger=async(name,properties)=>{let work;events[name]({...properties,waitUntil:p=>work=p});await work;};
 return {trigger,notifications,opened,badges};
}
test('push data remains generic; two chat notifications keep independent targets',async()=>{
 const h=setupSW();for(const contact of [a,b])await h.trigger('push',{data:{json:()=>({count:2,contact,text:'secret',name:'private'})}});
 assert.equal(h.notifications.length,2);
 assert.notEqual(h.notifications[0].tag,h.notifications[1].tag);
 assert.deepEqual(h.notifications[0].data,{contact:a});
 assert.equal(h.notifications[0].body,'Новое сообщение');
 assert.ok(!JSON.stringify(h.notifications).includes('secret'));
 await h.trigger('notificationclick',{notification:{...h.notifications[0],close(){}}});
 assert.equal(h.opened[0],'/#pushChat='+a);
});
test('warm click routes existing same-origin window rather than just focusing old conversation',async()=>{
 let focus=0;const nav=[];
 const c={url:origin+'/#old',navigate:async url=>{nav.push(url);return c;},focus:async()=>focus++};
 const h=setupSW([ {url:'https://example.com/',navigate(){throw Error('wrong origin');}},c ]);
 await h.trigger('notificationclick',{notification:{data:{contact:b},close(){}}});
 assert.deepEqual(nav,[origin+'/#pushChat='+b]);assert.equal(focus,1);assert.equal(h.opened.length,0);
});
test('missing/malformed legacy click targets inbox; navigation failure messages safe route',async()=>{
 const h=setupSW();await h.trigger('notificationclick',{notification:{data:{contact:'https://evil.example/'},close(){}}});assert.deepEqual(h.opened,['/#pushInbox=1']);
 const msg=[];const c={url:origin+'/',navigate:async()=>{throw Error('unsupported');},postMessage:x=>msg.push(x),focus:async()=>{}};
 const k=setupSW([c]);await k.trigger('notificationclick',{notification:{data:{contact:a},close(){}}});assert.deepEqual(msg,[{type:'svyaz-push-open',contact:a}]);
});
function ui({logged=true,records=[{id:a,peer:'old'},{id:b,peer:'new'}]}={}){
 const code=app.slice(app.indexOf('// Open only a verified local contact'),app.indexOf('if(navigator.serviceWorker)navigator.serviceWorker.addEventListener'));
 const chosen=[],cleared=[],home=[],els={app:{hidden:!logged},modal:{open:false},back:{click(){home.push('back');}},composer:{},'chat-search-toggle':{},'e2ee-toggle':{},'chat-menu':{},'peer-name':{}};
 const f=new Function('records','logged','chosen','cleared','home','els',`let contacts=records,key=logged?'owner':'',me=logged?'owner':'',syncTransition=false,syncSession=1,active='${a}',messages=[],more=false;
 const $=id=>els[id],history={replaceState:(_a,_b,p)=>cleared.push(p)},location={pathname:'/',search:''};
 const select=(c,open)=>chosen.push([c.id,open]),refresh=async()=>{},closeModal=()=>{},setHomeSection=x=>home.push(x),setHomeChatCategory=x=>home.push(x),ordinarySelect=x=>home.push(x),updateChatCallActions=()=>{},uiText=x=>x,renderContacts=()=>{},renderMessages=()=>{};
 ${code}
 return {readPushFragment,openPendingPushRoute,queuePushRoute,login:()=>{key=me='owner';els.app.hidden=false;}};`);
 return {...f(records,logged,chosen,cleared,home,els),chosen,cleared,home};
}
test('hot and cold app routes open only exact known contact after login',async()=>{
 const h=ui();assert.equal(h.readPushFragment(new URLSearchParams('pushChat='+b)),true);await h.openPendingPushRoute();assert.deepEqual(h.chosen,[[b,true]]);assert.deepEqual(h.cleared,['/']);
 const cold=ui({logged:false});cold.readPushFragment(new URLSearchParams('pushChat='+b));assert.deepEqual(cold.chosen,[]);cold.login();await cold.openPendingPushRoute();assert.deepEqual(cold.chosen,[[b,true]]);
});
test('unknown/archived routes never open old chat or mix authentication fragments',async()=>{
 const h=ui({records:[{id:a,peer:'old'},{id:b,peer:'archived',archived:true}]});
 assert.equal(h.readPushFragment(new URLSearchParams('pushChat='+b+'&key=bad')),false);assert.deepEqual(h.cleared,[]);
 h.readPushFragment(new URLSearchParams('pushChat='+b));await h.openPendingPushRoute();await Promise.resolve();assert.deepEqual(h.chosen,[]);assert.ok(h.home.includes('back'));
});
