import './ui-locale-fixture.js';
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import vm from 'node:vm';
const src=readFileSync(new URL('../public/app.js',import.meta.url),'utf8');
const enterHelper=src.slice(src.indexOf('function composerEnter('),src.indexOf('// Measure the real textarea'));
const sendIconHelper=src.slice(src.indexOf('function aiChatUseIcon('),src.indexOf('// New attachment is local'));
const code=src.slice(src.indexOf('// Optional group chat interface.'),src.indexOf("window.addEventListener('hashchange',()=>readGroupsMvpFragment"));
assert.ok(code.length>3000);
// The actual group UI depends on read helpers declared in its sibling home
// section. Execute the production helper code rather than stubbing receipts.
const unreadValid=src.slice(src.indexOf('const homeValidUnread='),src.indexOf('function homeUnreadSum('));
const unreadRead=src.slice(src.indexOf('function homeVisibleUnreadRows('),src.indexOf('function homeChatCategories('));
assert.ok(unreadValid.includes('Number.isSafeInteger')&&unreadRead.includes('function homeApplyGroupUnread'));

function element(tag,text='',className=''){return {tag,textContent:text||'',className,value:'',files:[],checked:false,open:false,childNodes:[],attrs:{},dataset:{},style:{},events:{},scrollHeight:200,scrollTop:0,clientHeight:100,append(...items){this.childNodes.push(...items);},remove(){this.removed=true;},setAttribute(k,v){this.attrs[k]=v;},before(e){this.beforeEntry=e;},replaceChildren(...items){this.childNodes=items;},addEventListener(name,fn){this.events[name]=fn;},getBoundingClientRect(){return this.rect||{left:0,right:100,top:0,bottom:60};},querySelectorAll(selector){const rows=[];function walk(e){if(selector==='[data-home-unread-seq]'&&e.dataset?.homeUnreadSeq)rows.push(e);for(const child of e.childNodes)walk(child);}walk(this);return rows;}};}
const find=(e,p)=>p(e)?e:e.childNodes.map(x=>find(x,p)).find(Boolean);
function fixture(base,letter){
 const timers=new Map(),frames=[],readJobs=[],requests=[];let seq=0;
 const origin='https://'+letter+'.group-test.workers.dev',elements={'modal':element('dialog'),'modal-title':element('h2'),contacts:element('nav')},contacts=[],local={key:letter.repeat(32),me:letter.toUpperCase()};
 const logs=[],node=element,btn=(text,fn,cl)=>({...element('button',text,cl),onclick:fn});
 function api(path,body){
  requests.push({path,body});const job=(async()=>{const res=await fetch(base+'/'+letter+'/api/'+path,{method:body===undefined?'GET':'POST',headers:{Authorization:'Bearer '+local.key,'Content-Type':'application/json'},body:body===undefined?undefined:JSON.stringify(body)});const data=await res.json();if(!res.ok)throw Object.assign(Error(data.error),{status:res.status});if(local.dropAck===path){local.dropAck=null;throw Error('synthetic lost ACK');}return data;})();
  if(path==='groups/read')readJobs.push(job);return job;
 }
 const context=vm.createContext({homeGroupUnreadSupported:false,requestAnimationFrame:fn=>{frames.push(fn);return frames.length;},uiText:globalThis.uiText,uiServerError:globalThis.uiServerError,uiLocale:globalThis.uiLocale,get key(){return local.key;},get me(){return local.me;},contacts,node,btn,uniqueContactCards:(list)=>[...new Map(list.map(c=>[c.peer,c])).values()],paintAvatar(){},avatarImage(){},invitationEntry(){},showInviteMenu(){},select(contact){local.selected=contact.id;},modal(title,...children){elements.modal.open=true;elements['modal-title'].textContent=title;elements.modal.childNodes=children;},aiDialogFilterAllows:()=>true,aiDialogFilterBar(){},renderContacts(){},contactRenderSig:'',$:id=>elements[id],api,toast:s=>logs.push(s),sheetCard:(...items)=>{const e=node('div');e.append(...items);return e;},clearModalHistory(){},cleanupMediaModal(){},closeModal(){elements.modal.open=false;elements.modal.childNodes=[];},renderModalScreen(title,children){elements.modal.open=true;elements['modal-title'].textContent=title;elements.modal.childNodes=children;},location:{origin,pathname:'/'},history:{replaceState(_a,_b,path){logs.push(path);}},document:{hidden:false,querySelector(selector){if(selector!=='#composer .send svg')return null;return {cloneNode(deep){assert.equal(deep,true);const e=element('svg');e.setAttribute('aria-hidden','true');return e;}};}},setTimeout:fn=>{timers.set(++seq,fn);return seq;},clearTimeout:n=>timers.delete(n),workerOrigin:s=>{try{const u=new URL(s);return u.protocol==='https:'&&u.hostname.endsWith('.workers.dev')&&u.pathname==='/'&&u.origin===s?s:null;}catch{return null;}},id:()=>crypto.randomUUID().replaceAll('-',''),linkBox:link=>{const e=node('input');e.value=link;return [e];},confirm:()=>true,URL,Date,JSON,crypto,TextEncoder});
 context.window={matchMedia:()=>({matches:true})};
 vm.runInContext(enterHelper+'\n'+unreadValid+'\n'+unreadRead+'\n'+sendIconHelper+'\n'+code+'\n globalThis.ui={openCompose:openNewCompose,probe:probeGroupsMvp,reset:resetGroupsMvp,available:()=>groupsMvpEntry,list:groupsMvpList,rows:()=>groupsMvpRows,join:groupsMvpJoin,decode:groupsMvpDecode,shape:groupsMvpInviteShape,link:readGroupsMvpFragment};',context);
 return {context,local,contacts,origin,api,logs,timers,requests,async flushReads(){for(const fn of frames.splice(0))fn();await Promise.all(readJobs.splice(0));await new Promise(r=>setImmediate(r));},ui:context.ui,elements,get:(tag,text)=>{const e=find(elements.modal,x=>x.tag===tag&&(!text||x.textContent===text||x.attrs['aria-label']===text));assert.ok(e,'missing '+tag+' '+text);return e;},async click(text){return this.get('button',text).onclick();},async profile(){return this.click('Настройки группы');},async init(){contacts.push(...(await api('state')).contacts);this.ui.reset();await this.ui.probe();}};
}
test('gated production group UI operations traverse real synthetic Worker entrypoints',async t=>{
 const proc=spawn(process.execPath,[new URL('../tools/groups-ui-test-server.mjs',import.meta.url).pathname],{stdio:['ignore','pipe','inherit']});t.after(async()=>{if(proc.exitCode===null){proc.kill('SIGTERM');await once(proc,'exit');}});const base=String((await once(proc.stdout,'data'))[0]).trim();assert.match(base,/^http:\/\/127\.0\.0\.1:\d+$/);
 const a=fixture(base,'a'),b=fixture(base,'b'),c=fixture(base,'c');for(const n of [a,b,c])await n.init();
 assert.equal(c.ui.available(),false);assert.equal(a.ui.available(),true);
 await a.ui.list();await a.click('Создать группу');assert.match(a.get('p').textContent,/Без сквозного шифрования/);
 a.get('input','Название группы').value='Семья';await assert.rejects(a.click('Создать'),/Подтверди предупреждение/);
 a.get('input').checked=false;find(a.elements.modal,x=>x.tag==='input'&&x.type==='checkbox').checked=true;a.local.dropAck='groups/create';await assert.rejects(a.click('Создать'),/lost ACK/);await a.click('Создать');assert.equal((await a.api('groups/list',{})).hosted.length,1);
 assert.equal(a.elements['modal-title'].textContent,'Группы · чат');
 assert.ok(!find(a.elements.modal,x=>x.tag==='button'&&['Обновить сообщения','Пригласить участника','Очистить у себя','Архивировать'].includes(x.textContent)));
 await a.profile();await a.click('Пригласить участника');assert.equal(a.get('button','Создать приглашение').disabled,true);a.get('input','B').checked=true;a.get('input','B').onchange();a.local.dropAck='groups/invite';await assert.rejects(a.click('Создать приглашение'),/lost ACK/);await a.click('Создать приглашение');
 const originalLink=a.get('input').value;await a.click('Открыть чат');await a.profile();await a.click('Пригласить участника');assert.equal(a.get('input','B · Приглашение ожидает принятия').disabled,true);
 const pendingRow=find(a.elements.modal,x=>x.className==='group-invite-pending-row');assert.ok(pendingRow);assert.ok(find(a.elements.modal,x=>x.textContent.includes('Личная переписка работает отдельно от группы')));
 const issued=a.requests.filter(x=>x.path==='groups/invite').length;await find(pendingRow,x=>x.tag==='button'&&x.textContent==='Показать ссылку').onclick();assert.equal(a.get('input').value,originalLink);assert.equal(a.requests.filter(x=>x.path==='groups/invite').length,issued);
 await a.click('Открыть чат');await a.profile();await a.click('Пригласить участника');await a.click('Обновить список');assert.equal(a.get('input','B · Приглашение ожидает принятия').disabled,true);
 const directRevoke=find(a.elements.modal,x=>x.className==='group-invite-pending-row');await find(directRevoke,x=>x.tag==='button'&&x.textContent==='Отозвать приглашение').onclick();
 assert.equal(a.get('input','B').disabled,false);assert.equal(a.requests.filter(x=>x.path==='groups/invite').length,issued);
 a.get('input','B').checked=true;a.get('input','B').onchange();await a.click('Создать приглашение');const replacement=a.get('input').value;assert.notEqual(replacement,originalLink);
 await a.click('Открыть чат');await a.profile();await a.click('Приглашения · 1');await a.click('Показать ссылку');assert.equal(a.get('input').value,replacement);
 await a.click('Открыть чат');await a.profile();await a.click('Приглашения · 1');await a.click('Отозвать приглашение');assert.ok(!find(a.elements.modal,x=>x.tag==='button'&&x.textContent==='Показать ссылку'));
 await a.click('Пригласить участника');a.get('input','B').checked=true;a.get('input','B').onchange();await a.click('Создать приглашение');assert.notEqual(a.get('input').value,originalLink);
 const link=a.get('input').value;assert.match(link,/^https:\/\/b\.group-test\.workers\.dev\/#groupJoin=/);
 const raw=new URLSearchParams(new URL(link).hash.slice(1)).get('groupJoin');const invite=JSON.parse(raw);assert.equal(Object.hasOwn(invite,'secret'),false);assert.ok(invite.nonce);assert.equal(a.ui.shape({...invite,secret:'unexpected-bearer'},b.origin,a.origin),null);assert.equal(b.ui.decode(JSON.stringify({...invite,ownerKey:'must-not-pass'})),null);assert.equal(c.ui.decode(raw),null);assert.ok(b.ui.decode(raw));assert.ok(b.ui.link(new URLSearchParams(new URL(link).hash.slice(1))));assert.equal(b.logs.at(-1),'/');
 await assert.rejects(b.click('Вступить'),/Подтверди предупреждение/);find(b.elements.modal,x=>x.tag==='input'&&x.type==='checkbox').checked=true;await b.click('Вступить');
 assert.equal(b.elements['modal-title'].textContent,'Группы · чат');
 await a.click('Открыть чат');await a.profile();await a.click('Пригласить участника');assert.equal(a.get('input','B · Уже в группе').disabled,true);await a.click('Открыть чат');const sendGlyph=a.get('button','Отправить');assert.equal(sendGlyph.textContent,'');assert.equal(sendGlyph.childNodes[0].tag,'svg');assert.equal(sendGlyph.childNodes[0].attrs['aria-hidden'],'true');const tooLong='я'.repeat(1001),draftField=a.get('textarea');draftField.value=tooLong;draftField.oninput();const sentBefore=a.requests.filter(x=>x.path==='groups/event').length;await a.click('Отправить');assert.equal(a.requests.filter(x=>x.path==='groups/event').length,sentBefore);assert.equal(draftField.value,tooLong);draftField.value='Привет всем';draftField.oninput();await a.click('Отправить');assert.equal(a.get('p','Привет всем').textContent,'Привет всем');
 await b.profile();await b.click('Обновить сообщения');assert.equal(b.get('p','Привет всем').textContent,'Привет всем');
 // Group state is read on several screens; only a genuinely visible unread
 // message in the chat may produce a real owner-authenticated receipt.
 const beforeRead=(await b.api('groups/list',{})).memberships.find(x=>x.id===invite.group);assert.equal(beforeRead.unread,1);
 const history=find(b.elements.modal,x=>x.className==='group-chat-history'),bubble=find(history,x=>x.dataset?.homeUnreadSeq&&find(x,y=>y.textContent==='Привет всем'));assert.ok(bubble);
 b.context.document.hidden=true;await b.flushReads();assert.equal(b.requests.filter(x=>x.path==='groups/read').length,0);b.context.document.hidden=false;
 bubble.rect={left:0,right:100,top:200,bottom:250};history.events.scroll();await b.flushReads();assert.equal(b.requests.filter(x=>x.path==='groups/read').length,0);
 bubble.rect={left:0,right:100,top:0,bottom:60};history.events.scroll();await b.flushReads();
 const receipts=b.requests.filter(x=>x.path==='groups/read');assert.equal(receipts.length,1);assert.deepEqual(JSON.parse(JSON.stringify(receipts[0].body)),{group:invite.group,member:invite.member,seqs:[Number(bubble.dataset.homeUnreadSeq)]});
 assert.equal((await b.api('groups/list',{})).memberships.find(x=>x.id===invite.group).unread,0);
 history.events.scroll();await b.flushReads();assert.equal(b.requests.filter(x=>x.path==='groups/read').length,1);

 b.get('textarea').value='Привет от Б';await b.click('Отправить');await a.profile();await a.click('Обновить сообщения');assert.equal(a.get('p','Привет от Б').textContent,'Привет от Б');
 // Auto-refresh group view despite unchanged personal sync revision, preserving textarea object and draft.
 const ar=await a.api('sync');const draft=a.get('textarea');draft.value='Мой черновик';draft.oninput();
 b.get('textarea').value='Новое без ручного обновления';await b.click('Отправить');
 const callback=[...a.timers.values()].at(-1);assert.ok(callback);await callback();
 assert.equal(a.get('p','Новое без ручного обновления').textContent,'Новое без ручного обновления');assert.equal(a.get('textarea'),draft);assert.equal(draft.value,'Мой черновик');assert.equal((await a.api('sync?since='+ar.token)).unchanged,true);
 // A hidden app skips a group polling request; returning to view does not drop its draft.
 a.context.document.hidden=true;await [...a.timers.values()].at(-1)();assert.equal(a.get('textarea').value,'Мой черновик');a.context.document.hidden=false;
 // No group data is written to the ordinary personal chat table, and gate remains fail-closed.
 const ordinary=await a.api('messages?contact='+a.contacts.find(x=>x.peer===b.origin).id);assert.deepEqual(ordinary.messages,[]);
 // Admin uses the actual group panel to revoke membership, then member refresh sees no send action.
 await a.profile();const memberSelect=a.get('select','Участник для управления');const member=memberSelect.childNodes.find(x=>x.textContent==='B');assert.ok(member);memberSelect.value=member.value;
 await a.click('Удалить участника');await b.profile();await b.click('Обновить сообщения');assert.ok(!find(b.elements.modal,x=>x.tag==='button'&&x.attrs['aria-label']==='Отправить'));
 // User-facing recovery of a damaged rejoin nonce: existing history remains visible after explicit rejection.
 await a.profile();await a.click('Пригласить участника');a.get('input','B').checked=true;a.get('input','B').onchange();await a.click('Создать приглашение');
 const second=JSON.parse(new URLSearchParams(new URL(a.get('input').value).hash.slice(1)).get('groupJoin')),wrong={...second,nonce:(second.nonce[0]==='0'?'1':'0')+second.nonce.slice(1)};
 b.ui.join(wrong);const checks=b.elements.modal.childNodes.filter(x=>x.tag==='label').map(x=>x.childNodes[0]);assert.equal(checks.length,2);checks.forEach(x=>x.checked=true);
 await assert.rejects(b.click('Вступить'),/Новое вступление отклонено/);
 const state=await b.api('groups/state',{group:second.group});assert.ok(state.events.some(e=>e.body.text==='Привет всем'));assert.equal(state.status,'revoked');
 b.ui.join(second);b.elements.modal.childNodes.filter(x=>x.tag==='label').map(x=>x.childNodes[0]).forEach(x=>x.checked=true);await b.click('Вступить');assert.equal(b.elements['modal-title'].textContent,'Группы · чат');
 assert.ok(find(b.elements.modal,x=>x.tag==='button'&&x.attrs['aria-label']==='Отправить'));assert.ok(!find(b.elements.modal,x=>x.tag==='p'&&x.textContent==='Привет всем'));
 a.local.key='wrong-but-long-0000000000000000000000';await assert.rejects(a.ui.list(),/Сеанс изменился/);a.ui.reset();assert.equal(a.ui.available(),false);assert.equal(a.ui.rows().length,0);assert.equal(a.elements.modal.open,false);
});

test('new compose entry creates group and individual links after explicit consent, idempotent lost ACK',async t=>{
 const proc=spawn(process.execPath,[new URL('../tools/groups-ui-test-server.mjs',import.meta.url).pathname],{stdio:['ignore','pipe','inherit']});
 t.after(async()=>{if(proc.exitCode===null){proc.kill('SIGTERM');await once(proc,'exit');}});
 const base=String((await once(proc.stdout,'data'))[0]).trim(),a=fixture(base,'a'),b=fixture(base,'b'),c=fixture(base,'c');
 for(const n of [a,b,c])await n.init();
 c.ui.openCompose();assert.ok(!find(c.elements.modal,x=>x.tag==='button'&&x.textContent==='Создать группу'));
 const html=readFileSync(new URL('../public/index.html',import.meta.url),'utf8');assert.match(html,/id="new-compose"[^>]+aria-label="Написать сообщение"/);assert.match(src,/\$\('new-compose'\)\.onclick=openHomePlus/);
 const invitation=await a.api('invite',{});await c.api('connect',{link:invitation.link});a.contacts.splice(0,a.contacts.length,...(await a.api('state')).contacts);
 c.contacts.splice(0,c.contacts.length,...(await c.api('state')).contacts);c.ui.openCompose();assert.equal(c.elements['modal-title'].textContent,'Написать сообщение');const ordinary=find(c.elements.modal,x=>x.className==='new-compose-contact');assert.ok(ordinary);await ordinary.onclick();assert.equal(c.local.selected,c.contacts.find(x=>x.peer===a.origin).id);
 a.ui.openCompose();assert.equal(a.elements['modal-title'].textContent,'Группа');
 assert.ok(!find(a.elements.modal,x=>x.tag==='button'&&['Создать группу','Добавить контакт','Пригласить'].includes(x.textContent)));
 assert.equal(a.get('button','Далее').disabled,true);await a.click('Далее');assert.equal(a.elements['modal-title'].textContent,'Группа');
 assert.ok(find(a.elements.modal,x=>x.className==='new-compose-section'&&x.textContent==='B'));
 const selected=a.get('input','B');assert.equal(find(a.elements.modal,x=>x.className==='new-compose-choice'&&x.childNodes.includes(selected)).childNodes[0],selected);
 selected.checked=true;selected.onchange();assert.equal(a.get('button','Далее').disabled,false);const second=a.get('input','C');second.checked=true;second.onchange();
 const search=a.get('input','Поиск контактов');search.value='missing';search.oninput();assert.ok(!find(a.elements.modal,x=>x.tag==='input'&&x.type==='checkbox'));
 search.value='';search.oninput();assert.equal(a.get('input','B').checked,true);
 await a.click('Далее');a.get('input','Название группы').value='Новая семья';
 await assert.rejects(a.click('Создать группу и пригласить'),/Подтверди предупреждение/);
 assert.equal((await a.api('groups/list',{})).hosted.length,0);
 find(a.elements.modal,x=>x.tag==='input'&&x.type==='checkbox').checked=true;
 a.local.dropAck='groups/create';await a.click('Создать группу и пригласить');
 assert.equal((await a.api('groups/list',{})).hosted.length,1);
 a.local.dropAck='groups/invite';await a.click('Повторить незавершённое');
 assert.equal(a.elements['modal-title'].textContent,'Группы · чат');
 assert.ok(!find(a.elements.modal,x=>x.tag==='button'&&x.textContent==='Повторить незавершённое'));
 await a.profile();await a.click('Повторить незавершённое');
 assert.equal(a.elements['modal-title'].textContent,'Группы · чат');
 await a.profile();assert.ok(!find(a.elements.modal,x=>x.tag==='button'&&x.textContent==='Повторить незавершённое'));
 await a.click('Приглашения · 2');
 const cards=a.elements.modal.childNodes.filter(x=>x.tag==='div'),origins=[];
 for(const name of ['B','C']){
  const card=cards.find(x=>find(x,y=>y.tag==='p'&&y.textContent===name));assert.ok(card);
  // The second pending link is recovered from a fresh list after each open.
  await find(card,y=>y.tag==='button'&&y.textContent==='Показать ссылку').onclick();
  const link=a.get('input').value,raw=new URLSearchParams(new URL(link).hash.slice(1)).get('groupJoin'),invite=JSON.parse(raw);origins.push(new URL(link).origin);
  const state=await a.api('groups/state',{group:invite.group});assert.equal(state.members.length,1);assert.equal(state.invitations.length,2);
  assert.deepEqual((await a.api('messages?contact='+invite.contact)).messages,[]);
  if(name==='B')assert.ok(b.ui.decode(raw));
  await a.click('Открыть чат');await a.profile();await a.click('Приглашения · 2');
  cards.splice(0,cards.length,...a.elements.modal.childNodes.filter(x=>x.tag==='div'));
 }
 assert.deepEqual(new Set(origins),new Set([b.origin,c.origin]));
 await a.click('Открыть чат');assert.equal(a.elements['modal-title'].textContent,'Группы · чат');
 // The picker is bounded at 24 distinct peers and filters pending/archived rows.
 a.contacts.push(...Array.from({length:25},(_,i)=>({id:(i+1).toString(16).padStart(32,'0'),peer:'https://p'+i+'.group-test.workers.dev',name:'P'+String(i).padStart(2,'0')})),{id:'archived',peer:'https://archived.group-test.workers.dev',name:'Archived',archived:true},{id:'pending',name:'Pending'});
 a.ui.openCompose();assert.equal(a.elements['modal-title'].textContent,'Группа');
 for(let i=0;i<25;i++){const x=a.get('input','P'+String(i).padStart(2,'0'));x.checked=true;x.onchange();assert.equal(x.checked,i<24);}
 assert.ok(!find(a.elements.modal,x=>x.attrs['aria-label']==='Archived'||x.attrs['aria-label']==='Pending'));
 assert.ok(find(a.elements.modal,x=>x.textContent==='24 / 24'));
 assert.equal((await a.api('groups/list',{})).hosted.length,1);
});

test('existing group invite picker reuses avatar rows, preserves selection under search and creates separate links only after click',async t=>{
 const proc=spawn(process.execPath,[new URL('../tools/groups-ui-test-server.mjs',import.meta.url).pathname],{stdio:['ignore','pipe','inherit']});
 t.after(async()=>{if(proc.exitCode===null){proc.kill('SIGTERM');await once(proc,'exit');}});
 const base=String((await once(proc.stdout,'data'))[0]).trim(),a=fixture(base,'a'),b=fixture(base,'b'),c=fixture(base,'c');
 for(const n of [a,b,c])await n.init();
 const invitation=await a.api('invite',{});await c.api('connect',{link:invitation.link});a.contacts.splice(0,a.contacts.length,...(await a.api('state')).contacts);
 const {group}=await a.api('groups/create',{title:'Picker contacts',consent:true});
 await a.ui.list();await a.click('Picker contacts');await a.profile();await a.click('Пригласить участника');
 const before=a.requests.filter(x=>x.path==='groups/invite').length;
 const first=a.get('input','B'),second=a.get('input','C');
 const row=find(a.elements.modal,x=>x.className==='new-compose-choice'&&x.childNodes.includes(first));
 assert.ok(row);assert.equal(row.childNodes[0].className,'avatar');assert.equal(row.childNodes.at(-1),first);assert.equal(first.type,'checkbox');
 first.checked=true;first.onchange();
 const search=a.get('input','Поиск контактов');search.value='C';search.oninput();
 assert.ok(!find(a.elements.modal,x=>x.attrs['aria-label']==='B'));
 const found=a.get('input','C');found.checked=true;found.onchange();
 search.value='missing';search.oninput();assert.ok(!find(a.elements.modal,x=>x.type==='checkbox'));assert.ok(find(a.elements.modal,x=>x.textContent==='Ничего не найдено'));
 search.value='';search.oninput();assert.equal(a.get('input','B').checked,true);assert.equal(a.get('input','C').checked,true);
 assert.equal(a.requests.filter(x=>x.path==='groups/invite').length,before);
 await a.click('Создать приглашения');
 assert.equal(a.elements['modal-title'].textContent,'Группы · приглашения');
 const outgoing=a.requests.filter(x=>x.path==='groups/invite').slice(before);
 assert.equal(outgoing.length,2);assert.notEqual(outgoing[0].body.requestId,outgoing[1].body.requestId);
 assert.deepEqual(new Set(outgoing.map(x=>x.body.contact)),new Set(a.contacts.filter(x=>[b.origin,c.origin].includes(x.peer)).map(x=>x.id)));
 const state=await a.api('groups/state',{group:group.id,after:0,invitePicker:true});
 assert.equal(state.members.length,1);assert.equal(state.invitations.length,2);
 assert.equal(state.inviteContacts.length,2);assert.ok(state.inviteContacts.every(x=>Object.keys(x).sort().join(',')==='contact,status'&&x.status==='invited'));
 assert.equal((await a.api('groups/state',{group:group.id,after:0})).inviteContacts,undefined);
 // Explicit reveal of one recipient's link only, no messages were sent.
 const card=a.elements.modal.childNodes.find(x=>x.tag==='div'&&find(x,y=>y.tag==='p'&&y.textContent==='B'));
 await find(card,x=>x.tag==='button'&&x.textContent==='Показать ссылку').onclick();
 const link=a.get('input').value,raw=new URLSearchParams(new URL(link).hash.slice(1)).get('groupJoin');
 assert.ok(b.ui.decode(raw));assert.equal(c.ui.decode(raw),null);
 for(const x of outgoing)assert.deepEqual((await a.api('messages?contact='+x.body.contact)).messages,[]);
 b.ui.join(JSON.parse(raw));find(b.elements.modal,x=>x.type==='checkbox').checked=true;await b.click('Вступить');
 const bState=await b.api('groups/state',{group:group.id,after:0,invitePicker:true});assert.equal(bState.inviteContacts,undefined);
 await a.click('Открыть чат');await a.profile();await a.click('Пригласить участника');
 assert.equal(a.get('input','B · Уже в группе').disabled,true);assert.equal(a.get('input','C · Приглашение ожидает принятия').disabled,true);
 assert.equal(a.get('button','Создать приглашение').disabled,true);
});

test('group picker mirrors selection and next into actual modal header without leaking into other screens',async()=>{
 const fn=src.slice(src.indexOf('function syncGroupPickerHeader('),src.indexOf('function renderModalScreen('));
 const toggles=new Map(),modal={open:true,classList:{toggle(k,v){toggles.set(k,v);}}},count={},headerNext={};
 const elements={'modal':modal,'group-picker-count':count,'group-picker-next':headerNext};let calls=0;
 const context=vm.createContext({$:id=>elements[id]});
 vm.runInContext(fn+'\n globalThis.sync=syncGroupPickerHeader;',context);
 const value={className:'new-compose-count',textContent:'0 / 24'},next={className:'new-compose-next',textContent:'Далее',disabled:true,isConnected:true,onclick:()=>{calls++;}};
 context.sync([value,next]);assert.equal(toggles.get('group-picker-screen'),true);assert.equal(count.textContent,'0 / 24');assert.equal(headerNext.disabled,true);
 value.textContent='2 / 24';next.disabled=false;context.sync([value,next]);assert.equal(count.textContent,'2 / 24');assert.equal(headerNext.disabled,false);await headerNext.onclick();assert.equal(calls,1);
 context.sync([]);assert.equal(toggles.get('group-picker-screen'),false);assert.equal(headerNext.hidden,true);assert.equal(count.hidden,true);assert.equal(headerNext.onclick,null);
 context.sync([value,next]);assert.equal(count.textContent,'2 / 24');assert.equal(headerNext.hidden,false);
 const html=readFileSync(new URL('../public/index.html',import.meta.url),'utf8');assert.match(html,/id="group-picker-count"[^>]*hidden/);assert.match(html,/id="group-picker-next"[^>]*hidden/);
});

test('group chat header slot displays group profile action only on the group chat',()=>{
 const fn=src.slice(src.indexOf('function syncGroupChatHeader('),src.indexOf('function renderModalScreen(')),slot=element('div'),toggles=new Map(),modal={classList:{toggle:(k,v)=>toggles.set(k,v)}};
 const context=vm.createContext({$:id=>id==='modal'?modal:slot});vm.runInContext(fn+'\n globalThis.sync=syncGroupChatHeader;',context);
 const profile=element('button','Group'),screen=element('section','','group-chat-screen');screen.groupHeader=profile;
 context.sync([screen]);assert.equal(slot.hidden,false);assert.equal(slot.childNodes[0],profile);assert.equal(toggles.get('group-chat-modal'),true);
 context.sync([]);assert.equal(slot.hidden,true);assert.equal(slot.childNodes.length,0);assert.equal(toggles.get('group-chat-modal'),false);
 assert.ok(!src.includes("list.append(btn(uiText('Управление группами')"));
});

test('existing group invite picker keeps full intrinsic list height in the scrolling sheet and a distinct searchable input',()=>{
 const css=readFileSync(new URL('../public/style.css',import.meta.url),'utf8');
 assert.match(css,/#modal\.detail-sheet #modal-body:has\(>\.group-invite-list\)\{grid-auto-rows:max-content\}/);
 assert.match(css,/#modal \.group-invite-search\{[^}]*background:var\(--panel\)[^}]*min-height:44px[^}]*font-size:16px/);
 // The constraint belongs to this sheet only; normal group creation and all other modals keep their existing layout.
 const picker=src.slice(src.indexOf('async function groupsMvpInviteScreen('),src.indexOf('async function groupsMvpPendingInvites('));
 assert.match(picker,/groupsComposeSearch\(list,/);
 assert.match(picker,/groupsMvpDialog\(title,[\s\S]*search,pendingNote,list,count,create,pending,refresh/);
});
