import './ui-locale-fixture.js';
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import {translateUi} from '../public/i18n.js';
const app=readFileSync(new URL('../public/app.js',import.meta.url),'utf8');
const enterHelper=app.slice(app.indexOf('function composerEnter('),app.indexOf('// Measure the real textarea'));
const visibleReadHelpers=app.slice(app.indexOf('function homeVisibleUnreadRows'),app.indexOf('function homeApplyAiUnread'));
const sendIconHelper=app.slice(app.indexOf('function aiChatUseIcon('),app.indexOf('// New attachment is local'));
const code=app.slice(app.indexOf('// Optional group chat interface.'),app.indexOf("window.addEventListener('hashchange',()=>readGroupsMvpFragment"));
const gid='a'.repeat(32),other='b'.repeat(32),member='c'.repeat(32),contact='d'.repeat(32),origin='https://owner.synthetic.workers.dev';
const error=status=>Object.assign(Error('synthetic '+status),{status});
const tick=()=>new Promise(r=>setImmediate(r));
function element(tag,text='',className=''){return {tag,textContent:text||'',className,value:'',files:[],checked:false,open:false,childNodes:[],attrs:{},style:{},dataset:{},scrollHeight:100,scrollTop:0,clientHeight:50,events:{},requestSubmit(){this.onsubmit?.({preventDefault(){}});},addEventListener(t,fn){this.events[t]=fn;},querySelectorAll(sel){const all=[];const walk=e=>{if(sel==='[data-home-unread-seq]'&&e.dataset.homeUnreadSeq)all.push(e);for(const child of e.childNodes)walk(child);};walk(this);return all;},getBoundingClientRect(){const hidden=this.dataset.homeUnreadSeq==='3';return {left:0,right:100,top:hidden?200:0,bottom:hidden?250:50};},append(...items){this.childNodes.push(...items);},replaceChildren(...items){this.childNodes=items;},setAttribute(k,v){this.attrs[k]=v;},focus(){},remove(){},classList:{add(){}}};}
const find=(e,p)=>p(e)?e:e.childNodes.map(x=>find(x,p)).find(Boolean);
function fixture({gate=true,host=true,admin=true,humans=2,secondAi=false,soloDirect=true,sharedGate=false,sharedEnabled=false,unread=false}={}){
 const copies=[],forwards=[],requests=[],toasts=[],timers=new Map(),contacts=[{id:contact,name:'Person',peer:'https://peer.synthetic.workers.dev'}],local={key:'a'.repeat(32),me:'Owner',gate,host,admin,humans,secondAi,soloDirect,sharedGate,sharedEnabled,revision:sharedEnabled?1:0,defaultProvider:sharedEnabled?'gpt':null,consentedDigest:'a'.repeat(64),audienceDigest:'a'.repeat(64),rosterDigest:'b'.repeat(64),model:'mock-model',clock:0,unread},elements={'modal':element('dialog'),'modal-title':element('h2'),contacts:element('nav')};
 const serverTurns=new Map(),events=new Map([[gid,[]],[other,[]]]),roster=new Map([[gid,true],[other,false]]),names={gpt:'GPT',grok:'Grok',claude:'Claude',gemini:'Gemini',deepseek:'DeepSeek'};let counter=0;
 const config=()=>({version:1,localHostOnly:true,history:false,soloDirect:local.soloDirect,agents:[{provider:'gpt',configured:true,model:local.model,enabled:roster.get(local.currentGroup)===true},{provider:'grok',configured:local.secondAi,enabled:local.secondAi,model:'mock-grok'}]});
 const policy=()=>({version:1,enabled:local.sharedEnabled,revision:local.revision,defaultProvider:local.defaultProvider,audienceDigest:local.consentedDigest,currentAudienceDigest:local.audienceDigest,rosterDigest:local.rosterDigest,needsConsent:local.sharedEnabled&&local.consentedDigest!==local.audienceDigest,ready:local.sharedEnabled&&local.consentedDigest===local.audienceDigest});
 const api=async(path,body,timeout)=>{
  requests.push({path,body,timeout});
  if(path==='groups/list'){if(local.listDeferred)await local.listDeferred;return {hosted:[],memberships:[]};}
  if(path==='groups/hide'){const e=events.get(body.group).find(e=>e.seq===body.seq);if(e){e.hidden=true;e.body={text:''};e.unread=false;}return {hidden:true,unread:0};}
  if(path==='groups/read'){const arr=events.get(body.group)||[];for(const e of arr)if(body.seqs.includes(e.seq))e.unread=false;return {unread:arr.filter(e=>e.unread===true).length};}
  if(path==='groups/state'){const group=body.group;return {group:{id:group,title:group===gid?'Group A':'Group B',archived:false},hosted:local.host,member,members:[{id:member,name:'Owner',role:local.admin?'admin':'member'},...(local.humans>1?[{id:'e'.repeat(32),name:local.humanName||'Another human',role:'member'}]:[])],status:'active',...(local.hiddenSupported?{hiddenSupported:true}:{}),...(local.unread?{unreadSupported:true}:{}),events:events.get(group)||[],cursor:1+(events.get(group)||[]).length,clearSeq:0,more:false,invitations:[]};}
  if(path==='groups/create')return {group:{id:other}};
  if(path==='groups/invite'){local.inviteCount=(local.inviteCount||0)+1;return {invite:{group:body.group,contact:body.contact,host:origin,recipient:contacts[0].peer,member:'e'.repeat(32),nonce:'f'.repeat(32),v:1,expires:Date.now()+10000}};}
  if(path==='groups/event'){const arr=events.get(body.group);arr.push({seq:2+arr.length,kind:'message',actor:member,body:body.body,created:Date.now()});return {status:'sent'};}
  if(path.startsWith('group-ai/')){
   if(!local.gate)throw error(404);
   local.currentGroup=body.group;
   if(path==='group-ai/capabilities')return {...config(),agents:[{provider:'gpt',configured:true,model:'mock-model'}]};
   if(path==='group-ai/list')return config();
   if(path.startsWith('group-ai/shared-')){
    if(!local.sharedGate)throw error(404);
    if(path==='group-ai/shared-policy'){if(local.sharedFailure)throw error(local.sharedFailure);return policy();}
    if(path==='group-ai/shared-set'){if(body.expectedRevision!==local.revision||body.enabled&&body.audienceDigest!==local.audienceDigest)throw error(409);local.sharedEnabled=body.enabled;local.defaultProvider=body.defaultProvider;local.consentedDigest=local.audienceDigest;local.revision++;return policy();}
    if(path==='group-ai/shared-ask'){
     if(local.rejectAsk||!policy().ready||body.policyRevision!==local.revision||body.audienceDigest!==local.audienceDigest||body.rosterDigest!==local.rosterDigest)throw error(409);
     const turn={id:body.id,provider:body.provider,model:body.model,status:'answered',answer:'Synthetic private answer',created:Date.now(),shared:true};serverTurns.set(body.group,turn);
     const arr=events.get(body.group);arr.push({seq:2+arr.length,clientId:'f'.repeat(32),kind:'message',actor:member,body:{text:body.text},created:Date.now()});
     if(local.sharedPrivate){if(local.dropAsk)throw Error('lost ACK');return {turn,published:false};}
     turn.published=true;arr.push({seq:2+arr.length,clientId:body.id,kind:'message',actor:member,body:{text:'[ИИ '+names[body.provider]+' от владельца] Synthetic private answer'},created:Date.now()});
     if(local.dropAsk)throw Error('lost ACK');return {turn:null,published:true,seq:arr.at(-1).seq};
    }
   }
   if(path==='group-ai/latest'){const t=serverTurns.get(body.group);return {group:body.group,turn:t&&!t.dismissed&&!t.published&&roster.get(body.group)?{id:t.id,provider:t.provider,model:t.model,status:t.status,answer:t.answer,created:t.created,...(t.solo?{solo:true}:{}),...(t.shared?{shared:true}:{})}:null};}
   if(path==='group-ai/transcript'){const t=serverTurns.get(body.group);return {group:body.group,published:t?.published&&body.ids.includes(t.id)?[{id:t.id,provider:t.provider}]:[]};}
   if(path==='group-ai/dismiss'){const t=serverTurns.get(body.group);if(!t||t.id!==body.id)return {dismissed:false,missing:true};if(t.published)return {dismissed:false,published:true};t.dismissed=true;return {dismissed:true};}
   if(path==='group-ai/set'){roster.set(body.group,body.enabled);return {provider:body.provider,enabled:body.enabled};}
   if(path==='group-ai/ask'){if(local.pendingFailure){local.pendingFailure=false;serverTurns.set(body.group,{id:body.id,provider:body.provider,model:body.model,status:'pending',answer:null,created:Date.now()});throw Error('synthetic timeout');}if(local.rejectOpen)throw error(429);if(local.askDeferred){await local.askDeferred;}if(local.rejectAsk)throw error(409);if(body.solo&&(!local.soloDirect||local.humans!==1||local.secondAi||!local.admin))throw error(409);const turn={id:body.id,provider:body.provider,model:body.model,status:'answered',answer:'Synthetic private answer',created:Date.now(),...(body.solo?{solo:true}:{})};serverTurns.set(body.group,turn);if(body.solo){const arr=events.get(body.group);arr.push({seq:2+arr.length,clientId:'f'.repeat(32),kind:'message',actor:member,body:{text:body.text.replace(/^@[^ ]+ /,'')},created:Date.now()});}if(local.joinAfterAsk)local.humans=2;if(local.dropAsk)throw Error('lost ACK');return {turn};}
   if(path==='group-ai/publish'){const t=serverTurns.get(body.group);if(t?.published)return {published:true,seq:events.get(body.group).at(-1).seq};if(body.solo&&(!local.soloDirect||local.humans!==1||local.secondAi||!local.admin))throw error(409);if(local.stalePublish){local.stalePublish=false;throw error(409);}if(t)t.published=true;const arr=events.get(body.group);arr.push({seq:2+arr.length,clientId:body.id,kind:'message',actor:member,body:{text:'[ИИ '+names[body.provider]+' от владельца] Synthetic private answer'},created:Date.now()});if(local.dropPublish)throw Error('lost publish ACK');return {published:true,seq:arr.at(-1).seq};}
  }
  throw Error(path);
 };
 const ctx=vm.createContext({copy:async text=>copies.push(text),openMessageForwardText:(text,valid)=>forwards.push({text,valid}),homeValidUnread:n=>Number.isSafeInteger(n)&&n>=0,homeApplyGroupUnread() {},homeGroupUnreadSupported:false,homeSection:'chats',aiDialogFilter:'groups',uiText,uiServerError,uiLocale,get key(){return local.key;},get me(){return local.me;},agentInfo:Object.fromEntries(Object.entries(names).map(([p,name])=>[p,{name}])),contacts,node:element,btn:(text,fn,cl)=>({...element('button',text,cl),onclick:fn}),aiAvatar:p=>element('span',names[p],'ai-avatar'),uniqueContactCards:list=>list,get ownAvatarVersion(){return local.ownAvatarVersion||0;},get ownAvatarPresent(){return !!local.ownAvatarPresent;},paintAvatar(el,placeholder,id,version,present){el.dataset.paint=JSON.stringify({placeholder,id,version,present});el.textContent=placeholder;if(present)el.append(element('img','','avatar-photo'));},avatarImage(){},invitationEntry(){},showInviteMenu(){},select(){},syncGroupPickerHeader(){},modal(title,...children){elements.modal.open=true;elements['modal-title'].textContent=title;elements.modal.childNodes=children;},aiDialogFilterBar(){},renderContacts(){},contactRenderSig:'',$:id=>elements[id],api,toast:s=>toasts.push(s),sheetCard:(...items)=>{const e=element('div');e.append(...items);return e;},clearModalHistory(){},cleanupMediaModal(){},closeModal(){elements.modal.open=false;elements.modal.childNodes=[];},renderModalScreen(title,children){elements.modal.open=true;elements['modal-title'].textContent=title;elements.modal.childNodes=children;},location:{origin,pathname:'/'},history:{replaceState(){}},document:{hidden:false},setTimeout:fn=>{timers.set(++counter,fn);return counter;},clearTimeout:n=>timers.delete(n),workerOrigin:s=>s,id:()=>String(++counter).padStart(32,'0'),confirm:()=>true,URL,Date:class extends Date{static now(){return Date.now()+local.clock;}},JSON,crypto,TextEncoder});
 ctx.window={matchMedia:()=>({matches:local.desktop!==false})};
 vm.runInContext(enterHelper+'\n'+visibleReadHelpers+'\n'+sendIconHelper+'\n'+code+'\nglobalThis.ui={view:groupsMvpView,profile:groupsMvpProfile,pick:groupsComposePick,reset:resetGroupsMvp,probe:probeGroupsMvp,refresh:refreshHomeGroups,update: updateHomeGroups,rows:()=>groupsMvpRows,entry:()=>groupsMvpEntry,turns:()=>groupAiTurns};',ctx);
 const get=(tag,label)=>find(elements.modal,e=>e.tag===tag&&(!label||e.textContent===label||e.attrs['aria-label']===label));
 const click=async label=>{const button=get('button',label);assert.ok(button,label);return button.onclick();};
 const send=async text=>{const field=get('textarea');assert.ok(field);field.value=text;field.oninput();return click('Отправить');};
 return {ctx,ui:ctx.ui,requests,toasts,local,events,roster,serverTurns,timers,elements,get,click,send,copies,forwards,async init(){this.ui.reset();await this.ui.probe();}};
}
test('owner-host roster never fabricates group members; explicit ask is private then publish uses same id and cursor',async()=>{
 const f=fixture();await f.init();await f.ui.profile(gid);
 assert.ok(f.get('strong','ИИ на твоём сервере'));assert.ok(f.get('span','GPT · ИИ'));assert.equal(f.get('span','Grok · ИИ'),undefined);assert.equal(f.get('summary','Участники · 2').textContent,'Участники · 2');
 await f.click('Открыть чат');await f.send('@gpt private question');
 const asks=f.requests.filter(r=>r.path==='group-ai/ask');assert.equal(asks.length,1);assert.deepEqual(JSON.parse(JSON.stringify(asks[0].body)),{group:gid,provider:'gpt',id:asks[0].body.id,model:'mock-model',text:'@gpt private question',consent:true});
 assert.equal(f.events.get(gid).length,0);assert.equal(f.get('p','Synthetic private answer').textContent,'Synthetic private answer');assert.ok(f.get('small','GPT · ИИ · только тебе'));
 await f.click('Опубликовать в группе');const pub=f.requests.find(r=>r.path==='group-ai/publish');assert.equal(pub.body.id,asks[0].body.id);assert.equal(pub.body.expectedSeq,1);assert.equal(f.events.get(gid).length,1);assert.equal(f.ui.turns().size,0);
 await f.send('ordinary message');assert.equal(f.requests.filter(r=>r.path==='group-ai/ask').length,1);assert.equal(f.events.get(gid).length,2);
});
test('disabled gate and non-host or former-admin screens never expose AI; explicit lost ACK never retries or auto-publishes',async()=>{
 for(const opts of [{gate:false},{host:false},{admin:false}]){
  const f=fixture(opts);await f.init();await f.ui.profile(gid);assert.equal(f.get('strong','ИИ на твоём сервере'),undefined);await f.ui.view(gid);assert.equal(f.get('button','Спросить ИИ GPT'),undefined);if(opts.host===false||opts.admin===false)assert.equal(f.requests.filter(r=>r.path.startsWith('group-ai/')).length,0);
 }
 const f=fixture();await f.init();await f.ui.view(gid);f.local.dropAsk=true;await f.send('@gpt question');await f.send('@gpt question');
 assert.equal(f.requests.filter(r=>r.path==='group-ai/ask').length,1);assert.equal(f.requests.filter(r=>r.path==='group-ai/publish').length,0);assert.equal(f.events.get(gid).length,0);assert.equal(f.ui.turns().get(gid).status,'unknown');assert.equal(f.get('button','Опубликовать в группе'),undefined);
 f.local.gate=false;await [...f.timers.values()].at(-1)();assert.equal(f.ui.turns().size,0);assert.equal(find(f.elements.modal,e=>e.className==='group-ai-local').hidden,true);await f.send('@gpt should stay private');assert.equal(f.events.get(gid).length,0);assert.equal(f.requests.filter(r=>r.path==='group-ai/ask').length,1);
});
test('group switch and owner reset cannot expose an in-flight private answer to another group',async()=>{
 const f=fixture();await f.init();await f.ui.view(gid);let finish;f.local.askDeferred=new Promise(r=>finish=r);const pending=f.send('@gpt private');
 await tick();await f.ui.view(other);finish();await pending;assert.equal(f.get('p','Synthetic private answer'),undefined);assert.equal(f.events.get(other).length,0);assert.equal(f.requests.filter(r=>r.path==='group-ai/ask').length,1);
 f.ui.reset();f.local.key='new-owner';assert.equal(f.ui.turns().size,0);assert.equal(f.elements.modal.open,false);
});
test('confirmed capabilities select separate AI and human in group creation; distinct consent, no AI expense',async()=>{
 const f=fixture();await f.init();f.ui.pick();await tick();const ai=f.get('input','GPT · ИИ'),person=f.get('input','Person');assert.ok(ai&&person);ai.checked=true;ai.onchange();person.checked=true;person.onchange();await f.click('Далее');
 f.get('input','Название группы').value='New';assert.ok(find(f.elements.modal,e=>e.textContent.includes('Если ты единственный человек в группе и включён один ИИ')));const checks=f.elements.modal.childNodes.filter(e=>e.tag==='label').map(e=>e.childNodes[0]);assert.equal(checks.length,2);checks[0].checked=true;
 await assert.rejects(f.click('Создать группу и пригласить'),/предупреждение ИИ/);assert.equal(f.requests.filter(r=>r.path==='groups/create').length,0);checks[1].checked=true;
 await f.click('Создать группу и пригласить');assert.equal(f.requests.filter(r=>r.path==='groups/create').length,1);assert.equal(f.requests.filter(r=>r.path==='groups/invite').length,1);assert.equal(f.requests.find(r=>r.path==='groups/invite').body.contact,contact);
 const set=f.requests.find(r=>r.path==='group-ai/set');assert.equal(set.body.provider,'gpt');assert.equal(set.body.group,other);assert.equal(set.body.enabled,true);assert.equal(set.body.consent,true);assert.equal(f.requests.filter(r=>r.path==='group-ai/ask').length,0);
});

test('known invalid prompt never invokes provider or becomes a group message; lost publish ACK blocks duplicate publication',async()=>{
 const f=fixture();await f.init();await f.ui.view(gid);
 await f.send('@gpt ');await f.send('@gpt '+ 'я'.repeat(1600));await f.send('@gpt \uFFFC');assert.equal(f.requests.filter(r=>r.path==='group-ai/ask').length,0);assert.equal(f.events.get(gid).length,0);
 await f.send('@gpt question');f.local.dropPublish=true;const publish=f.get('button','Опубликовать в группе');await publish.onclick();await publish.onclick();assert.equal(f.requests.filter(r=>r.path==='group-ai/publish').length,1);assert.equal(f.events.get(gid).length,1);assert.equal(f.ui.turns().get(gid).status,'publishUnknown');assert.equal(f.get('button','Опубликовать в группе'),undefined);
});

test('lost paid ACK is recovered after fresh owner session without reasking; cross-group, published and dismissed results never reappear',async()=>{
 const f=fixture();await f.init();await f.ui.view(gid);f.local.dropAsk=true;await f.send('@gpt paid but lost ACK');assert.equal(f.ui.turns().get(gid).status,'unknown');
 f.ui.reset();await f.ui.probe();await f.ui.view(other);assert.equal(f.get('p','Synthetic private answer'),undefined);await f.ui.view(gid);
 assert.equal(f.get('p','Synthetic private answer').textContent,'Synthetic private answer');assert.equal(f.requests.filter(r=>r.path==='group-ai/ask').length,1);assert.equal(f.requests.filter(r=>r.path==='group-ai/publish').length,0);
 f.local.dropAsk=false;await f.click('Опубликовать в группе');f.ui.reset();await f.ui.probe();await f.ui.view(gid);assert.equal(find(f.elements.modal,e=>e.className==='group-ai-local-result'),undefined);assert.equal(f.events.get(gid).length,1);assert.equal(f.requests.filter(r=>r.path==='group-ai/ask').length,1);
 await f.send('@gpt another explicit request');await f.click('Закрыть результат');f.ui.reset();await f.ui.probe();await f.ui.view(gid);assert.equal(find(f.elements.modal,e=>e.className==='group-ai-local-result'),undefined);assert.equal(f.requests.filter(r=>r.path==='group-ai/ask').length,2);assert.equal(f.requests.filter(r=>r.path==='group-ai/dismiss').length,1);
 f.local.gate=false;f.ui.reset();await f.ui.probe();await f.ui.view(gid);assert.equal(find(f.elements.modal,e=>e.className==='group-ai-local').hidden,true);assert.equal(f.requests.filter(r=>r.path==='group-ai/ask').length,2);
});

test('lost publish ACK after reload is only the existing public group event, never a restored private result or re-ask',async()=>{
 const f=fixture();await f.init();await f.ui.view(gid);await f.send('@gpt one request');f.local.dropPublish=true;await f.click('Опубликовать в группе');
 f.ui.reset();await f.ui.probe();await f.ui.view(gid);
 assert.equal(find(f.elements.modal,e=>e.className==='group-ai-local-result'),undefined);assert.equal(f.get('button','Опубликовать в группе'),undefined);assert.equal(f.events.get(gid).length,1);assert.equal(f.requests.filter(r=>r.path==='group-ai/ask').length,1);assert.equal(f.requests.filter(r=>r.path==='group-ai/publish').length,1);
});

test('fresh owner session with disabled group AI never sends a provider command as public human text',async()=>{
 const f=fixture({gate:false});await f.init();await f.ui.view(gid);await f.send('@gpt private command');
 assert.equal(f.requests.filter(r=>r.path==='group-ai/ask').length,0);
 assert.equal(f.events.get(gid).length,0);
 await f.send('ordinary text');assert.equal(f.events.get(gid).length,1);
});

test('solo direct normal Send records question and publishes exactly one verified answer, no repeated button',async()=>{
 const f=fixture({humans:1});await f.init();await f.ui.view(gid);
 assert.equal(f.get('textarea').placeholder,'Сообщение для GPT');assert.equal(f.get('button','Спросить ИИ GPT'),undefined);assert.equal(f.get('small','GPT · API').hidden,false);assert.equal(find(f.elements.modal,e=>e.className==='group-ai-local').hidden,true);assert.equal(find(f.elements.modal,e=>e.className==='group-ai-direct-status').hidden,true);
 await f.send('Привет');const asks=f.requests.filter(r=>r.path==='group-ai/ask'),pub=f.requests.filter(r=>r.path==='group-ai/publish');
 assert.equal(asks.length,1);assert.equal(asks[0].body.text,'@gpt Привет');assert.equal(asks[0].body.solo,true);assert.equal(pub.length,1);assert.equal(pub[0].body.id,asks[0].body.id);assert.equal(pub[0].body.solo,true);assert.equal(pub[0].body.expectedSeq,2);
 assert.equal(f.events.get(gid).length,2);assert.equal(f.events.get(gid)[0].body.text,'Привет');assert.ok(f.get('p','Synthetic private answer'));assert.ok(f.get('small','GPT · ИИ от владельца'));assert.equal(f.get('button','Опубликовать в группе'),undefined);assert.equal(f.ui.turns().size,0);
 assert.equal(f.requests.filter(r=>r.path==='group-ai/ask').length,1);
});
test('mixed humans or multiple AIs never auto-target ordinary words; explicit names and @ stay private until manual publish',async()=>{
 for(const opts of [{humans:2},{humans:1,secondAi:true}]){
  const f=fixture(opts);await f.init();await f.ui.view(gid);await f.send('Привет');assert.equal(f.requests.filter(r=>r.path==='group-ai/ask').length,0);assert.equal(f.events.get(gid).length,1);
  await f.send('ГПТ, что думаешь?');const ask=f.requests.filter(r=>r.path==='group-ai/ask');assert.equal(ask.length,1);assert.equal(ask[0].body.text,'@gpt что думаешь?');assert.equal(ask[0].body.solo,undefined);assert.equal(f.requests.filter(r=>r.path==='group-ai/publish').length,0);assert.ok(f.get('button','Опубликовать в группе'));
 }
 const f=fixture({humans:2});await f.init();await f.ui.view(gid);await f.send('Я думаю ГПТ хорош');await f.send('Грок, привет');assert.equal(f.requests.filter(r=>r.path==='group-ai/ask').length,0);assert.equal(f.events.get(gid).length,1);
});
test('pinned direct draft survives stale group, roster, model or gate without paid call or accidental public event',async()=>{
 for(const change of [x=>x.humans=2,x=>x.secondAi=true,x=>x.model='changed',x=>x.gate=false,x=>x.admin=false]){
  const f=fixture({humans:1});await f.init();await f.ui.view(gid);const field=f.get('textarea');field.value='Private draft';field.oninput();change(f.local);await f.click('Отправить');
  assert.equal(f.requests.filter(r=>r.path==='group-ai/ask').length,0);assert.equal(f.events.get(gid).length,0);assert.equal(field.value,'Private draft');
 }
 // Poll rebuild when a human joins must retain the private draft intent.
 const f=fixture({humans:1});await f.init();await f.ui.view(gid);const field=f.get('textarea');field.value='Private before join';field.oninput();f.local.humans=2;await [...f.timers.values()].at(-1)();assert.equal(f.get('textarea').value,'Private before join');await f.click('Отправить');assert.equal(f.events.get(gid).length,0);
});
test('solo stale publish cursor retries only same publish once; lost ask ACK restores answer after reload without re-ask',async()=>{
 const f=fixture({humans:1});await f.init();await f.ui.view(gid);f.local.stalePublish=true;await f.send('Hello');const pub=f.requests.filter(r=>r.path==='group-ai/publish');assert.equal(pub.length,2);assert.equal(pub[0].body.id,pub[1].body.id);assert.equal(f.requests.filter(r=>r.path==='group-ai/ask').length,1);assert.equal(f.events.get(gid).length,2);
 const g=fixture({humans:1});await g.init();await g.ui.view(gid);g.local.dropAsk=true;await g.send('Lost ACK');assert.equal(g.events.get(gid).length,1);g.ui.reset();await g.ui.probe();await g.ui.view(gid);assert.equal(g.requests.filter(r=>r.path==='group-ai/ask').length,1);assert.equal(g.events.get(gid).length,2);assert.equal(g.get('button','Опубликовать в группе'),undefined);
});
test('group composer focus is single-border on touch and visible to keyboard/forced colors',()=>{
 const css=readFileSync(new URL('../public/style.css',import.meta.url),'utf8');assert.match(css,/group-chat-field:focus-visible\{outline:none;box-shadow:none;border-color:var\(--input-line\)\}/);assert.match(css,/@media\(hover:hover\) and \(pointer:fine\)\{#modal\.detail-sheet \.group-chat-field:focus-visible\{border-color:var\(--muted\)/);
});

test('explicit names with comma or colon, ordinary mention and real participant collision never guess or fan out',async()=>{
 for(const text of ['Грок, привет','Грок: привет']){
  const f=fixture({humans:2,secondAi:true});await f.init();await f.ui.view(gid);await f.send(text);
  const ask=f.requests.filter(r=>r.path==='group-ai/ask');assert.equal(ask.length,1);assert.equal(ask[0].body.provider,'grok');assert.equal(ask[0].body.text,'@grok привет');assert.equal(ask[0].body.named,true);assert.equal(f.requests.filter(r=>r.path==='group-ai/publish').length,0);
 }
 const f=fixture({humans:2,secondAi:true});f.local.humanName='Грок';await f.init();await f.ui.view(gid);await f.send('мы обсуждали Грока');assert.equal(f.events.get(gid).length,1);await f.send('Grok, привет');assert.equal(f.requests.filter(r=>r.path==='group-ai/ask').length,0);assert.equal(f.events.get(gid).length,1);
 await f.send('@grok привет');assert.equal(f.requests.filter(r=>r.path==='group-ai/ask').length,1);
 const disabled=fixture({humans:2});await disabled.init();await disabled.ui.view(gid);await disabled.send('Грок, привет');assert.equal(disabled.requests.filter(r=>r.path==='group-ai/ask').length,0);assert.equal(disabled.events.get(gid).length,0);
});
test('human joins after solo paid request: no automatic answer publication, prior private reply never auto-publishes',async()=>{
 const f=fixture({humans:1});await f.init();await f.ui.view(gid);f.local.joinAfterAsk=true;await f.send('Private question');assert.equal(f.requests.filter(r=>r.path==='group-ai/ask').length,1);assert.equal(f.requests.filter(r=>r.path==='group-ai/publish').length,0);assert.equal(f.events.get(gid).length,1);assert.ok(f.get('button','Опубликовать в группе'));
 const g=fixture({humans:2});await g.init();await g.ui.view(gid);await g.send('@gpt previous private');g.local.humans=1;g.ui.reset();await g.ui.probe();await g.ui.view(gid);assert.equal(g.requests.filter(r=>r.path==='group-ai/publish').length,0);assert.ok(g.get('button','Опубликовать в группе'));
});

test('known rejected ask preserves original named/plain draft; no public fallback and no automatic repeat',async()=>{
 for(const [opts,text] of [[{humans:1},'Keep this'],[{humans:2,secondAi:true},'Грок, сохрани']]){
  const f=fixture(opts);await f.init();await f.ui.view(gid);f.local.rejectAsk=true;await f.send(text);
  assert.equal(f.get('textarea').value,text);assert.equal(f.requests.filter(r=>r.path==='group-ai/ask').length,1);assert.equal(f.requests.filter(r=>r.path==='group-ai/publish').length,0);assert.equal(f.events.get(gid).length,0);assert.equal(f.ui.turns().size,0);
 }
});

test('solo direct capability defaults off independently: old explicit commands stay manual and recovered solo reply does not auto-publish',async()=>{
 const f=fixture({humans:1,soloDirect:false});await f.init();await f.ui.view(gid);assert.equal(f.get('textarea').placeholder,'Сообщение…');await f.send('ordinary old workflow');assert.equal(f.requests.filter(r=>r.path==='group-ai/ask').length,0);assert.equal(f.events.get(gid).length,1);
 await f.send('@gpt explicit');const ask=f.requests.find(r=>r.path==='group-ai/ask');assert.equal(ask.body.solo,undefined);assert.equal(f.requests.filter(r=>r.path==='group-ai/publish').length,0);assert.ok(f.get('button','Опубликовать в группе'));
 const g=fixture({humans:1});await g.init();await g.ui.view(gid);g.local.dropAsk=true;await g.send('Recover but gate off');g.local.soloDirect=false;g.ui.reset();await g.ui.probe();await g.ui.view(gid);
 assert.equal(g.requests.filter(r=>r.path==='group-ai/ask').length,1);assert.equal(g.requests.filter(r=>r.path==='group-ai/publish').length,0);assert.equal(g.events.get(gid).length,1);assert.ok(g.get('button','Опубликовать в группе'));
 const h=fixture({humans:1});await h.init();await h.ui.view(gid);const field=h.get('textarea');field.value='Pinned before opt-out';field.oninput();h.local.soloDirect=false;await [...h.timers.values()].at(-1)();await h.click('Отправить');assert.equal(h.requests.filter(r=>r.path==='group-ai/ask').length,0);assert.equal(h.events.get(gid).length,0);assert.equal(h.get('textarea').value,'Pinned before opt-out');
});


test('minimal AI header labels paid recipient before Send, keeps mixed private and stale/error notices, and hides idle panel',async()=>{
 const f=fixture({humans:2,secondAi:true});await f.init();await f.ui.view(gid);
 const label=()=>find(f.elements.modal,e=>e.className==='group-ai-recipient'),area=()=>find(f.elements.modal,e=>e.className==='group-ai-local');
 assert.equal(label().hidden,true);assert.equal(area().hidden,true);assert.equal(find(f.elements.modal,e=>e.className==='group-ai-mentions'),undefined);
 assert.ok(f.get('small','Участники · 2 · Без сквозного шифрования'));
 const field=f.get('textarea');field.value='Грок, привет';field.oninput();assert.equal(label().textContent,'Grok · API · только тебе');assert.equal(label().hidden,false);assert.equal(area().hidden,true);assert.equal(f.requests.filter(r=>r.path==='group-ai/ask').length,0);
 await f.click('Отправить');assert.ok(f.get('button','Опубликовать в группе'));assert.equal(area().hidden,false);assert.equal(f.requests.filter(r=>r.path==='group-ai/ask').length,1);
 await f.click('Закрыть результат');assert.equal(area().hidden,true);assert.equal(label().hidden,true);
 await f.ui.profile(gid);assert.ok(f.get('small','Обратись к ИИ по имени с запятой, двоеточием или через @имя. ИИ получает только текст вопроса, без истории, файлов и других чатов. API может списать средства. Ответ увидишь только ты, пока не опубликуешь его в группе.'));
 const solo=fixture({humans:1});await solo.init();await solo.ui.profile(gid);assert.ok(solo.get('small','В личной группе с одним ИИ обычная отправка адресована ему. API может списать средства. Вопрос и ответ сохраняются в истории группы. ИИ получает только текст вопроса, без истории, файлов и других чатов.'));
 await solo.ui.view(gid);assert.equal(solo.get('small','GPT · API').hidden,false);const d=solo.get('textarea');d.value='Private draft';d.oninput();solo.local.soloDirect=false;await [...solo.timers.values()].at(-1)();
 assert.equal(find(solo.elements.modal,e=>e.className==='group-ai-recipient').hidden,true);assert.equal(find(solo.elements.modal,e=>e.className==='group-ai-direct-status').hidden,false);await solo.click('Отправить');assert.equal(solo.requests.filter(r=>r.path==='group-ai/ask').length,0);assert.equal(solo.events.get(gid).length,0);
});


test('shared policy setting is separately opted in with existing configured AI; no request before confirmation',async()=>{
 const f=fixture({sharedGate:true});await f.init();await f.ui.profile(gid);
 assert.ok(f.get('strong','ИИ отвечает в переписке'));assert.equal(f.local.sharedEnabled,false);assert.equal(f.requests.filter(r=>r.path==='group-ai/shared-set').length,0);
 await f.click('Включить ответы ИИ');const setting=f.requests.filter(r=>r.path==='group-ai/shared-set').at(-1).body;
 assert.equal(setting.defaultProvider,'gpt');assert.equal(setting.audienceDigest,'a'.repeat(64));assert.equal(setting.expectedRevision,0);assert.equal(setting.consent,true);assert.equal(f.local.sharedEnabled,true);
 await f.click('Выключить ответы ИИ');assert.equal(f.local.sharedEnabled,false);assert.equal(f.requests.filter(r=>r.path==='group-ai/shared-ask').length,0);
 const off=fixture();await off.init();await off.ui.profile(gid);assert.equal(off.get('strong','ИИ отвечает в переписке'),undefined);
});

test('shared Send selects exactly one shown AI, stays ordinary for statements, and @ remains private',async()=>{
 const f=fixture({sharedGate:true,sharedEnabled:true,secondAi:true});await f.init();await f.ui.view(gid);
 const field=f.get('textarea');field.value='Что думаешь?';field.oninput();assert.equal(f.get('small','GPT · API · группе').hidden,false);
 await f.click('Отправить');const ask=f.requests.find(r=>r.path==='group-ai/shared-ask');assert.equal(ask.body.provider,'gpt');assert.equal(ask.body.route,'default');assert.equal(ask.body.policyRevision,1);assert.equal(ask.body.text,'Что думаешь?');assert.equal(f.events.get(gid).length,2);
 assert.equal(f.requests.filter(r=>r.path==='group-ai/publish').length,0);assert.ok(f.get('p','Synthetic private answer'));
 await f.send('Грок, привет');const named=f.requests.filter(r=>r.path==='group-ai/shared-ask').at(-1);assert.equal(named.body.provider,'grok');assert.equal(named.body.route,'named');assert.equal(named.body.text,'Грок, привет');assert.equal(f.events.get(gid).length,4);
 await f.send('Обычное сообщение');assert.equal(f.events.get(gid).length,5);
 await f.send('@gpt личный вопрос');assert.equal(f.requests.filter(r=>r.path==='group-ai/shared-ask').length,2);assert.equal(f.requests.filter(r=>r.path==='group-ai/ask').length,1);assert.ok(f.get('button','Опубликовать в группе'));
});

test('shared ambiguity and pinned policy/roster/audience change fail closed; explicit human mode bypasses only deliberately',async()=>{
 for(const change of [x=>x.revision++,x=>x.audienceDigest='c'.repeat(64),x=>x.rosterDigest='d'.repeat(64),x=>x.sharedGate=false]){
  const f=fixture({sharedGate:true,sharedEnabled:true});await f.init();await f.ui.view(gid);const field=f.get('textarea');field.value='Как дела?';field.oninput();change(f.local);await f.click('Отправить');
  assert.equal(f.requests.filter(r=>r.path.endsWith('/shared-ask')).length,0);assert.equal(f.events.get(gid).length,0);assert.equal(field.value,'Как дела?');
 }
 const f=fixture({sharedGate:true,sharedEnabled:true,secondAi:true});f.local.humanName='Грок Иванов';await f.init();await f.ui.view(gid);
 await f.send('Грок, привет');assert.equal(f.requests.filter(r=>r.path==='group-ai/shared-ask').length,0);
 await f.send('Грок Иванов, как дела?');assert.equal(f.events.get(gid).length,0);
 await f.click('Отправить людям');await f.click('Отправить');assert.equal(f.events.get(gid).length,1);assert.equal(f.requests.filter(r=>r.path==='group-ai/shared-ask').length,0);
});

test('shared lost ACK never repeats: verified publication clears unknown, private recovery requires explicit publication',async()=>{
 const f=fixture({sharedGate:true,sharedEnabled:true});await f.init();await f.ui.view(gid);f.local.dropAsk=true;await f.send('Как дела?');assert.equal(f.ui.turns().get(gid).status,'unknown');
 await [...f.timers.values()].at(-1)();assert.equal(f.ui.turns().size,0);assert.equal(f.events.get(gid).length,2);assert.equal(f.requests.filter(r=>r.path==='group-ai/shared-ask').length,1);assert.equal(f.requests.filter(r=>r.path==='group-ai/publish').length,0);
 const g=fixture({sharedGate:true,sharedEnabled:true});await g.init();await g.ui.view(gid);g.local.sharedPrivate=true;g.local.dropAsk=true;await g.send('Что думаешь?');g.ui.reset();await g.ui.probe();await g.ui.view(gid);
 assert.ok(g.get('button','Опубликовать в группе'));assert.equal(g.requests.filter(r=>r.path==='group-ai/shared-ask').length,1);assert.equal(g.requests.filter(r=>r.path==='group-ai/publish').length,0);assert.equal(g.events.get(gid).length,1);
 await g.click('Опубликовать в группе');assert.equal(g.events.get(gid).length,2);
});

test('shared definite rejection retains exact draft; solo and gate-off behavior unchanged',async()=>{
 const f=fixture({sharedGate:true,sharedEnabled:true});await f.init();await f.ui.view(gid);f.local.rejectAsk=true;await f.send('Мой вопрос?');assert.equal(f.get('textarea').value,'Мой вопрос?');assert.equal(f.requests.filter(r=>r.path==='group-ai/shared-ask').length,1);assert.equal(f.events.get(gid).length,0);
 const solo=fixture({sharedGate:true,sharedEnabled:true,humans:1});await solo.init();await solo.ui.view(gid);await solo.send('Привет?');assert.equal(solo.requests.filter(r=>r.path==='group-ai/shared-ask').length,0);assert.equal(solo.requests.filter(r=>r.path==='group-ai/ask'&&r.body.solo).length,1);
 const off=fixture({sharedGate:false,sharedEnabled:true});await off.init();await off.ui.view(gid);await off.send('Как дела?');assert.equal(off.events.get(gid).length,1);
});


test('shared capability absent is probed once per visible screen; gate-on idle checks at most once a minute',async()=>{
 const count=f=>f.requests.filter(r=>r.path==='group-ai/shared-policy').length;
 const poll=async(f,ms=10000)=>{f.local.clock+=ms;await [...f.timers.values()].at(-1)();};
 const off=fixture();await off.init();await off.ui.view(gid);assert.equal(count(off),1);
 for(let i=0;i<12;i++)await poll(off);
 assert.equal(count(off),1);assert.ok(off.requests.filter(r=>r.path==='groups/state').length>=13);assert.equal(off.requests.filter(r=>r.path==='group-ai/latest').length,3);assert.equal(off.requests.filter(r=>r.path==='group-ai/list').length,3);
 await off.ui.view(gid);assert.equal(count(off),2);
 const on=fixture({sharedGate:true,sharedEnabled:true});await on.init();await on.ui.view(gid);assert.equal(count(on),1);
 for(let i=0;i<5;i++)await poll(on);assert.equal(count(on),1);
 await poll(on);assert.equal(count(on),2);
 for(let i=0;i<5;i++)await poll(on);assert.equal(count(on),2);
 await poll(on);assert.equal(count(on),3);
});

test('active shared draft is refreshed promptly, unknown policy backs off and fails closed; paid preflight always probes',async()=>{
 const count=f=>f.requests.filter(r=>r.path==='group-ai/shared-policy').length;
 const poll=async(f,ms=10000)=>{f.local.clock+=ms;await [...f.timers.values()].at(-1)();};
 const f=fixture({sharedGate:true,sharedEnabled:true});await f.init();await f.ui.view(gid);
 const field=f.get('textarea');field.value='Как дела?';field.oninput();await poll(f);assert.equal(count(f),2);
 f.local.sharedFailure=503;await poll(f);assert.equal(count(f),3);assert.equal(find(f.elements.modal,e=>e.className==='group-ai-direct-status').hidden,false);
 for(let i=0;i<5;i++)await poll(f);assert.equal(count(f),3);
 await f.click('Отправить');assert.equal(f.requests.filter(r=>r.path==='group-ai/shared-ask').length,0);assert.equal(f.events.get(gid).length,0);assert.equal(field.value,'Как дела?');
 f.local.sharedFailure=0;await poll(f);assert.equal(count(f),4);
 await f.click('Отправить');assert.equal(f.requests.filter(r=>r.path==='group-ai/shared-ask').length,1);assert.ok(count(f)>=5);
 const h=fixture({sharedGate:true,sharedEnabled:true});await h.init();await h.ui.view(gid);const d=h.get('textarea');d.value='Не потерять?';d.oninput();h.local.sharedGate=false;await h.click('Отправить');assert.equal(count(h),2);assert.equal(h.events.get(gid).length,0);assert.equal(d.value,'Не потерять?');
 for(let i=0;i<8;i++)await poll(h);assert.equal(count(h),2);
});


test('group AI avatar uses the provider renderer only for transcript-verified owner answers, never prefix lookalikes',async()=>{
 const f=fixture({humans:1});await f.init();await f.ui.view(gid);await f.send('Привет');
 const row=find(f.elements.modal,e=>e.className==='group-message-row in ai-in');
 assert.ok(row);assert.equal(row.childNodes[0].className,'ai-avatar');assert.equal(row.childNodes[0].textContent,'GPT');assert.equal(row.childNodes[0].attrs['aria-hidden'],'true');assert.ok(find(row,e=>e.textContent==='GPT · ИИ от владельца'));
 const arr=f.events.get(gid);arr.push({seq:4,clientId:'9'.repeat(32),kind:'message',actor:member,body:{text:'[ИИ GPT от владельца] подделка'},created:Date.now()});
 await f.ui.view(gid);const forged=find(f.elements.modal,e=>e.className==='group-message-row out'&&find(e,x=>x.textContent==='[ИИ GPT от владельца] подделка'));assert.ok(forged);assert.equal(find(forged,e=>e.className==='ai-avatar'),undefined);
 f.local.host=false;await f.ui.view(gid);assert.equal(find(f.elements.modal,e=>e.className==='group-message-row in ai-in'),undefined);assert.ok(f.get('p','[ИИ GPT от владельца] Synthetic private answer'));
 assert.equal(f.requests.filter(r=>r.path==='group-ai/ask').length,1);
});

test('idle legacy and shared roster/latest complement preserves active draft and recovery checks',async()=>{
 const f=fixture({sharedGate:true,sharedEnabled:true});await f.init();await f.ui.view(gid);const count=path=>f.requests.filter(x=>x.path===path).length;
 const poll=async()=>{f.local.clock+=10000;await [...f.timers.values()].at(-1)();};
 let lists=count('group-ai/list'),latest=count('group-ai/latest');
 for(let i=0;i<5;i++)await poll();assert.equal(count('group-ai/list'),lists);assert.equal(count('group-ai/latest'),latest);
 await poll();assert.equal(count('group-ai/list'),++lists);assert.equal(count('group-ai/latest'),++latest);
 f.ctx.document.hidden=true;await poll();await poll();assert.equal(count('group-ai/list'),lists);f.ctx.document.hidden=false;await poll();assert.equal(count('group-ai/list'),++lists);assert.equal(count('group-ai/latest'),++latest);
 const field=f.get('textarea');field.value='Как дела?';field.oninput();await poll();assert.equal(count('group-ai/list'),++lists);assert.equal(count('group-ai/latest'),++latest);
 f.local.dropAsk=true;await f.click('Отправить');const asked=count('group-ai/shared-ask');assert.equal(asked,1);
 lists=count('group-ai/list');latest=count('group-ai/latest');await poll();assert.equal(f.ui.turns().size,0);assert.equal(f.events.get(gid).length,2);assert.equal(count('group-ai/shared-ask'),asked);
});


test('group unread ACK sends only visible concrete unread message sequences with current member; never profile or old read rows',async()=>{
 const f=fixture({unread:true});await f.init();f.events.set(gid,[{seq:2,kind:'message',actor:'e'.repeat(32),body:{text:'visible'},created:1,unread:true},{seq:3,kind:'message',actor:'e'.repeat(32),body:{text:'hidden'},created:2,unread:true},{seq:4,kind:'message',actor:'e'.repeat(32),body:{text:'read'},created:3,unread:false},{seq:5,kind:'message',actor:member,body:{text:'mine'},created:4,unread:false}]);
 await f.ui.profile(gid);assert.equal(f.requests.filter(r=>r.path==='groups/read').length,0);await f.ui.view(gid);await tick();
 const reads=f.requests.filter(r=>r.path==='groups/read');assert.equal(reads.length,1);assert.deepEqual(JSON.parse(JSON.stringify(reads[0].body)),{group:gid,member,seqs:[2]});assert.equal(f.events.get(gid)[1].unread,true);
 const history=find(f.elements.modal,e=>e.className==='group-chat-history');history.events.scroll();await tick();assert.equal(f.requests.filter(r=>r.path==='groups/read').length,1);
});


test('stale catalog 404 after newer confirmed list does not erase groups or unread counters',async()=>{
 const f=fixture();await f.init();let fail;f.local.listDeferred=new Promise((_,reject)=>fail=reject);const pending=f.ui.refresh();await tick();
 f.ui.update({unreadSupported:true,hosted:[{id:gid,title:'Current',unread:7}],memberships:[]});fail(error(404));await pending;
 assert.equal(f.ui.entry(),true);assert.equal(f.ui.rows()[0].unread,7);assert.equal(f.ui.rows()[0].title,'Current');
});


test('outgoing human group messages use own profile avatar on the right, fallback initials, never AI or remote identity',async()=>{
 const f=fixture({gate:false});await f.init();const arr=f.events.get(gid);
 arr.push({seq:2,clientId:'8'.repeat(32),kind:'message',actor:member,body:{text:'Own outgoing'},created:Date.now()},{seq:3,clientId:'9'.repeat(32),kind:'message',actor:'e'.repeat(32),body:{text:'Other incoming'},created:Date.now()});
 f.local.ownAvatarVersion=17;f.local.ownAvatarPresent=true;await f.ui.view(gid);
 let row=find(f.elements.modal,e=>e.className==='group-message-row out');assert.ok(row);assert.equal(row.childNodes[0].className,'group-message-bubble');
 let avatar=row.childNodes[1];assert.equal(avatar.className,'avatar group-message-avatar');assert.equal(avatar.attrs['aria-hidden'],'true');
 assert.deepEqual(JSON.parse(avatar.dataset.paint),{placeholder:'O',id:null,version:17,present:true});assert.equal(avatar.childNodes[0].className,'avatar-photo');
 const incoming=find(f.elements.modal,e=>e.className==='group-message-row in');assert.ok(incoming);assert.equal(find(incoming,e=>e.className==='avatar group-message-avatar'),undefined);
 // A group joined on another server still uses its locally authenticated owner photo.
 f.local.host=false;f.local.ownAvatarPresent=false;f.local.ownAvatarVersion=18;f.local.me='Владимир';await f.ui.view(gid);
 row=find(f.elements.modal,e=>e.className==='group-message-row out');avatar=row.childNodes[1];
 assert.equal(avatar.textContent,'В');assert.deepEqual(JSON.parse(avatar.dataset.paint),{placeholder:'В',id:null,version:18,present:false});assert.equal(avatar.childNodes.length,0);
 assert.equal(f.requests.filter(r=>r.path==='group-ai/ask').length,0);
});


test('group UTF-8 limit is visible and blocks send without truncating or losing drafts; valid boundary sends',async()=>{
 const f=fixture({gate:false});await f.init();await f.ui.view(gid);
 let field=f.get('textarea'),note=find(f.elements.modal,e=>e.className==='group-chat-length'),send=f.get('button','Отправить');
 assert.ok(!field.maxLength);assert.equal(note.hidden,true);assert.equal(translateUi('en','Сообщение слишком длинное. Сократи текст.'),'Message is too long. Shorten the text.');assert.equal(translateUi('en','байт'),'bytes');
 const tooLong='я'.repeat(1001);field.value=tooLong;field.oninput();
 assert.equal(note.hidden,false);assert.match(note.textContent,/2002 \/ 2000/);assert.equal(field.attrs['aria-invalid'],'true');assert.equal(send.attrs['aria-disabled'],'true');
 const before=f.requests.filter(x=>x.path==='groups/event').length;await f.click('Отправить');
 assert.equal(f.requests.filter(x=>x.path==='groups/event').length,before);assert.equal(field.value,tooLong);
 await f.ui.view(gid);field=f.get('textarea');note=find(f.elements.modal,e=>e.className==='group-chat-length');assert.equal(field.value,tooLong);assert.equal(note.hidden,false);
 field.value='😀'.repeat(501);field.oninput();assert.match(note.textContent,/2004 \/ 2000/);await f.click('Отправить');assert.equal(f.events.get(gid).length,0);
 const boundary='я'.repeat(1000);field.value=boundary;field.oninput();assert.equal(note.hidden,true);assert.equal(field.attrs['aria-invalid'],'false');await f.click('Отправить');
 assert.equal(f.events.get(gid)[0].body.text,boundary);
});
test('group byte validation preserves private AI 3000-byte route, solo normalized question and shared raw cap',async()=>{
 const p=fixture({humans:2});await p.init();await p.ui.view(gid);await p.send('@gpt '+ 'я'.repeat(1250));
 assert.equal(p.requests.filter(x=>x.path==='group-ai/ask').length,1);
 const solo=fixture({humans:1});await solo.init();await solo.ui.view(gid);let field=solo.get('textarea');field.value='@gpt '+'я'.repeat(1001);field.oninput();
 assert.match(find(solo.elements.modal,e=>e.className==='group-chat-length').textContent,/2002 \/ 2000/);await solo.click('Отправить');assert.equal(solo.requests.filter(x=>x.path==='group-ai/ask').length,0);
 await solo.send('@gpt '+'я'.repeat(1000));assert.equal(solo.requests.filter(x=>x.path==='group-ai/ask').length,1);
 const shared=fixture({sharedGate:true,sharedEnabled:true});await shared.init();await shared.ui.view(gid);field=shared.get('textarea');
 const oversized='я'.repeat(1000)+'?  ';field.value=oversized;field.oninput();assert.match(find(shared.elements.modal,e=>e.className==='group-chat-length').textContent,/2003 \/ 2000/);
 await shared.click('Отправить');assert.equal(shared.requests.filter(x=>x.path==='group-ai/shared-ask').length,0);assert.equal(field.value,oversized);
});

test('group AI POST deadline aborts hung requests without reissuing the paid POST',async()=>{
 const source=app.slice(app.indexOf('async function api(path,body'),app.indexOf('// E2EE v1:'));
 let callback,deadline,calls=0,cleared=false;
 const ctx=vm.createContext({syncSession:1,key:'synthetic',AbortController,setTimeout(fn,ms){callback=fn;deadline=ms;return 1;},clearTimeout(){cleared=true;},fetch:async(url,init)=>{calls++;return new Promise((resolve,reject)=>init.signal.addEventListener('abort',()=>reject(Error('synthetic abort'))));},uiText:s=>s});
 vm.runInContext(source+'\nglobalThis.request=api;',ctx);
 const pending=ctx.request('group-ai/ask',{group:gid},65000);assert.equal(deadline,65000);callback();await assert.rejects(pending,/synthetic abort/);assert.equal(calls,1);assert.equal(cleared,true);
});
test('timeout preserves unresolved paid group request; polling recovers same pending ID, explicit close, no automatic retry',async()=>{
 const f=fixture();await f.init();await f.ui.view(gid);f.local.pendingFailure=true;
 await f.send('@gpt test timeout');const ask=f.requests.find(r=>r.path==='group-ai/ask');assert.equal(ask.timeout,65000);
 assert.equal(f.ui.turns().get(gid).status,'unknown');assert.ok(f.get('button','Закрыть результат'));assert.equal(f.get('button','Отправить').disabled,false);
 await [...f.timers.values()].at(-1)();assert.equal(f.ui.turns().get(gid).id,ask.body.id);assert.equal(f.ui.turns().get(gid).status,'unknown');
 await f.send('@gpt draft remains');assert.equal(f.get('textarea').value,'@gpt draft remains');assert.equal(f.requests.filter(r=>r.path==='group-ai/ask').length,1);
 await f.click('Закрыть результат');assert.equal(f.requests.filter(r=>r.path==='group-ai/dismiss').length,1);assert.equal(f.ui.turns().size,0);assert.equal(f.get('textarea').value,'@gpt draft remains');assert.equal(f.requests.filter(r=>r.path==='group-ai/ask').length,1);
});
test('server open pending after 429 is recovered without overwriting the newly typed draft',async()=>{
 const f=fixture();await f.init();await f.ui.view(gid);const rid='f'.repeat(32);f.serverTurns.set(gid,{id:rid,provider:'gpt',model:'mock-model',status:'pending',created:Date.now(),answer:null});f.local.rejectOpen=true;
 await f.send('@gpt new draft');assert.equal(f.get('textarea').value,'@gpt new draft');assert.equal(f.ui.turns().get(gid).id,rid);assert.equal(f.ui.turns().get(gid).status,'unknown');assert.ok(f.get('button','Закрыть результат'));assert.equal(f.requests.filter(r=>r.path==='group-ai/ask').length,1);
});

test('desktop group Enter uses the actual shared submit path once: human, solo AI and shared AI; mobile, IME and modifiers are left alone',async()=>{
 for(const [options,text,path] of [[{humans:2},'ordinary message','groups/event'],[{humans:1},'ordinary question','group-ai/ask'],[{humans:2,sharedGate:true,sharedEnabled:true},'A question?','group-ai/shared-ask']]){
  const f=fixture(options);await f.init();await f.ui.view(gid);
  const field=f.get('textarea');field.value=text;field.oninput();
  const key=(props={})=>({key:'Enter',preventDefault(){this.prevented=true;},...props});
  f.local.desktop=false;const touch=key();field.onkeydown(touch);assert.equal(touch.prevented,undefined);f.local.desktop=true;
  field.events.compositionstart();field.onkeydown(key());field.events.compositionend();
  for(const props of [{isComposing:true},{keyCode:229},{shiftKey:true},{ctrlKey:true},{altKey:true},{metaKey:true},{repeat:true}])field.onkeydown(key(props));
  assert.equal(f.requests.filter(r=>r.path===path).length,0);
  const enter=key();field.onkeydown(enter);assert.equal(enter.prevented,true);field.onkeydown(key({repeat:true}));await tick();await tick();
  assert.equal(f.requests.filter(r=>r.path===path).length,1,path);
 }
});

test('first focused touch preserves group send location and native click remains single payload for ordinary, solo and shared routes',async()=>{
 for(const [options,text,path] of [[{humans:2},'ordinary','groups/event'],[{humans:1},'solo request','group-ai/ask'],[{humans:2,sharedGate:true,sharedEnabled:true},'Shared request?','group-ai/shared-ask']]){
  const f=fixture(options);await f.init();await f.ui.view(gid);const field=f.get('textarea'),send=f.get('button','Отправить');field.value=text;field.oninput();f.ctx.document.activeElement=field;
  const ev={pointerType:'touch',button:0,isPrimary:true,cancelable:true,preventDefault(){this.defaultPrevented=true;}};
  send.events.pointerdown(ev);assert.equal(ev.defaultPrevented,true);assert.equal(f.requests.filter(r=>r.path===path).length,0);
  await send.onclick();assert.equal(f.requests.filter(r=>r.path===path).length,1,path);
 }
});

test('group actions copy visible text, forward only as a draft, reply bypasses all AI routing, delete stays local',async()=>{
 const f=fixture({sharedGate:true,sharedEnabled:true});f.local.hiddenSupported=true;await f.init();f.events.get(gid).push({seq:2,actor:'e'.repeat(32),clientId:'f'.repeat(32),kind:'message',body:{text:'@gpt private words?'},created:Date.now()});await f.ui.view(gid);
 const bubble=find(f.elements.modal,e=>e.className==='group-message-bubble');assert.ok(bubble);const open=()=>bubble.events.contextmenu({isTrusted:true,preventDefault(){}});open();
 const menu=find(f.elements.modal,e=>e.className==='group-message-actions message-actions-list');assert.ok(menu);assert.equal(f.get('button','Отправить исправление'),undefined);
 await f.click('Копировать');assert.deepEqual(f.copies,['@gpt private words?']);open();await f.click('Переслать');assert.equal(f.forwards.length,1);assert.match(f.forwards[0].text,/private words/);assert.equal(f.forwards[0].valid(),true);assert.equal(f.requests.filter(r=>r.path==='groups/event').length,0);
 open();await f.click('Ответить');const field=f.get('textarea');assert.match(field.value,/> Another human: @gpt private words\?/);field.value+='Ответ?';field.oninput();assert.equal(f.get('button','Вернуть выбор ИИ').hidden,true);await f.click('Отправить');
 assert.equal(f.requests.filter(r=>r.path.startsWith('group-ai/')&&r.path.endsWith('ask')).length,0);const posted=f.requests.find(r=>r.path==='groups/event');assert.match(posted.body.body.text,/Ответ\?/);
 const fresh=find(f.elements.modal,e=>e.className==='group-message-bubble');fresh.events.contextmenu({isTrusted:true,preventDefault(){}});await f.click('Удалить у себя');assert.equal(f.requests.filter(r=>r.path==='groups/hide').length,1);assert.equal(f.events.get(gid)[0].hidden,true);
});

test('own correction is a visibly marked new human message, never replaces original or current draft',async()=>{
 const f=fixture({humans:1,soloDirect:true});await f.init();f.events.get(gid).push({seq:2,actor:member,clientId:'f'.repeat(32),kind:'message',body:{text:'old text'},created:Date.now()});await f.ui.view(gid);
 const bubble=find(f.elements.modal,e=>e.className==='group-message-bubble');bubble.events.contextmenu({isTrusted:true,preventDefault(){}});
 const field=f.get('textarea');field.value='existing private draft';field.oninput();await f.click('Отправить исправление');assert.equal(field.value,'existing private draft');assert.equal(f.requests.filter(r=>r.path==='groups/event').length,0);
 field.value='';field.oninput();await f.click('Отправить исправление');assert.match(field.value,/Исправление к сообщению №2:/);assert.match(field.value,/old text/);
 field.value=field.value.replace('old text','new text?');field.oninput();await f.click('Отправить');
 assert.equal(f.events.get(gid)[0].body.text,'old text');assert.match(f.events.get(gid)[1].body.text,/new text\?/);assert.equal(f.requests.filter(r=>r.path==='group-ai/ask').length,0);
});
