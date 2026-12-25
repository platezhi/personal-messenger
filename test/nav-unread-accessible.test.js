import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
const app=readFileSync(new URL('../public/app.js',import.meta.url),'utf8'),html=readFileSync(new URL('../public/index.html',import.meta.url),'utf8');
const helper=app.slice(app.indexOf('function updateNavUnreadLabel('),app.indexOf('function updateUnread('));
test('bottom Chats icon preserves localized accessible unread count and zero/real count transitions',()=>{
 let language='ru',count=0,label='';
 const nav={setAttribute(k,v){assert.equal(k,'aria-label');label=v;}};
 const context=vm.createContext({$:id=>id==='nav-chats'?nav:null,unreadTotal:()=>count,uiText:x=>language==='ru'?x:({'Чаты':'Chats','Непрочитанных: ':'Unread: '}[x]||x)});
 vm.runInContext(helper,context);const update=()=>context.updateNavUnreadLabel();
 update();assert.equal(label,'Чаты');count=4;update();assert.equal(label,'Чаты · Непрочитанных: 4');
 language='en';update();assert.equal(label,'Chats · Unread: 4');
 context.updateNavUnreadLabel(105);assert.equal(label,'Chats · Unread: 105');count=0;update();assert.equal(label,'Chats');
 assert.match(app,/uiLanguage=next;localizeShell\(next\);updateNavUnreadLabel\(\);/);
 assert.match(app,/navBadge\.hidden=count===0;}updateNavUnreadLabel\(count\);if\(announce/);
 assert.match(html,/id="nav-unread"[^>]+hidden/);
});
