import {translateUi,translateServerError,localeCode} from '../public/i18n.js';
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
const app=readFileSync(new URL('../public/app.js',import.meta.url),'utf8');
const source=app.slice(app.indexOf('// Separate owner-only AI chats'),app.indexOf('function select(c,open=true)'));
const groupVisibility=app.slice(app.indexOf('function groupsMvpVisibility(){'),app.indexOf('function groupsMvpOpen(){'));
function element(tag,text='',className=''){
 return {tag,textContent:text||'',className,children:[],value:'',dataset:{},attrs:{},hidden:false,scrollTop:0,scrollHeight:100,classList:{add(){}},append(...items){for(const item of items){this.children=this.children.filter(x=>x!==item);this.children.push(item);}},replaceChildren(...items){this.children=items;},remove(){this.removed=true;},before(e){this.beforeEntry=e;},setAttribute(k,v){this.attrs[k]=v;}};
}
const find=(e,p)=>p(e)?e:e.children.map(x=>find(x,p)).find(Boolean);
function fixture(enabled=true,language="ru"){
 const names=['gpt','grok','claude','gemini','deepseek'],agentInfo=Object.fromEntries(names.map(p=>[p,{name:p==='gpt'?'GPT':p[0].toUpperCase()+p.slice(1)}]));
 const es={contacts:element('nav'),app:element('main'),modal:element('dialog'),'modal-body':element('section'),'modal-title':element('h2'),'home-search-input':element('input')};
 let requests=[],turns=[],counter=0,gateStatus=enabled?200:404;
 const key='a'.repeat(32),config={configured:true,limit:10,used:0},contacts=[{id:'person',name:'Вова',peer:'https://peer',last_message_at:1,unread:2}];
 const ctx=vm.createContext({uiText:x=>translateUi(language,x),uiServerError:x=>translateServerError(language,x),uiLocale:()=>localeCode(language),key,agentInfo,contacts,active:null,homeSection:'chats',contactRenderSig:'',chatCache:new Map(),storageByChat:{},callUsageByContact:{},chatWeight:()=>0,contactCallBytes:()=>0,uniqueContactCards:()=>contacts,callBytes:()=>'',paintAvatar(){},contactMatches:(c,q)=>c.name.includes(q),node:element,btn:(text,fn,cl)=>({...element('button',text,cl),onclick:fn}),aiAvatar:()=>element('span'),$:id=>es[id],id:()=>String(++counter),confirm:()=>{throw Error('Unexpected extra confirmation');},composerHasObject:s=>s.includes('\uFFFC'),composerObjectHint:'Стикер',toast(){},showAgentConfig(){},showContactProfile(){},setHomeSection(){},renderCallHistory(){},select(){},
  closeModal(){es.modal.open=false;es['modal-body'].replaceChildren();},modal(title,...children){es.modal.open=true;es['modal-title'].textContent=title;es['modal-body'].replaceChildren(...children);},
  api:async(path,body)=>{
   requests.push({path,body});if(gateStatus!==200){const e=Error('disabled');e.status=gateStatus;throw e;}
   if(path==='ai-dialogs/list')return {version:1,sources:[{id:'personal',name:'Личные'},{id:'ai',name:'ИИ'},{id:'telegram',name:'Telegram'}],dialogs:names.map(p=>({source:'ai',provider:p,configured:p==='gpt',updated:turns.length&&p==='gpt'?2:0}))};
   if(path.startsWith('ai-dialogs/history'))return {config,turns,more:false};
   if(path==='ai-dialogs/send'){turns=[{id:body.id,prompt:body.prompt,answer:'тест-ответ',status:'answered',created:2}];return {turn:turns[0]};}
   throw Error(path);
  }});
 vm.runInContext(source+'\nlet groupsMvpEntry={hidden:false};'+groupVisibility+'\nglobalThis.testUI={groupEntry:groupsMvpEntry,refresh:aiDialogRefresh,render:renderContacts,reset:aiDialogReset,filterBar:aiDialogFilterBar,select:showAiDialog};',ctx);
 return {es,ctx,ui:ctx.testUI,requests,disable:status=>{gateStatus=status;},click:async(e,label)=>{const x=find(e,y=>y.tag==='button'&&y.textContent===label);assert.ok(x,label);return x.onclick();}};
}
test('source filter, search and unread contact preserved; AI chooser explicit send, no additional popup, placeholder guard and isolated payload',async()=>{
 const f=fixture();await f.ui.refresh();const {es}=f;
 assert.deepEqual(es.contacts.beforeEntry.children.map(x=>x.textContent),['Все','Личные','ИИ']);
 assert.ok(find(es.contacts,e=>e.textContent==='Вова'));assert.ok(find(es.contacts,e=>e.className==='unread-badge'&&e.textContent==='2'));assert.ok(find(es.contacts,e=>e.textContent==='GPT'));
 await f.click(es.contacts.beforeEntry,'Личные');assert.equal(f.ui.groupEntry.hidden,false);assert.ok(find(es.contacts,e=>e.textContent==='Вова'));assert.equal(find(es.contacts,e=>e.textContent==='GPT'),undefined);
 await f.click(es.contacts.beforeEntry,'ИИ');assert.equal(f.ui.groupEntry.hidden,true);assert.equal(find(es.contacts,e=>e.textContent==='Вова'),undefined);
 es['home-search-input'].value='no match';f.ui.render();assert.equal(find(es.contacts,e=>e.textContent==='GPT'),undefined);
 es['home-search-input'].value='';f.ui.render();
 await f.click(es.contacts,'Новый диалог ИИ');assert.ok(find(es['modal-body'],e=>e.textContent==='Grok'));
 await f.ui.select('gpt');assert.equal(es['modal-title'].textContent,'Диалог · GPT');
 const field=find(es['modal-body'],e=>e.tag==='textarea');field.value='\uFFFC';field.oninput();
 await f.click(es['modal-body'],'Отправить');assert.equal(f.requests.filter(r=>r.body).length,0);
 field.value='Привет';field.oninput();await f.click(es['modal-body'],'Отправить');const writes=f.requests.filter(r=>r.body);assert.equal(writes.length,1);assert.equal(writes[0].body.provider,'gpt');assert.equal(writes[0].body.prompt,'Привет');assert.equal(writes[0].body.consent,true);assert.equal(writes[0].body.contact,undefined);assert.ok(find(es['modal-body'],e=>e.textContent==='тест-ответ'));
 f.ui.reset();assert.ok(es.contacts.beforeEntry.removed);assert.equal(es.modal.open,false);assert.equal(es['modal-body'].children.length,0);
});
test('flag off preserves normal contacts and no AI controls',async()=>{
 const f=fixture(false);await f.ui.refresh();f.ui.render();assert.equal(f.es.contacts.beforeEntry,undefined);assert.ok(find(f.es.contacts,e=>e.textContent==='Вова'));assert.equal(find(f.es.contacts,e=>e.textContent==='Новый диалог ИИ'),undefined);
});

test('downgrade/feature removal clears AI filter, old modal and private draft while restoring contact rows',async()=>{
 const f=fixture();await f.ui.refresh();await f.click(f.es.contacts.beforeEntry,'ИИ');await f.ui.select('gpt');
 const draft=find(f.es['modal-body'],e=>e.tag==='textarea');draft.value='private draft';draft.oninput();f.disable(405);await f.ui.refresh();
 assert.equal(f.es.modal.open,false);assert.equal(f.es['modal-body'].children.length,0);assert.ok(f.es.contacts.beforeEntry.removed);assert.ok(find(f.es.contacts,e=>e.textContent==='Вова'));assert.equal(f.ui.groupEntry.hidden,false);
});

test('owner AI source labels, disclosure and input localize but written messages remain exact',async()=>{
 const f=fixture(true,'en');await f.ui.refresh();assert.deepEqual(f.es.contacts.beforeEntry.children.map(x=>x.textContent),['All','Personal','AI']);await f.ui.select('gpt');assert.equal(f.es['modal-title'].textContent,'Chat · GPT');assert.ok(find(f.es['modal-body'],e=>e.textContent.includes('This chat is yours only')));const field=find(f.es['modal-body'],e=>e.tag==='textarea');field.value='Чаты';field.oninput();await f.click(f.es['modal-body'],'Send');assert.equal(f.requests.find(r=>r.body).body.prompt,'Чаты');assert.ok(find(f.es['modal-body'],e=>e.textContent==='тест-ответ'));
});
