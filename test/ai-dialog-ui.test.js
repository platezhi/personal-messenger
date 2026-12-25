import {translateUi,translateServerError,localeCode} from '../public/i18n.js';
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import * as office from '../public/office-artifacts.js';
const app=readFileSync(new URL('../public/app.js',import.meta.url),'utf8');
const source=app.slice(app.indexOf('// Separate owner-only AI chats'),app.indexOf('function select(c,open=true)'));
const groupVisibility=app.slice(app.indexOf('function groupsMvpVisibility(){'),app.indexOf('function groupsMvpOpen(){'));
function element(tag,text='',className=''){
 return {tag,textContent:text||'',className,children:[],value:'',dataset:{},attrs:{},hidden:false,scrollTop:0,scrollHeight:100,classList:{add(){}},append(...items){for(const item of items){this.children=this.children.filter(x=>x!==item);this.children.push(item);}},replaceChildren(...items){this.children=items;},remove(){this.removed=true;},before(e){this.beforeEntry=e;},setAttribute(k,v){this.attrs[k]=v;}};
}
const find=(e,p)=>p(e)?e:e.children.map(x=>find(x,p)).find(Boolean);
function fixture(enabled=true,language="ru",officeEnabled=false){
 const names=['gpt','grok','claude','gemini','deepseek'],agentInfo=Object.fromEntries(names.map(p=>[p,{name:p==='gpt'?'GPT':p[0].toUpperCase()+p.slice(1)}]));
 const es={contacts:element('nav'),app:element('main'),modal:element('dialog'),'modal-body':element('section'),'modal-title':element('h2'),'home-search-input':element('input')};
 let requests=[],turns=[],counter=0,downloads=[],toasts=[],gateStatus=enabled?200:404;
 const key='a'.repeat(32),config={configured:true,limit:10,used:0},contacts=[{id:'person',name:'Вова',peer:'https://peer',last_message_at:1,unread:2}];
 const ctx=vm.createContext({loadOffice:async()=>office,Blob,mediaDownload:(file,name)=>downloads.push({file,name}),uiText:x=>translateUi(language,x),uiServerError:x=>translateServerError(language,x),uiLocale:()=>localeCode(language),key,agentInfo,contacts,active:null,homeSection:'chats',contactRenderSig:'',chatCache:new Map(),storageByChat:{},callUsageByContact:{},chatWeight:()=>0,contactCallBytes:()=>0,uniqueContactCards:()=>contacts,callBytes:()=>'',paintAvatar(){},contactMatches:(c,q)=>c.name.includes(q),node:element,btn:(text,fn,cl)=>({...element('button',text,cl),onclick:fn}),aiAvatar:()=>element('span'),$:id=>es[id],id:()=>String(++counter),confirm:()=>{throw Error('Unexpected extra confirmation');},composerHasObject:s=>s.includes('\uFFFC'),composerObjectHint:'Стикер',toast(x){toasts.push(x);},showAgentConfig(){},showContactProfile(){},setHomeSection(){},renderCallHistory(){},select(){},
  closeModal(){es.modal.open=false;es['modal-body'].replaceChildren();},modal(title,...children){es.modal.open=true;es['modal-title'].textContent=title;es['modal-body'].replaceChildren(...children);},
  api:async(path,body)=>{
   requests.push({path,body});if(gateStatus!==200){const e=Error('disabled');e.status=gateStatus;throw e;}
   if(path==='ai-dialogs/list')return {version:1,sources:[{id:'personal',name:'Личные'},{id:'ai',name:'ИИ'},{id:'telegram',name:'Telegram'}],dialogs:names.map(p=>({source:'ai',provider:p,configured:p==='gpt',updated:turns.length&&p==='gpt'?2:0}))};
   if(path.startsWith('ai-dialogs/history'))return {config,turns,more:false,...(officeEnabled?{officeArtifacts:1}:{})};
   if(path==='ai-dialogs/send'){
    const marker=(body.artifactType==='xlsx'?'Excel':'Word')+' подготовлен. Файл доступен только в открытом предпросмотре; история хранит лишь эту отметку.';
    const row={id:body.id,prompt:body.prompt,answer:body.artifactType||body.prompt==='ordinary-marker'?marker:'тест-ответ',status:'answered',created:2,...(body.artifactType?{artifact_type:body.artifactType}:{})};turns=[...turns,row];
    const artifact=body.artifactType==='docx'?{v:1,type:'docx',title:'Чаты',paragraphs:['<script>не HTML</script>','Создать Word']}:{v:1,type:'xlsx',sheet:'Контакты',rows:[['=SUM(1)','Создать Excel']]};
    return {turn:row,...(body.artifactType?{artifactJson:body.prompt==='invalid'?'!':JSON.stringify(artifact)}:{})};
   }
   throw Error(path);
  }});
 vm.runInContext(source.replace("const loadAiOfficeModule=()=>import('./office-artifacts.js');","const loadAiOfficeModule=()=>loadOffice();")+'\nlet groupsMvpEntry={hidden:false};'+groupVisibility+'\nglobalThis.testUI={groupEntry:groupsMvpEntry,refresh:aiDialogRefresh,render:renderContacts,reset:aiDialogReset,filterBar:aiDialogFilterBar,select:showAiDialog};',ctx);
 return {es,ctx,ui:ctx.testUI,requests,downloads,toasts,disable:status=>{gateStatus=status;},click:async(e,label)=>{const x=find(e,y=>y.tag==='button'&&y.textContent===label);assert.ok(x,label);return x.onclick();}};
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

test('private Office controls localize RU/EN; spreadsheet, document and ordinary model answer never translate; download stays owner-only',async()=>{
 const off=fixture(true,'en');await off.ui.refresh();await off.ui.select('gpt');assert.equal(find(off.es['modal-body'],e=>e.textContent==='Create Word'),undefined);
 const status='Word подготовлен. Файл доступен только в открытом предпросмотре; история хранит лишь эту отметку.';
 for(const language of ['ru','en']){
  const f=fixture(true,language,true);await f.ui.refresh();await f.ui.select('gpt');const body=f.es['modal-body'];
  const label=(ru,en)=>language==='ru'?ru:en;
  assert.ok(find(body,e=>e.textContent.includes(label('API может списать средства','API charges may apply'))));
  assert.ok(find(body,e=>e.textContent.includes(label('История не передаётся','No history is sent'))));
  for(const [format,type,expected,content] of [['Word','docx','<script>не HTML</script>','Создать Word'],['Excel','xlsx','=SUM(1)','Создать Excel']]){
   const field=find(body,e=>e.tag==='textarea');field.value='Чаты';field.oninput();
   await f.click(body,label('Создать ','Create ')+format);
   const writes=f.requests.filter(r=>r.body);
   assert.equal(writes.at(-1).body.artifactType,type);assert.equal(writes.at(-1).body.prompt,'Чаты');assert.equal(writes.at(-1).body.consent,true);
   assert.ok(find(body,e=>e.textContent===expected));assert.ok(find(body,e=>e.textContent===content));
   assert.ok(find(body,e=>e.textContent===(''+label('Предпросмотр · ','Preview · ')+(type==='docx'?label('Документ.docx','Document.docx'):label('Таблица.xlsx','Spreadsheet.xlsx')))));
   assert.equal(f.downloads.length,type==='docx'?0:1);
   await f.click(body,label('Сохранить ','Save ')+format);
   assert.ok(f.downloads.at(-1).name.endsWith('.'+type));const file=new Uint8Array(await f.downloads.at(-1).file.arrayBuffer());assert.deepEqual([...file.slice(0,4)],[80,75,3,4]);
   assert.equal(f.requests.filter(r=>r.body).length,writes.length);
   const stale=find(body,e=>e.textContent===label('Сохранить ','Save ')+format).onclick;
   await f.click(body,label('Закрыть предпросмотр','Close preview'));await stale();assert.equal(f.downloads.length,type==='docx'?1:2);
  }
  assert.ok(find(body,e=>e.textContent===label(status,'Word file prepared. The file is only available in the open preview; history keeps only this status.')));
  // Even a provider answer exactly equal to the known status string is data, not UI.
  const field=find(body,e=>e.tag==='textarea');field.value='ordinary-marker';field.oninput();
  await f.click(body,label('Отправить','Send'));assert.ok(find(body,e=>e.textContent===status));
  const field2=find(body,e=>e.tag==='textarea');field2.value='invalid';field2.oninput();
  await f.click(body,label('Создать Word','Create Word'));assert.ok(f.toasts.includes(label('Не удалось создать файл. Автоповтора нет.','Could not create the file. No automatic retry.')));
  assert.equal(f.requests.filter(r=>r.body).length,4);assert.equal(f.downloads.length,2);
 }
});
