import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import {translateUi,localeCode} from '../public/i18n.js';
const app=readFileSync(new URL('../public/app.js',import.meta.url),'utf8'),html=readFileSync(new URL('../public/index.html',import.meta.url),'utf8'),css=readFileSync(new URL('../public/style.css',import.meta.url),'utf8');
const section=app.slice(app.indexOf('// Independently gated API receiver source categories.'),app.indexOf('function select(c,open=true)'));
const groups=app.slice(app.indexOf('function updateHomeGroups(data,'),app.indexOf('async function groupsMvpList(){'));
function element(tag,text='',cl=''){
 const classes=new Set();return {tag,textContent:text||'',className:cl,children:[],value:'',dataset:{},attrs:{},hidden:false,scrollTop:0,classList:{add:x=>classes.add(x),toggle:(x,on)=>on?classes.add(x):classes.delete(x)},classes,append(...items){for(const item of items){this.children=this.children.filter(x=>x!==item);this.children.push(item);}},replaceChildren(...items){this.children=items;},setAttribute(k,v){this.attrs[k]=v;}};
}
const find=(e,p)=>p(e)?e:e.children.map(x=>find(x,p)).find(Boolean);
const dots=e=>e.children[0].children;
const dotCount=e=>{const filters=dots(e);for(const [i,button] of filters.entries()){assert.equal(button.textContent,'');assert.equal(button.children.length,1);assert.equal(button.children[0].className,'home-unread-sphere '+(i?'red':'green'));assert.equal(button.children[0].attrs['aria-hidden'],'true');assert.doesNotMatch(button.title||'',/\d/);}return filters[1].attrs['aria-label'].match(/^(?:Unread: |Непрочитанных: )(\d+)/)?.[1];};
const rowCount=(container,name)=>{const row=container.children.find(r=>find(r,e=>e.tag==='strong'&&e.textContent===name));return row&&find(row,e=>e.className==='unread-badge')?.textContent;};
const sourceSelect=e=>find(e,x=>x.tag==='select');
const sourceOptions=e=>sourceSelect(e).children.map(x=>x.textContent);
function selectSource(e,value){const select=sourceSelect(e);select.value=value;select.onchange();}
const ids={g:'a'.repeat(32),source:'b'.repeat(32),pending:'c'.repeat(32),revoked:'d'.repeat(32)};
function fixture(language='ru'){
 const es=Object.fromEntries(['contacts','home-contact-filters','home-chat-tabs','home-chat-filters','home-tab-toolbar','contacts-title','home-search-input','new-compose','app','sidebar','modal','modal-title'].map(x=>[x,element('div')]));
 es['home-contact-filters'].children=['all','people','ai','agents'].map(mode=>Object.assign(element('button'),{dataset:{directoryFilter:mode}}));
 es['modal-body']=es.modal;const sidebar=es.sidebar,toolbar=es['home-tab-toolbar'],filters=es['home-chat-filters'];
 sidebar.children=[toolbar,filters];
 for(const child of sidebar.children){child.parentNode=sidebar;Object.defineProperty(child,'nextElementSibling',{get:()=>sidebar.children[sidebar.children.indexOf(child)+1]||null});}
 sidebar.insertBefore=(child,before)=>{sidebar.children=sidebar.children.filter(x=>x!==child);const ix=before?sidebar.children.indexOf(before):sidebar.children.length;sidebar.children.splice(ix,0,child);};
 const contacts=[{id:'one',name:'Unread fixture',peer:'p',unread:2,last_message_at:2},{id:'two',name:'Read fixture',peer:'q',unread:0,last_message_at:3}];
 const config={provider:'gpt',source:'ai',configured:true,updated:4};let aiData=[config],aiUnread=false,aiGate=true,calls=0,opened=[],receiverData=[],channelData=null;
 const local=new Map();const ctx=vm.createContext({localStorage:{getItem:k=>local.get(k)||null,setItem:(k,v)=>local.set(k,v)},key:'owner',me:'Owner',receiverAvailable:false,groupsMvpEntry:false,groupsMvpRows:[],homeGroupCatalogSeq:0,groupsMvpBusy:1,agentInfo:{gpt:{name:'GPT'},grok:{name:'Grok'},claude:{name:'Claude'}},contacts,active:null,homeSection:'chats',contactRenderSig:'',lastSignature:'',chatCache:new Map(),storageByChat:{},callUsageByContact:{},uiText:x=>translateUi(language,x),uiLocale:()=>localeCode(language),node:element,uiIcon:()=>element('svg'),btn:(text,fn,cl)=>({...element('button',text,cl),onclick:fn}),aiAvatar:()=>element('span'),paintAvatar(){},contactMatches:(c,q)=>c.name.toLowerCase().includes(q.toLowerCase()),uniqueContactCards:(rows,q,matches)=>rows.filter(c=>matches(c,q)),chatWeight:()=>0,callBytes:()=>'',contactCallBytes:()=>0,$:id=>es[id],showAgentList:()=>opened.push(['add-ai']),showInviteMenu:()=>opened.push(['invite']),invitationEntry:()=>opened.push(['connect']),openNewCompose:()=>opened.push(['compose']),showNewCall:()=>opened.push(['new-call']),modal:(title,...children)=>{es.modal.open=true;es['modal-title'].textContent=title;es.modal.replaceChildren(...children);},settingsRow:(label,icon,color,fn)=>({...element('button',label),onclick:fn}),settingsGroup:(...rows)=>{const group=element('div');group.append(...rows);return group;},showReceiverFeed:s=>opened.push(['receiver',s]),groupsMvpView:g=>opened.push(['group',g]),groupsMvpList(){},groupStatusLabel:s=>s,showContactProfile(){},select(){},setHomeSection(){},renderCallHistory(){calls++;},document:{hidden:false},toast(){},api:async(path)=>{if(path==='ai-dialogs/list')return {version:1,sources:aiGate?[{id:'personal'},{id:'ai'}]:[{id:'personal'}],dialogs:aiData,...(aiUnread?{unreadSupported:true}:{})};if(path==='receiver/sources')return {sources:receiverData};if(path==='channels/list'){if(channelData)return {version:1,channels:channelData,manualOnly:true};const e=Error('disabled');e.status=404;throw e;}throw Error(path);}});
 vm.runInContext(section+'\n'+groups+'\nglobalThis.ui={markAgents:agentCheckApplyState,render:renderContacts,bar:aiDialogFilterBar,category:setHomeChatCategory,groups:updateHomeGroups,readGroup:homeApplyGroupUnread,groupSeq:()=>homeGroupCatalogSeq,ai:aiDialogRefresh,receiver:applyReceiverCatalog,receiverGate:setReceiverAvailability,reset:aiDialogReset,section:s=>{homeSection=s;aiDialogFilterBar();renderContacts();}};',ctx);
 const updateReceiver=ctx.ui.receiver;ctx.ui.receiver=sources=>{receiverData=sources;updateReceiver(sources);};
 return {es,ctx,ui:ctx.ui,contacts,opened,setChannels:rows=>{channelData=rows;},setAi:(rows,unread=false)=>{aiData=rows;aiUnread=unread;},setAiGate:state=>{aiGate=state;},calls:()=>calls,click:async(el,name)=>{const b=find(el,e=>e.tag==='button'&&(e.textContent===name||e.dataset.filter&&e.dataset.filter===({Все:'all',All:'all',Непрочитанные:'unread',Unread:'unread'})[name]));assert.ok(b,name);assert.ok(!b.disabled,name);return b.onclick();},rows:()=>es.contacts.children.filter(x=>x.className.split(' ').includes('contact')).map(r=>find(r,e=>e.tag==='strong')?.textContent)};
}
test('default personal chats retain actual unread count and filter, no unsupported categories or filters',async()=>{
 const f=fixture();f.ui.bar();f.ui.render();const {es}=f;
 assert.deepEqual(es['home-chat-tabs'].children.map(x=>x.textContent),['Чаты','Каналы']);
 assert.deepEqual(dots(es['home-chat-filters']).map(x=>x.dataset.filter),['all','unread']);assert.equal(dotCount(es['home-chat-filters']),'2');assert.equal(es.sidebar.children[0],es['home-chat-filters']);
 assert.deepEqual(f.rows(),['Read fixture','Unread fixture']);assert.ok(find(es.contacts,e=>e.className==='unread-badge'&&e.textContent==='2'));
 await f.click(es['home-chat-filters'],'Непрочитанные');assert.deepEqual(f.rows(),['Unread fixture']);
 f.contacts[0].unread=0;f.ui.render();assert.deepEqual(f.rows(),[]);assert.ok(find(es.contacts,e=>e.textContent==='Нет непрочитанных чатов'));
 f.ui.section('calls');assert.ok(es['home-chat-tabs'].hidden&&es['home-chat-filters'].hidden&&es['home-tab-toolbar'].hidden);assert.ok(!es.sidebar.classes.has('home-tabs-visible'));assert.equal(f.calls(),1);
 f.ui.section('contacts');assert.ok(es['home-chat-tabs'].hidden&&es['home-chat-filters'].hidden);assert.deepEqual(f.rows(),['Read fixture','Unread fixture']);
 f.ui.reset();f.ui.section('chats');assert.equal(dots(es['home-chat-filters'])[0].attrs['aria-pressed'],'true');
});
test('actual catalogs yield one tab row, groups/AI/sources separate, no synthetic email/importance/unread',async()=>{
 const f=fixture('en'),{es}=f;f.ui.bar();f.ui.render();
 f.ui.groups({hosted:[{id:ids.g,title:'Группы',avatar:null,archived:false}],memberships:[]});
 await f.ui.ai();
 f.ui.receiverGate(true);f.ui.receiver([{id:ids.pending,name:'Not delivered',active:true,lastReceived:0}]);
 assert.deepEqual(es['home-chat-tabs'].children.map(x=>x.textContent),['Chats','Groups','AI','Channels']);
 f.ui.receiver([{id:ids.source,name:'Чаты',active:true,lastReceived:2},{id:ids.pending,name:'Not delivered',active:true,lastReceived:0},{id:ids.revoked,name:'Revoked',active:false,lastReceived:3}]);
 assert.deepEqual(es['home-chat-tabs'].children.map(x=>x.textContent),['Chats','Groups','AI','Channels','Sources']);
 assert.deepEqual(f.rows(),['GPT','Read fixture','Unread fixture']);assert.ok(!find(es['home-chat-tabs'],e=>['Mail','Important','Subscriptions'].includes(e.textContent)));
 f.ui.section('contacts');assert.ok(es['home-chat-tabs'].hidden);const ownAI=find(es.contacts,e=>e.className==='ai-contact-section');assert.ok(ownAI);assert.equal(es.contacts.children[0],ownAI);assert.equal(ownAI.attrs['role'],'group');assert.equal(ownAI.attrs['aria-label'],'My AI agents');assert.equal(find(ownAI,e=>e.textContent==='My AI agents'),undefined);assert.equal(ownAI.children.length,1);assert.equal(ownAI.children[0].className,'ai-contact-cards');assert.ok(find(ownAI,e=>e.textContent==='GPT'));assert.equal(f.contacts.length,2);assert.equal(find(ownAI,e=>e.attrs['aria-label']==='Add AI'),undefined);assert.equal(es['new-compose'].attrs['aria-label'],'Add');assert.equal(es['new-compose'].hidden,false);f.ui.section('chats');
 await f.click(es['home-chat-tabs'],'Groups');assert.equal(es['home-chat-filters'].hidden,false);assert.equal(es['home-chat-filters'].attrs['aria-hidden'],'false');assert.equal(dots(es['home-chat-filters'])[1].disabled,true);assert.equal(dotCount(es['home-chat-filters']),undefined);assert.equal(es.sidebar.children[0],es['home-chat-filters']);assert.deepEqual(f.rows(),['Группы']);assert.equal(es['contacts-title'].textContent,'Groups');assert.ok(es.sidebar.classes.has('home-tabs-visible'));assert.equal(es['home-tab-toolbar'].hidden,false);assert.equal(find(es.contacts,e=>e.className==='unread-badge'),undefined);
 await f.click(es['home-chat-tabs'],'AI');assert.deepEqual(f.rows(),['GPT']);assert.equal(es['home-chat-filters'].hidden,false);assert.equal(es['home-chat-filters'].attrs['aria-hidden'],'false');assert.equal(dots(es['home-chat-filters'])[1].disabled,true);assert.equal(dotCount(es['home-chat-filters']),undefined);assert.equal(es.sidebar.children[0],es['home-chat-filters']);
 await f.click(es['home-chat-tabs'],'Sources');assert.equal(es['contacts-title'].textContent,'Sources');assert.deepEqual(f.rows(),['Чаты']);assert.equal(es['home-chat-filters'].hidden,false);assert.equal(es.sidebar.children[0],es['home-chat-filters']);assert.deepEqual(sourceOptions(es['home-chat-filters']),['All','Services']);
 es['home-search-input'].value='нет';f.ui.render();assert.deepEqual(f.rows(),[]);assert.ok(find(es.contacts,e=>e.textContent==='No sources found'));
 es['home-search-input'].value='';f.ui.render();const source=find(es.contacts,e=>e.className==='contact-main');await source.onclick();assert.deepEqual(f.opened,[['receiver',ids.source]]);
 f.ui.receiverGate(false);f.ui.render();assert.equal(es['contacts-title'].textContent,'Chats');assert.deepEqual(es['home-chat-tabs'].children.map(x=>x.textContent),['Chats','Groups','AI','Channels']);assert.deepEqual(f.rows(),['GPT','Read fixture','Unread fixture']);
});
test('category and filters directly below search, responsive tab strip and original chat/call icon sizes',()=>{
 assert.match(html,/<div class="home-search-row"><form id="home-search"[\s\S]*?<\/form><span id="unread-total"[^>]+hidden>0<\/span><button id="new-compose"[\s\S]*?<\/button><\/div><div id="home-tab-toolbar"[^>]+hidden><div id="home-chat-tabs"[^>]+hidden><\/div><\/div><div id="home-chat-filters"[^>]+hidden><\/div><div class="side-actions">/);
 assert.match(css,/\.home-chat-tabs\{overflow-x:auto;scrollbar-width:none/);
 assert.match(css,/\.home-chat-filters\{margin-top:6px;gap:6px;height:44px;min-height:44px;max-height:44px;flex:0 0 44px/);
 assert.match(css,/\.home-chat-tab\{[^}]*white-space:nowrap/);
 assert.match(css,/@media\(max-width:350px\)\{\.home-tab-toolbar,\.home-chat-filters\{margin-inline:12px\}/);
 assert.match(css,/#sidebar #contacts\{--chat-list-avatar:50px/);
 assert.match(css,/\.bottom-nav\{grid-template-columns:repeat\(3,minmax\(0,1fr\)\)\}/);
 assert.match(html,/id="nav-calls"[\s\S]*?<path transform="translate\(0.2 -1.1\)"/);
});


test('Sources tab real category subfilters, priority/unread updates, muted source and revoke reset without AI/personal mixing',async()=>{
 const f=fixture('en'),{es}=f,device={id:ids.source,name:'Чаты',active:true,lastReceived:2,category:'device',deliveryMode:'priority',unreadCount:2,urgentCount:1},service={id:ids.g,name:'CRM',active:true,lastReceived:3,category:'service',deliveryMode:'muted',unreadCount:4,urgentCount:1};
 f.ui.receiverGate(true);f.ui.receiver([device,service,{id:ids.pending,name:'Unused',active:true,lastReceived:0,category:'subscription'}]);await f.ui.ai();
 await f.click(es['home-chat-tabs'],'Sources');assert.deepEqual(sourceOptions(es['home-chat-filters']),['All','Devices','Services']);
 selectSource(es['home-chat-filters'],'device');assert.deepEqual(f.rows(),['Чаты']);
 assert.ok(find(es.contacts,e=>e.className==='receiver-unread'&&e.textContent==='2'));
 assert.ok(find(es.contacts,e=>e.className==='receiver-priority'&&e.textContent==='Urgent · 1'));
 f.ui.receiver([{...device,unreadCount:0,urgentCount:0},service]);
 assert.equal(find(es.contacts,e=>e.className==='receiver-unread'),undefined);
 selectSource(es['home-chat-filters'],'service');assert.deepEqual(f.rows(),['CRM']);assert.equal(find(es.contacts,e=>e.className==='receiver-unread'),undefined);assert.ok(find(es.contacts,e=>e.textContent==='Muted'));
 f.ui.receiver([device,{...service,active:false}]);assert.deepEqual(f.rows(),['Чаты']);assert.deepEqual(sourceOptions(es['home-chat-filters']),['All','Devices']);
 await f.click(es['home-chat-tabs'],'Chats');assert.deepEqual(f.rows(),['GPT','Read fixture','Unread fixture']);assert.equal(es.sidebar.children[0],es['home-chat-filters']);assert.deepEqual(dots(es['home-chat-filters']).map(x=>x.dataset.filter),['all','unread']);
 await f.click(es['home-chat-tabs'],'AI');assert.deepEqual(f.rows(),['GPT']);assert.equal(es['home-chat-filters'].hidden,false);assert.equal(es['home-chat-filters'].attrs['aria-hidden'],'false');assert.equal(dots(es['home-chat-filters'])[1].disabled,true);assert.equal(dotCount(es['home-chat-filters']),undefined);assert.equal(es.sidebar.children[0],es['home-chat-filters']);
});

test('All mixes actual AI and human conversations in one sorted, searchable list; no duplicate, empty AI or invented unread',async()=>{
 const f=fixture('en'),{es}=f;f.setAi([{provider:'gpt',source:'ai',configured:true,updated:1},{provider:'gpt',source:'ai',configured:true,updated:4},{provider:'grok',source:'ai',configured:true,updated:3},{provider:'claude',source:'ai',configured:true,updated:0}]);await f.ui.ai();
 assert.deepEqual(f.rows(),['GPT','Read fixture','Grok','Unread fixture']);assert.ok(!find(es.contacts,x=>x.textContent==='Claude'));
 assert.equal(es.contacts.children.filter(x=>x.className.includes('ai-dialog-row')).length,2);
 assert.equal(find(es.contacts.children[0],e=>e.className==='unread-badge'),undefined);
 es['home-search-input'].value='gPt';f.ui.render();assert.deepEqual(f.rows(),['GPT']);assert.ok(!find(es.contacts,e=>e.className==='home-empty-action'));
 es['home-search-input'].value='read fixture';f.ui.render();assert.deepEqual(f.rows(),['Read fixture','Unread fixture']);
 es['home-search-input'].value='';await f.click(es['home-chat-filters'],'Unread');assert.deepEqual(f.rows(),['Unread fixture']);
 await f.click(es['home-chat-tabs'],'AI');assert.deepEqual(f.rows(),['GPT','Grok']);await f.click(es['home-chat-tabs'],'Chats');assert.deepEqual(f.rows(),['Unread fixture']);await f.click(es['home-chat-filters'],'All');assert.deepEqual(f.rows(),['GPT','Read fixture','Grok','Unread fixture']);
 f.contacts.splice(0);f.ui.render();assert.deepEqual(f.rows(),['GPT','Grok']);assert.equal(find(es.contacts,e=>e.className==='home-empty-action'),undefined);
 f.setAiGate(false);await f.ui.ai();assert.deepEqual(f.rows(),[]);assert.ok(find(es.contacts,e=>e.textContent==='No conversations yet'));assert.deepEqual(es['home-chat-tabs'].children.map(x=>x.textContent),['Chats','Channels']);
});


test('real unread dots retain per-folder selection, mix AI and personal counts, and never fabricate old-schema counts',async()=>{
 const f=fixture('en'),{es}=f;f.ui.bar();f.ui.render();f.setAi([{provider:'gpt',source:'ai',configured:true,updated:4,unread:3},{provider:'grok',source:'ai',configured:true,updated:1,unread:0}],true);await f.ui.ai();
 assert.equal(dotCount(es['home-chat-filters']),'5');assert.equal(rowCount(es.contacts,'GPT'),'3');assert.equal(rowCount(es.contacts,'Unread fixture'),'2');assert.equal(rowCount(es.contacts,'Read fixture'),undefined);assert.deepEqual(dots(es['home-chat-filters']).map(x=>x.attrs['aria-pressed']),['true','false']);
 await f.click(es['home-chat-filters'],'Unread');assert.deepEqual(f.rows(),['GPT','Unread fixture']);
 f.ui.groups({unreadSupported:true,hosted:[{id:ids.g,title:'Unread group',unread:4},{id:ids.source,title:'Read group',unread:0}],memberships:[]});
 await f.click(es['home-chat-tabs'],'Groups');assert.equal(dotCount(es['home-chat-filters']),'4');assert.equal(rowCount(es.contacts,'Unread group'),'4');assert.equal(rowCount(es.contacts,'Read group'),undefined);await f.click(es['home-chat-filters'],'Unread');assert.deepEqual(f.rows(),['Unread group']);
 await f.click(es['home-chat-tabs'],'AI');assert.equal(dotCount(es['home-chat-filters']),'3');await f.click(es['home-chat-filters'],'Unread');assert.deepEqual(f.rows(),['GPT']);
 await f.click(es['home-chat-tabs'],'Chats');assert.equal(dots(es['home-chat-filters'])[1].attrs['aria-pressed'],'true');assert.deepEqual(f.rows(),['GPT','Unread fixture']);
 f.contacts[0].unread=0;f.ui.render();assert.equal(dotCount(es['home-chat-filters']),'3');assert.deepEqual(f.rows(),['GPT']);
 f.setAi([{provider:'gpt',source:'ai',configured:true,updated:4}],false);await f.ui.ai();assert.equal(dotCount(es['home-chat-filters']),'0');assert.match(dots(es['home-chat-filters'])[1].attrs['aria-label'],/Personal messages only/);
 await f.click(es['home-chat-tabs'],'AI');assert.equal(dots(es['home-chat-filters'])[1].disabled,true);assert.equal(dotCount(es['home-chat-filters']),undefined);
 f.ui.receiverGate(true);f.ui.receiver([{id:ids.source,name:'Device',lastReceived:1,active:true,category:'device',unreadCount:2,deliveryMode:'quiet'},{id:ids.pending,name:'Muted',lastReceived:2,active:true,category:'service',unreadCount:1,deliveryMode:'muted'}]);
 await f.click(es['home-chat-tabs'],'Sources');assert.equal(dotCount(es['home-chat-filters']),'3');selectSource(es['home-chat-filters'],'service');assert.equal(dotCount(es['home-chat-filters']),'1');await f.click(es['home-chat-filters'],'Unread');assert.deepEqual(f.rows(),['Muted']);assert.ok(find(es.contacts,e=>e.className==='receiver-unread'&&e.textContent==='1'));
 f.ui.reset();f.ui.section('chats');assert.equal(dots(es['home-chat-filters'])[0].attrs['aria-pressed'],'true');
});


test('old group catalog serial cannot overwrite newer read acknowledgement counts',async()=>{
 const f=fixture('en'),{es}=f;
 const data={unreadSupported:true,hosted:[{id:ids.g,title:'Group',unread:4}],memberships:[]};f.ui.groups(data);await f.click(es['home-chat-tabs'],'Groups');
 const serial=f.ui.groupSeq();assert.equal(dotCount(es['home-chat-filters']),'4');f.ui.readGroup(ids.g,1);assert.equal(dotCount(es['home-chat-filters']),'1');assert.equal(f.ui.groups(data,serial),false);assert.equal(dotCount(es['home-chat-filters']),'1');
});

test('dot filters are symmetrical fixed-size touch targets without numeric visual styles',()=>{assert.match(css,/\.home-unread-filter\{[^}]*flex:0 0 44px;width:44px;min-width:44px;height:44px;padding:0/);assert.match(css,/\.home-unread-sphere\{width:12px;height:12px/);assert.doesNotMatch(css,/\.home-unread-count/);assert.match(css,/\.home-unread-filter\[aria-pressed=\"true\"\] \.home-unread-sphere/);});

 test('contact list and AI directory labels stay accessible without visible title rows',()=>{assert.match(html,/<nav id="contacts" aria-labelledby="contacts-title">/);assert.match(css,/#sidebar.contacts-section>\.list-title\{position:absolute;width:1px;height:1px;margin:0!important;padding:0;overflow:hidden;clip-path:inset\(50%\)/);assert.doesNotMatch(css,/\.ai-contact-section-head\{/);assert.match(html,/id="invite"/);assert.match(html,/id="connect"/);});


test('one search-row plus opens the correct action in Chats, Contacts and Calls without duplicate controls',async()=>{
 const f=fixture('en'),{es}=f;f.ui.bar();const plus=es['new-compose'];
 assert.equal(plus.hidden,false);assert.equal(plus.attrs['aria-label'],'New message');await plus.onclick();assert.equal(es['modal-title'].textContent,'Create');assert.ok(find(es.modal,e=>e.textContent==='Channel'));await f.click(es.modal,'New message');assert.deepEqual(f.opened,[['compose']]);
 await f.ui.ai();f.ui.section('contacts');assert.equal(es['new-compose'],plus);assert.equal(plus.hidden,false);assert.equal(plus.attrs['aria-label'],'Add');await plus.onclick();assert.deepEqual(f.opened,[['compose']]);assert.equal(es['modal-title'].textContent,'Add');assert.deepEqual(es.modal.children[0].children.map(e=>e.textContent),['Invite','Add contact','Add AI']);await f.click(es.modal,'Invite');await plus.onclick();await f.click(es.modal,'Add contact');await plus.onclick();await f.click(es.modal,'Add AI');assert.deepEqual(f.opened,[['compose'],['invite'],['connect'],['add-ai']]);
 assert.equal(find(es.contacts,e=>e.className==='ai-contact-section-head'||e.className==='ai-contact-add'),undefined);
 f.setAi([]);await f.ui.ai();assert.equal(plus.hidden,false);assert.equal(find(es.contacts,e=>e.className==='ai-contact-section'),undefined);await plus.onclick();await f.click(es.modal,'Add AI');assert.deepEqual(f.opened.at(-1),['add-ai']);
 f.ui.section('calls');assert.equal(plus.hidden,false);assert.equal(plus.attrs['aria-label'],'New call');await plus.onclick();assert.deepEqual(f.opened.at(-1),['new-call']);assert.equal(f.opened.length,6);
 f.ui.section('contacts');f.setAiGate(false);await f.ui.ai();assert.equal(plus.hidden,false);await plus.onclick();assert.deepEqual(es.modal.children[0].children.map(e=>e.textContent),['Invite','Add contact']);assert.equal(f.opened.length,6);await f.click(es.modal,'Invite');assert.deepEqual(f.opened.at(-1),['invite']);
 f.ui.section('chats');assert.equal(plus.hidden,false);assert.equal(plus.attrs['aria-label'],'New message');await plus.onclick();await f.click(es.modal,'New message');assert.deepEqual(f.opened.at(-1),['compose']);
 assert.equal((html.match(/id="new-compose"/g)||[]).length,1);
 assert.match(css,/#sidebar:not\(\.home-tabs-visible\):not\(\.contacts-section\):not\(\.calls-section\) \.home-search-row>#new-compose\{display:none\}/);
 assert.ok(320-24-12-44-34>=200);assert.match(css,/#sidebar>\.side-actions\{display:none\}/);assert.doesNotMatch(css,/#sidebar.contacts-section>\.side-actions\{display:grid\}/);
 // CSS cascade must not override the shared button's dynamic hidden state.
 assert.doesNotMatch(css,/#sidebar\.contacts-section #new-compose/);assert.doesNotMatch(css,/#sidebar.calls-section #new-compose/);
 assert.match(css,/\:is\(#notification-button,#update-button,#settings,#new-compose,#back\)[\s\S]*?color:#fff;background:radial-gradient\(circle at 30% 22%,#388bd6/);
});

test('Channels is always a visible folder, gate-off is honest, and primary plus offers group or channel',async()=>{
 const f=fixture('en'),{es}=f;f.ui.bar();f.ui.render();f.ui.groups({hosted:[{id:ids.g,title:'Fixture group',avatar:null}],memberships:[]});
 await f.click(es['home-chat-tabs'],'Channels');await new Promise(r=>setImmediate(r));
 assert.ok(find(es.contacts,e=>e.textContent==='Channels are not available on your server yet'));assert.equal(dots(es['home-chat-filters'])[1].disabled,true);assert.equal(dotCount(es['home-chat-filters']),undefined);
 assert.equal(f.rows().length,0);assert.equal(es['new-compose'].attrs['aria-label'],'Create channel');await f.click(es['home-chat-tabs'],'Groups');await es['new-compose'].onclick();
 assert.equal(es['modal-title'].textContent,'Create');assert.ok(find(es.modal,e=>e.textContent==='Group'));assert.ok(find(es.modal,e=>e.textContent==='Channel'));await f.click(es.modal,'Group');assert.deepEqual(f.opened.at(-1),['compose']);assert.equal((html.match(/id="new-compose"/g)||[]).length,1);
});

test('empty ready Channels is blank; only the top plus creates a channel, search empty remains honest',async()=>{
 const f=fixture('en'),{es}=f;f.setChannels([]);f.ui.bar();await f.click(es['home-chat-tabs'],'Channels');await new Promise(r=>setImmediate(r));
 assert.equal(es.contacts.children.length,0);
 assert.equal(find(es.contacts,e=>e.textContent==='No personal channels yet'||e.textContent==='Create channel'||e.tag==='button'),undefined);
 assert.equal(es['new-compose'].attrs['aria-label'],'Create channel');
 await es['new-compose'].onclick();assert.equal(es['modal-title'].textContent,'New channel');await new Promise(r=>setImmediate(r));
 es['home-search-input'].value='absent';f.ui.render();assert.ok(find(es.contacts,e=>e.textContent==='No channels found'));assert.equal(find(es.contacts,e=>e.tag==='button'),undefined);
 assert.doesNotMatch(css,/channel-empty-(?:wrap|create)/);assert.doesNotMatch(app,/channel-empty-(?:wrap|create)/);
});


test('marked server-synced agents follow built-in AI in Contacts, have visible localized labels and never reorder chats',async()=>{
 const f=fixture('en'),{es}=f;await f.ui.ai();
 const mark={contact:f.contacts[0].id,peer:f.contacts[0].peer,anchor:null,period:0,marked:1,revision:'a'.repeat(32)};
 f.ui.markAgents({agent_checks:[mark]});
 f.ui.section('contacts');
 assert.equal(es.contacts.children[0].className,'ai-contact-section');
 assert.deepEqual(f.rows(),['Unread fixture','Read fixture']);
 assert.equal(find(es.contacts.children[1],e=>e.className==='agent-directory-label')?.textContent,'Agent');
 assert.equal(find(es.contacts.children[2],e=>e.className==='agent-directory-label'),undefined);
 assert.equal(find(es.contacts.children[1],e=>e.className==='agent-contact-sr'),undefined);
 es['home-search-input'].value='Unread';f.ui.render();assert.deepEqual(f.rows(),['Unread fixture']);
 es['home-search-input'].value='';f.ui.section('chats');assert.deepEqual(f.rows(),['GPT','Read fixture','Unread fixture']);
 assert.equal(find(es.contacts,e=>e.className==='agent-directory-label'),undefined);
 assert.ok(find(es.contacts,e=>e.className==='agent-contact-sr'&&e.textContent==='Agent'));
 f.ui.section('contacts');f.contacts[0].archived=true;f.ui.render();
 assert.deepEqual(f.rows(),['Read fixture','Unread fixture']);assert.equal(find(es.contacts,e=>e.className==='agent-directory-label'),undefined);
 f.contacts[0].archived=false;f.ui.markAgents({agent_checks:[{...mark,marked:0}]});f.ui.render();assert.deepEqual(f.rows(),['Read fixture','Unread fixture']);
 assert.equal(find(es.contacts,e=>e.className==='agent-directory-label'),undefined);
 const ru=fixture('ru');await ru.ui.ai();ru.ui.markAgents({agent_checks:[mark]});ru.ui.section('contacts');assert.equal(find(ru.es.contacts,e=>e.className==='agent-directory-label')?.textContent,'Агент');
 assert.match(css,/\.agent-directory-label\{flex:0 0 auto;margin-inline-start:auto;color:var\(--muted\);font-size:12px/);
});


test('contact filters use four accessible choices, combine with search, toggle to all, never filter Chats or Calls',async()=>{
 const f=fixture('en'),{es}=f;await f.ui.ai();f.ui.markAgents({agent_checks:[{contact:'one',peer:'p',anchor:null,period:0,marked:1,revision:'b'.repeat(32)}]});f.ui.section('contacts');
 const bar=es['home-contact-filters'],[all,people,ai,agents]=bar.children;
 assert.equal(bar.hidden,false);assert.deepEqual(bar.children.map(b=>b.attrs['aria-label']),['All','People','Built-in AI','Agents']);assert.equal(all.attrs['aria-pressed'],'true');
 people.onclick();assert.deepEqual(f.rows(),['Read fixture']);assert.equal(people.attrs['aria-pressed'],'true');assert.equal(find(es.contacts,e=>e.className==='ai-contact-section'),undefined);
 ai.onclick();assert.deepEqual(f.rows(),[]);assert.ok(find(es.contacts,e=>e.className==='ai-contact-section'));
 agents.onclick();assert.deepEqual(f.rows(),['Unread fixture']);assert.equal(agents.attrs['aria-pressed'],'true');
 es['home-search-input'].value='missing';f.ui.render();assert.deepEqual(f.rows(),[]);assert.ok(find(es.contacts,e=>e.textContent==='No contacts found'));
 es['home-search-input'].value='';agents.onclick();assert.equal(all.attrs['aria-pressed'],'true');assert.deepEqual(f.rows(),['Unread fixture','Read fixture']);
 agents.onclick();all.onclick();assert.equal(all.attrs['aria-pressed'],'true');
 agents.onclick();f.ui.section('chats');assert.equal(bar.hidden,true);assert.deepEqual(f.rows(),['GPT','Read fixture','Unread fixture']);
 f.ui.section('calls');assert.equal(bar.hidden,true);assert.equal(f.calls(),1);
 assert.match(html,/id="home-contact-filters"[^>]*hidden>[\s\S]*?data-directory-filter="all"[\s\S]*?data-directory-filter="people"[\s\S]*?data-directory-filter="ai"[\s\S]*?data-directory-filter="agents"/);
 assert.match(css,/\.home-contact-filters>button\{[^}]*width:44px;height:44px/);
});

test('dots on inactive tabs follow real unread catalogs; channel marks persist after opening and new posts restore them',async()=>{
 const f=fixture('en'),{es}=f;
 const c={id:'1'.repeat(32),title:'News',topic:'AI',provider:'gpt',created:100,updated:200,posts:1};
 const d={id:'2'.repeat(32),title:'Tips',topic:'AI',provider:'gpt',created:100,updated:100,posts:0};
 f.setChannels([c,d]);await vm.runInContext('refreshChannels(true)',f.ctx);
 const byTab=cat=>es['home-chat-tabs'].children.find(e=>e.dataset.category===cat);
 const hasDot=e=>!!find(e,n=>n.className==='home-folder-dot');
 assert.ok(!hasDot(byTab('personal')));assert.ok(hasDot(byTab('channels')));
 assert.match(byTab('channels').attrs['aria-label'],/Unread: 1/);
 f.ui.groups({hosted:[{id:ids.g,title:'Group',unread:2}],memberships:[],unreadSupported:true});
 assert.ok(hasDot(byTab('groups')));
 f.setAi([{source:'ai',provider:'gpt',configured:true,updated:4,unread:3}],true);await f.ui.ai();
 assert.ok(hasDot(byTab('ai')));
 await f.click(es['home-chat-tabs'],'Channels');await new Promise(r=>setImmediate(r));assert.ok(!hasDot(byTab('channels')));
 const cards=()=>es.contacts.children.filter(e=>e.className.includes('channel-chat-row'));
 assert.equal(rowCount(es.contacts,'News'),'1');assert.equal(rowCount(es.contacts,'Tips'),undefined);
 await f.click(es['home-chat-filters'],'Unread');assert.deepEqual(f.rows(),['News']);
 vm.runInContext('channelMarkSeen(channelRows.find(c=>c.id==="'+c.id+'"))',f.ctx);
 assert.ok(!hasDot(byTab('channels')));assert.deepEqual(f.rows(),[]);
 vm.runInContext('channelSeen=null',f.ctx);assert.equal(vm.runInContext('channelUnreadCount()',f.ctx),0);
 f.setChannels([{...c,updated:201,posts:2},d]);await vm.runInContext('refreshChannels(true)',f.ctx);
 assert.ok(!hasDot(byTab('channels')));assert.deepEqual(f.rows(),['News']);
 await f.click(es['home-chat-tabs'],'Chats');assert.ok(!hasDot(byTab('channels')),'opening tab acknowledges notice even when channel stays unread');
 f.setChannels([{...c,updated:201,posts:3},d]);await vm.runInContext('refreshChannels(true)',f.ctx);assert.ok(hasDot(byTab('channels')),'new post while other tab selected lights dot');
 await f.click(es['home-chat-tabs'],'Channels');await new Promise(r=>setImmediate(r));assert.ok(!hasDot(byTab('channels')));assert.equal(rowCount(es.contacts,'News'),'2','channel retains unread count');
 await f.click(es['home-chat-tabs'],'Chats');assert.ok(!hasDot(byTab('channels')),'no repeat unless a new post arrives');
 f.setChannels([{...c,updated:202,posts:4},d]);await vm.runInContext('refreshChannels(true)',f.ctx);assert.ok(hasDot(byTab('channels')));
 f.contacts[0].unread=0;f.ui.render();assert.ok(!hasDot(byTab('personal')),'active tab does not show marker');
 assert.match(css,/\.home-chat-tab>\.home-folder-dot\{position:absolute/);
});
