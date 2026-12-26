import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import {webcrypto} from 'node:crypto';
const source=readFileSync(new URL('../public/app.js',import.meta.url),'utf8');
const css=readFileSync(new URL('../public/style.css',import.meta.url),'utf8');
const code=source.slice(source.indexOf('// Owner-marked external contact schedules.'),source.indexOf('// End owner-marked schedule helpers.'));
const start=Date.UTC(2031,2,15,8),mn=60000,agent={id:'fixture-agent',peer:'https://fixture-agent.workers.dev',last_message_at:start+mn},person={id:'fixture-person',peer:'https://fixture-person.workers.dev',last_message_at:start+mn};
const setup=()=>{let now=start+mn,key='fixture-owner',active=agent.id,sequence=0,messages=[],title='Профиль контакта',opened=true;const timers=new Map(),stored=new Map(),els=[],listeners={},contacts=[{...agent},{...person}],chatCache=new Map();
 const node=(tag,text='',className='')=>({tag,textContent:text,className,dataset:{},attrs:{},hidden:false,children:[],value:'',classList:{values:new Set(),toggle(n,v){if(v)this.values.add(n);else this.values.delete(n);},contains(n){return this.values.has(n);},remove(n){this.values.delete(n);}},append(...x){this.children.push(...x);},setAttribute(k,v){this.attrs[k]=v;}});
 const doc={hidden:false,querySelectorAll:()=>els,addEventListener:(e,fn)=>listeners[e]=fn};
 const window={addEventListener:(e,fn)=>listeners[e]=fn};
 const ctx=vm.createContext({get key(){return key;},me:'Fixture',get active(){return active;},get messages(){return messages;},contacts,chatCache,chatTag:c=>c.peer+'|tag',document:doc,window,crypto:webcrypto,TextEncoder,Date:class extends Date{static now(){return now;}},localStorage:{getItem:k=>stored.get(k)||null,setItem:(k,v)=>stored.set(k,v)},node,uiText:x=>x,contactRenderSig:'',lastSignature:'',refresh(){},api:async(path,row)=>{assert.equal(path,'contact-agent-check');return {check:{...row,marked:row.marked?1:0,revision:'a'.repeat(32)}};},renderContacts(){},renderMessages(){},toast(){},setTimeout(fn){timers.set(++sequence,fn);return sequence;},clearTimeout(id){timers.delete(id);},$:id=>id==='modal'?{open:opened}:id==='modal-title'?{textContent:title}:null,btn:(text,fn)=>Object.assign(node('button',text),{onclick:fn}),sheetCard:(...xs)=>{const x=node('section');x.append(...xs);return x;},modal:(t,...items)=>{title=t;ctx.modalItems=items;},modalBack:()=>{title='Профиль контакта';}});
 vm.runInContext(code+'\nglobalThis.helpers={agentCheckLoad,agentCheckSave,agentCheckReset,agentCheckDue,agentCheckState,agentCheckFormat,agentCheckMarker,agentCheckTick,showAgentCheckSettings,agentMarkContact,agentMarkedAvatar,agentCheckLocalInput,agentCheckApplyState,agentCheckCanImport,agentCheckWrite,agentCheckForContact};',ctx);
 return {ctx,api:ctx.helpers,contacts,chatCache,stored,els,timers,doc,listeners,setNow:v=>now=v,setKey:v=>key=v,setActive:v=>active=v,setMessages:v=>{messages=v;chatCache.set(active,{tag:contacts.find(x=>x.id===active).peer+'|tag',items:v});},marker(c,mode){const el=ctx.helpers.agentCheckMarker(c,mode);if(el)els.push(el);return el;}};
};
const outgoing=(created=start+mn,delivered=1)=>({id:'out-'+created,direction:'out',created,delivered});
const incoming=(created=start+2*mn)=>({id:'in-'+created,direction:'in',created});
const schedule={contact:agent.id,peer:agent.peer,anchor:start+5*mn,period:5};
test('owner-entered recurrence is anchored to the pending request, not rolled forward after zero',()=>{
 const f=setup(),a=f.api;assert.equal(a.agentCheckDue(schedule,start+mn),start+5*mn);assert.equal(a.agentCheckDue(schedule,start+5*mn),start+10*mn);
 assert.equal(a.agentCheckState(schedule,outgoing(),start+mn,start+4*mn).seconds,60);
 assert.equal(a.agentCheckState(schedule,outgoing(),start+mn,start+5*mn).kind,'late');assert.equal(a.agentCheckState(schedule,outgoing(),start+mn,start+12*mn).due,start+5*mn);
 assert.equal(a.agentCheckState({...schedule,period:0},outgoing(start+6*mn),start+6*mn,start+7*mn).kind,'unknown');
 assert.equal(a.agentCheckState(schedule,incoming(),start+2*mn,start+2*mn),null);
 assert.equal(a.agentCheckState(schedule,outgoing(start+mn,0),start+mn,start+mn),null);
 assert.equal(a.agentCheckState(schedule,outgoing(),start+2*mn,start+2*mn),null);
});
test('list and chat update with one local timer, stop on answer, visibility, overdue and owner reset; ordinary contact opt-out',async()=>{
 const f=setup();await f.api.agentCheckLoad();assert.equal(f.marker(f.contacts[0],'list'),null);await f.api.agentCheckSave(f.contacts[0],{anchor:schedule.anchor,period:5});
 f.setMessages([outgoing()]);const list=f.marker(f.contacts[0],'list'),chat=f.marker(f.contacts[0],'chat');assert.ok(list&&chat);assert.equal(f.marker(f.contacts[1],'list'),null);f.api.agentCheckTick();
 assert.equal(list.textContent,'04:00');assert.equal(chat.textContent,'До плановой проверки: 04:00');assert.equal(f.timers.size,1);
 f.setNow(start+2*mn);f.api.agentCheckTick();assert.equal(list.textContent,'03:00');assert.equal(f.timers.size,1);
 f.doc.hidden=true;f.listeners.visibilitychange();assert.equal(f.timers.size,0);f.doc.hidden=false;f.setNow(start+6*mn);f.listeners.visibilitychange();assert.equal(chat.textContent,'Проверка задерживается');assert.equal(f.timers.size,0);
 f.setMessages([outgoing(),incoming()]);f.contacts[0].last_message_at=start+2*mn;f.api.agentCheckTick();assert.equal(list.hidden,true);assert.equal(chat.hidden,true);assert.equal(f.timers.size,0);
 f.api.agentCheckReset();assert.equal(list.hidden,true);assert.equal(f.timers.size,0);
});
test('schedule persistence is owner namespaced, bound to original peer, clearable and rejects stale/missing cache',async()=>{
 const f=setup();await f.api.agentCheckLoad();await f.api.agentCheckSave(f.contacts[0],{anchor:schedule.anchor,period:5});const stored=[...f.stored.keys()];assert.equal(stored.length,1);assert.ok(!stored[0].includes('fixture-owner'));
 f.api.agentCheckReset();f.setKey('another-owner');await f.api.agentCheckLoad();assert.equal(f.marker(f.contacts[0],'list'),null);
 f.api.agentCheckReset();f.setKey('fixture-owner');await f.api.agentCheckLoad();const marker=f.marker(f.contacts[0],'list');assert.ok(marker);f.api.agentCheckTick();assert.equal(marker.hidden,true);
 f.contacts[0].peer='https://changed.workers.dev';assert.equal(f.marker(f.contacts[0],'list'),null);
 f.contacts[0].peer=agent.peer;await f.api.agentCheckSave(f.contacts[0],null);assert.ok(f.marker(f.contacts[0],'list'));
});
test('existing actual list and direct history render path add marker; unread badge stays distinct; no new fetch/setInterval',()=>{
 assert.match(source,/agentCheckMarker\(c,'list'\);if\(timer\)b.append\(timer\);\}[\s\S]*?if\(isChats&&c.unread\)/);
 assert.match(source,/agentCheckMarker\(c,'chat'\);if\(marker\)\{area.append\(marker\);agentCheckTick\(\);\}/);
 assert.match(source,/showAgentCheckSettings\(c,profileAnchor\)/);
 assert.match(css,/agent-check-list\{flex:0 1 auto;min-width:0;max-width:76px/);
 assert.doesNotMatch(code,/fetch\s*\(|api\s*\(|setInterval\s*\(/);
});

test('owner profile schedule sheet uses the existing settings entry; explicit save and removal; stale modal cannot mutate',async()=>{
 const f=setup();await f.api.showAgentCheckSettings(f.contacts[0]);
 const inputs=f.ctx.modalItems.flatMap(x=>x.children||[]).flatMap(x=>x.children||[]).filter(x=>x.tag==='input');
 assert.deepEqual(inputs.map(x=>x.type),['datetime-local','number','number']);
 assert.equal(inputs[0].step,'60');inputs[0].value='2031-03-15T11:56';inputs[1].value='52';inputs[2].value='30';
 const save=f.ctx.modalItems.find(x=>x.tag==='button'&&x.textContent==='Сохранить');await save.onclick();
 assert.ok(f.marker(f.contacts[0],'list'));assert.equal(f.marker(f.contacts[1],'list'),null);assert.equal([...f.stored.values()].length,1);assert.equal(JSON.parse([...f.stored.values()][0])[0].anchor,Date.parse('2031-03-15T11:56:52'));assert.equal(JSON.parse([...f.stored.values()][0])[0].period,30);
 await f.api.showAgentCheckSettings(f.contacts[0]);const dateAgain=f.ctx.modalItems.flatMap(x=>x.children||[]).flatMap(x=>x.children||[]).find(x=>x.tag==='input'&&x.type==='datetime-local');assert.equal(dateAgain.value,'2031-03-15T11:56');const secondAgain=f.ctx.modalItems.flatMap(x=>x.children||[]).flatMap(x=>x.children||[]).find(x=>x.tag==='input'&&x.attrs['aria-label']==='Секунды (0–59)');assert.equal(secondAgain.value,'52');const remove=f.ctx.modalItems.find(x=>x.textContent==='Убрать расписание');assert.ok(remove);
 f.setKey('changed-owner');await remove.onclick();assert.ok([...f.stored.values()][0].includes('fixture-agent'));f.setKey('fixture-owner');await remove.onclick();assert.ok(f.marker(f.contacts[0],'list'));
});

test('mark-only agent gets the hex avatar without an invented timer; ordinary and stale-peer avatars remain round',async()=>{
 const f=setup();await f.api.agentCheckLoad();await f.api.agentMarkContact(f.contacts[0],true);
 const unknown=f.marker(f.contacts[0],'list');assert.ok(unknown);f.setMessages([outgoing()]);f.api.agentCheckTick();assert.equal(unknown.textContent,'Нет графика');assert.equal(f.timers.size,0);const avatar={classList:{set:new Set(),toggle(n,v){if(v)this.set.add(n);else this.set.delete(n);}}};
 f.api.agentMarkedAvatar(avatar,f.contacts[0].id);assert.ok(avatar.classList.set.has('agent-contact-avatar'));
 f.api.agentMarkedAvatar(avatar,f.contacts[1].id);assert.ok(!avatar.classList.set.has('agent-contact-avatar'));
 f.api.agentMarkedAvatar(avatar,null);assert.ok(!avatar.classList.set.has('agent-contact-avatar'));
 await f.api.agentCheckSave(f.contacts[0],{anchor:schedule.anchor,period:5});assert.ok(f.marker(f.contacts[0],'list'));
 await f.api.agentCheckSave(f.contacts[0],null);assert.ok(f.marker(f.contacts[0],'list'));f.api.agentMarkedAvatar(avatar,f.contacts[0].id);assert.ok(avatar.classList.set.has('agent-contact-avatar'));
 await f.api.agentMarkContact(f.contacts[0],false);f.api.agentMarkedAvatar(avatar,f.contacts[0].id);assert.ok(!avatar.classList.set.has('agent-contact-avatar'));
 assert.match(source,/function paintAvatar\([^\n]+agentMarkedAvatar\(el,contact\)/);
 const shell=css.match(/\.agent-contact-avatar\{clip-path:polygon\(([^)]+)\)/)?.[1];assert.ok(shell);assert.equal(shell.split(',').length,32);assert.match(css,/\.agent-contact-avatar>\.avatar-photo\{width:76%;height:76%;border-radius:50%;object-fit:contain/);
});

test('gear settings remove local mark and timer via the existing owner/session guard',async()=>{
 const f=setup();await f.api.agentCheckLoad();await f.api.agentMarkContact(f.contacts[0],true);
 await f.api.showAgentCheckSettings(f.contacts[0]);const unmark=f.ctx.modalItems.find(x=>x.textContent==='Снять метку агента');assert.ok(unmark);
 f.setKey('changed-owner');await unmark.onclick();assert.ok([...f.stored.values()][0].includes('fixture-agent'));
 f.setKey('fixture-owner');await unmark.onclick();assert.deepEqual(JSON.parse([...f.stored.values()][0]),[]);
});

test('detached old profile and detached schedule form cannot mutate another same-title view',async()=>{
 const f=setup(),detached={isConnected:false};await f.api.agentCheckLoad();await f.api.showAgentCheckSettings(f.contacts[0],detached);assert.equal(f.ctx.modalItems,undefined);
 await f.api.showAgentCheckSettings(f.contacts[0],{isConnected:true});const inputs=f.ctx.modalItems.flatMap(x=>x.children||[]).flatMap(x=>x.children||[]).filter(x=>x.tag==='input');inputs[0].value='2031-03-15T11:56';inputs[1].value='52';inputs[2].value='30';inputs[0].isConnected=false;
 await f.ctx.modalItems.find(x=>x.textContent==='Сохранить').onclick();assert.equal(f.stored.size,0);
});


test('server snapshot is authoritative across devices; explicit legacy transfer is never automatic',async()=>{
 const first=setup(),second=setup();await first.api.agentCheckLoad();await second.api.agentCheckLoad();
 await first.api.agentCheckSave(first.contacts[0],{anchor:schedule.anchor,period:5});
 first.api.agentCheckApplyState({agent_checks:[]});assert.equal(first.api.agentCheckForContact(first.contacts[0]),null);assert.equal(first.api.agentCheckCanImport(first.contacts[0]),true);
 const mark={...schedule,marked:1,revision:'b'.repeat(32)};
 first.api.agentCheckApplyState({agent_checks:[mark]});second.api.agentCheckApplyState({agent_checks:[mark]});
 assert.equal(first.api.agentCheckCanImport(first.contacts[0]),false);assert.equal(second.api.agentCheckForContact(second.contacts[0]).anchor,schedule.anchor);
 const cleared={...mark,marked:0,anchor:null,period:0,revision:'c'.repeat(32)};
 first.api.agentCheckApplyState({agent_checks:[cleared]});assert.equal(first.api.agentCheckForContact(first.contacts[0]),null);assert.equal(first.api.agentCheckCanImport(first.contacts[0]),false);assert.equal(first.stored.size,1);
 second.api.agentCheckApplyState({agent_checks:[cleared]});assert.equal(second.api.agentCheckForContact(second.contacts[0]),null);
 first.api.agentCheckReset();first.setKey('another-owner');assert.equal(first.api.agentCheckForContact(first.contacts[0]),null);
});

test('explicit owner server write only: peer bound, CAS revision and no local overwrite',async()=>{
 const f=setup();await f.api.agentCheckLoad();const present={...schedule,marked:1,revision:'b'.repeat(32)};f.api.agentCheckApplyState({agent_checks:[present]});
 let sent=[];f.ctx.api=async(path,row)=>{sent.push({path,row});return {check:{...row,marked:row.marked?1:0,revision:'d'.repeat(32)}};};
 await f.api.agentCheckSave(f.contacts[0],null,present.revision);
 assert.equal(sent.length,1);assert.equal(sent[0].path,'contact-agent-check');assert.equal(sent[0].row.peer,agent.peer);assert.equal(sent[0].row.revision,present.revision);assert.equal(f.stored.size,0);
 f.setMessages([outgoing()]);const marker=f.marker(f.contacts[0],'chat');f.api.agentCheckTick();assert.equal(marker.textContent,'Расписание не задано');assert.equal(f.timers.size,0);
});


test('server last-message metadata shows a waiting list timer before history is cached; incoming and stale snapshot hide it',async()=>{
 const f=setup();await f.api.agentCheckLoad();const mark={...schedule,marked:1,revision:'b'.repeat(32),latest_created:start+mn,latest_direction:'out',latest_delivered:1};
 f.api.agentCheckApplyState({agent_checks:[mark]});const marker=f.marker(f.contacts[0],'list');assert.equal(f.chatCache.size,0);f.api.agentCheckTick();assert.equal(marker.textContent,'04:00');assert.equal(marker.hidden,false);
 f.contacts[0].last_message_at=start+2*mn;f.api.agentCheckTick();assert.equal(marker.hidden,true);
 f.api.agentCheckApplyState({agent_checks:[{...mark,latest_created:start+2*mn,latest_direction:'in'}]});f.api.agentCheckTick();assert.equal(marker.hidden,true);
});
