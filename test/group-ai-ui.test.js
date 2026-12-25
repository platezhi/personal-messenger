import './ui-locale-fixture.js';
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
const app=readFileSync(new URL('../public/app.js',import.meta.url),'utf8');
const code=app.slice(app.indexOf('// Optional group chat interface.'),app.indexOf("window.addEventListener('hashchange',()=>readGroupsMvpFragment"));
const gid='a'.repeat(32),other='b'.repeat(32),member='c'.repeat(32),contact='d'.repeat(32),origin='https://owner.synthetic.workers.dev';
const error=status=>Object.assign(Error('synthetic '+status),{status});
const tick=()=>new Promise(r=>setImmediate(r));
function element(tag,text='',className=''){return {tag,textContent:text||'',className,value:'',files:[],checked:false,open:false,childNodes:[],attrs:{},style:{},dataset:{},scrollHeight:100,scrollTop:0,clientHeight:50,append(...items){this.childNodes.push(...items);},replaceChildren(...items){this.childNodes=items;},setAttribute(k,v){this.attrs[k]=v;},focus(){},remove(){},classList:{add(){}}};}
const find=(e,p)=>p(e)?e:e.childNodes.map(x=>find(x,p)).find(Boolean);
function fixture({gate=true,host=true,admin=true}={}){
 const requests=[],toasts=[],timers=new Map(),contacts=[{id:contact,name:'Person',peer:'https://peer.synthetic.workers.dev'}],local={key:'a'.repeat(32),me:'Owner',gate,host,admin},elements={'modal':element('dialog'),'modal-title':element('h2'),contacts:element('nav')};
 const serverTurns=new Map(),events=new Map([[gid,[]],[other,[]]]),roster=new Map([[gid,true],[other,false]]),names={gpt:'GPT',grok:'Grok',claude:'Claude',gemini:'Gemini',deepseek:'DeepSeek'};let counter=0;
 const config=()=>({version:1,localHostOnly:true,history:false,agents:[{provider:'gpt',configured:true,model:'mock-model',enabled:roster.get(local.currentGroup)===true},{provider:'grok',configured:false,model:'unconfigured'}]});
 const api=async(path,body)=>{
  requests.push({path,body});
  if(path==='groups/list')return {hosted:[],memberships:[]};
  if(path==='groups/state'){const group=body.group;return {group:{id:group,title:group===gid?'Group A':'Group B',archived:false},hosted:local.host,member,members:[{id:member,name:'Owner',role:local.admin?'admin':'member'}],status:'active',events:events.get(group)||[],cursor:1+(events.get(group)||[]).length,clearSeq:0,more:false,invitations:[]};}
  if(path==='groups/create')return {group:{id:other}};
  if(path==='groups/invite'){local.inviteCount=(local.inviteCount||0)+1;return {invite:{group:body.group,contact:body.contact,host:origin,recipient:contacts[0].peer,member:'e'.repeat(32),nonce:'f'.repeat(32),v:1,expires:Date.now()+10000}};}
  if(path==='groups/event'){const arr=events.get(body.group);arr.push({seq:2+arr.length,kind:'message',actor:member,body:body.body,created:Date.now()});return {status:'sent'};}
  if(path.startsWith('group-ai/')){
   if(!local.gate)throw error(404);
   local.currentGroup=body.group;
   if(path==='group-ai/capabilities')return {...config(),agents:[{provider:'gpt',configured:true,model:'mock-model'}]};
   if(path==='group-ai/list')return config();
   if(path==='group-ai/latest'){const t=serverTurns.get(body.group);return {group:body.group,turn:t&&!t.dismissed&&!t.published&&roster.get(body.group)?{id:t.id,provider:t.provider,model:t.model,status:t.status,answer:t.answer,created:t.created}:null};}
   if(path==='group-ai/dismiss'){const t=serverTurns.get(body.group);if(!t||t.id!==body.id)return {dismissed:false,missing:true};if(t.published)return {dismissed:false,published:true};t.dismissed=true;return {dismissed:true};}
   if(path==='group-ai/set'){roster.set(body.group,body.enabled);return {provider:body.provider,enabled:body.enabled};}
   if(path==='group-ai/ask'){if(local.askDeferred){await local.askDeferred;}const turn={id:body.id,provider:body.provider,model:body.model,status:'answered',answer:'Synthetic private answer',created:Date.now()};serverTurns.set(body.group,turn);if(local.dropAsk)throw Error('lost ACK');return {turn};}
   if(path==='group-ai/publish'){const t=serverTurns.get(body.group);if(t)t.published=true;const arr=events.get(body.group);arr.push({seq:2+arr.length,kind:'message',actor:member,body:{text:'[ИИ GPT от владельца] Synthetic private answer'},created:Date.now()});if(local.dropPublish)throw Error('lost publish ACK');return {published:true,seq:2};}
  }
  throw Error(path);
 };
 const ctx=vm.createContext({uiText,uiServerError,uiLocale,get key(){return local.key;},get me(){return local.me;},agentInfo:Object.fromEntries(Object.entries(names).map(([p,name])=>[p,{name}])),contacts,node:element,btn:(text,fn,cl)=>({...element('button',text,cl),onclick:fn}),aiAvatar:p=>element('span',names[p],'ai-avatar'),uniqueContactCards:list=>list,paintAvatar(){},avatarImage(){},invitationEntry(){},showInviteMenu(){},select(){},syncGroupPickerHeader(){},modal(title,...children){elements.modal.open=true;elements['modal-title'].textContent=title;elements.modal.childNodes=children;},aiDialogFilterBar(){},renderContacts(){},contactRenderSig:'',$:id=>elements[id],api,toast:s=>toasts.push(s),sheetCard:(...items)=>{const e=element('div');e.append(...items);return e;},clearModalHistory(){},cleanupMediaModal(){},closeModal(){elements.modal.open=false;elements.modal.childNodes=[];},renderModalScreen(title,children){elements.modal.open=true;elements['modal-title'].textContent=title;elements.modal.childNodes=children;},location:{origin,pathname:'/'},history:{replaceState(){}},document:{hidden:false},setTimeout:fn=>{timers.set(++counter,fn);return counter;},clearTimeout:n=>timers.delete(n),workerOrigin:s=>s,id:()=>String(++counter).padStart(32,'0'),confirm:()=>true,URL,Date,JSON,crypto,TextEncoder});
 vm.runInContext(code+'\nglobalThis.ui={view:groupsMvpView,profile:groupsMvpProfile,pick:groupsComposePick,reset:resetGroupsMvp,probe:probeGroupsMvp,turns:()=>groupAiTurns};',ctx);
 const get=(tag,label)=>find(elements.modal,e=>e.tag===tag&&(!label||e.textContent===label||e.attrs['aria-label']===label));
 const click=async label=>{const button=get('button',label);assert.ok(button,label);return button.onclick();};
 const send=async text=>{const field=get('textarea');assert.ok(field);field.value=text;field.oninput();return click('Отправить');};
 return {ctx,ui:ctx.ui,requests,toasts,local,events,roster,timers,elements,get,click,send,async init(){this.ui.reset();await this.ui.probe();}};
}
test('owner-host roster never fabricates group members; explicit ask is private then publish uses same id and cursor',async()=>{
 const f=fixture();await f.init();await f.ui.profile(gid);
 assert.ok(f.get('strong','ИИ на твоём сервере'));assert.ok(f.get('span','GPT · ИИ'));assert.equal(f.get('span','Grok · ИИ'),undefined);assert.equal(f.get('summary','Участники · 1').textContent,'Участники · 1');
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
 f.get('input','Название группы').value='New';const checks=f.elements.modal.childNodes.filter(e=>e.tag==='label').map(e=>e.childNodes[0]);assert.equal(checks.length,2);checks[0].checked=true;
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
 f.local.dropAsk=false;await f.click('Опубликовать в группе');f.ui.reset();await f.ui.probe();await f.ui.view(gid);assert.ok(!f.get('p','Synthetic private answer'));assert.equal(f.events.get(gid).length,1);assert.equal(f.requests.filter(r=>r.path==='group-ai/ask').length,1);
 await f.send('@gpt another explicit request');await f.click('Закрыть результат');f.ui.reset();await f.ui.probe();await f.ui.view(gid);assert.equal(f.get('p','Synthetic private answer'),undefined);assert.equal(f.requests.filter(r=>r.path==='group-ai/ask').length,2);assert.equal(f.requests.filter(r=>r.path==='group-ai/dismiss').length,1);
 f.local.gate=false;f.ui.reset();await f.ui.probe();await f.ui.view(gid);assert.equal(find(f.elements.modal,e=>e.className==='group-ai-local').hidden,true);assert.equal(f.requests.filter(r=>r.path==='group-ai/ask').length,2);
});

test('lost publish ACK after reload is only the existing public group event, never a restored private result or re-ask',async()=>{
 const f=fixture();await f.init();await f.ui.view(gid);await f.send('@gpt one request');f.local.dropPublish=true;await f.click('Опубликовать в группе');
 f.ui.reset();await f.ui.probe();await f.ui.view(gid);
 assert.equal(f.get('p','Synthetic private answer'),undefined);assert.equal(f.get('button','Опубликовать в группе'),undefined);assert.equal(f.events.get(gid).length,1);assert.equal(f.requests.filter(r=>r.path==='group-ai/ask').length,1);assert.equal(f.requests.filter(r=>r.path==='group-ai/publish').length,1);
});

test('fresh owner session with disabled group AI never sends a provider command as public human text',async()=>{
 const f=fixture({gate:false});await f.init();await f.ui.view(gid);await f.send('@gpt private command');
 assert.equal(f.requests.filter(r=>r.path==='group-ai/ask').length,0);
 assert.equal(f.events.get(gid).length,0);
 await f.send('ordinary text');assert.equal(f.events.get(gid).length,1);
});
