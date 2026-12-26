import {translateUi,translateServerError,localeCode} from '../public/i18n.js';
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import {webcrypto} from 'node:crypto';
import * as office from '../public/office-artifacts.js';
const app=readFileSync(new URL('../public/app.js',import.meta.url),'utf8');
const pickerHelper=app.slice(app.indexOf('let attachmentMenu=null;'),app.indexOf('// Media controls:'));
const enterHelper=app.slice(app.indexOf('function composerEnter('),app.indexOf('// Measure the real textarea'));
const source=app.slice(app.indexOf('// Separate owner-only AI chats'),app.indexOf('function select(c,open=true)'));
const modalBackSource=app.slice(app.indexOf('function modalBack(){'),app.indexOf('function sheetCard('));
function element(tag,text='',className=''){
 return {tag,textContent:text||'',className,children:[],value:'',dataset:{},attrs:{},hidden:false,disabled:false,style:{},events:{},requestSubmit(){this.onsubmit?.({preventDefault(){}});},scrollTop:0,scrollHeight:100,clientHeight:60,addEventListener(t,fn){this.events[t]=fn;},focus(){this.focused=true;},querySelector(cl){return find(this,x=>'.'+x.className===cl);},querySelectorAll(sel){const key=sel==='[data-home-unread-id]'?'homeUnreadId':null;const all=[];const walk=e=>{if(key&&e.dataset[key])all.push(e);for(const child of e.children)walk(child);};walk(this);return all;},getBoundingClientRect(){const hidden=this.dataset.homeUnreadId?.startsWith('b');return {left:0,right:100,top:hidden?200:0,bottom:hidden?240:60};},classList:{add(){},toggle(){}},append(...items){for(const item of items){this.children=this.children.filter(x=>x!==item);this.children.push(item);item.parentNode=this;}},prepend(...items){this.children.unshift(...items);},replaceChildren(...items){this.children=items;},remove(){this.removed=true;if(this.parentNode)this.parentNode.children=this.parentNode.children.filter(x=>x!==this);},removeAttribute(k){delete this.attrs[k];},contains(x){return x===this||this.children.some(c=>c.contains?.(x));},before(e){this.beforeEntry=e;},setAttribute(k,v){this.attrs[k]=v;}};
}
const find=(e,p)=>p(e)?e:e.children.map(x=>find(x,p)).find(Boolean);
function fixture(enabled=true,language="ru",officeEnabled=false,configured=true,options={}){
 if(typeof configured==="object"){options=configured;configured=true;}
 const names=['gpt','grok','claude','gemini','deepseek'],agentInfo=Object.fromEntries(names.map(p=>[p,{name:p==='gpt'?'GPT':p[0].toUpperCase()+p.slice(1)}]));
 const es={contacts:element('nav'),app:element('main'),modal:element('dialog'),'modal-body':element('section'),'modal-title':element('h2'),'home-search-input':element('input'),'home-chat-tabs':element('div'),'home-chat-filters':element('div'),'new-compose':element('button'),'contacts-title':element('span'),'sidebar':element('aside')};
 const savedOffice=new Map();let channels=[],posts=[],channelCreateFailed=false,allow=false,requests=[],turns=options.initialTurns||[],counter=0,downloads=[],toasts=[],gateStatus=enabled?200:404,releaseSend,startSend,releaseCatalog,releaseRecovery,startRecovery,sendAttempts=0;const startedSend=new Promise(r=>startSend=r),startedRecovery=new Promise(r=>startRecovery=r);
 const modalHistory=[];
 let titleText="";Object.defineProperty(es["modal-title"],"textContent",{get(){return titleText+this.children.map(x=>x.textContent).join("");},set(v){titleText=v;this.children=[];}});const clearTitle=es["modal-title"].replaceChildren;es["modal-title"].replaceChildren=function(...children){titleText="";clearTitle.apply(this,children);};
 const key='a'.repeat(32),config={configured:true,model:'gpt-6-luna',limit:10,used:options.exhausted?10:3},contacts=[{id:'person',name:'Вова',peer:'https://peer',last_message_at:1,unread:2}];
 const ctx=vm.createContext({URL,...(options.share?{File,navigator:{canShare:()=>true,share:options.share}}:{}),document:{hidden:!!options.hidden},...(options.Image?{Image:options.Image}:{}),setTimeout,clearTimeout,TextDecoder,btoa,modalHistory,cleanupMediaModal(){},renderModalScreen(title,children){es.modal.open=true;es["modal-title"].textContent=title;es["modal-body"].replaceChildren(...children);},loadOffice:async()=>office,Blob,AbortController,fetch:options.imageFetch,loadImage:options.imageModule?async()=>options.imageModule:undefined,releaseMediaDownload(){},mediaDownload:(file,name)=>downloads.push({file,name}),uiText:x=>translateUi(language,x),uiServerError:x=>translateServerError(language,x),uiLocale:()=>localeCode(language),key,me:'Owner',agentInfo,contacts,active:null,homeSection:'chats',contactRenderSig:'',chatCache:new Map(),storageByChat:{},callUsageByContact:{},groupsMvpEntry:false,chatWeight:()=>0,contactCallBytes:()=>0,uniqueContactCards:()=>contacts,callBytes:()=>'',paintAvatar(){},uiIcon:()=>element('svg'),contactMatches:(c,q)=>c.name.includes(q),node:element,btn:(text,fn,cl)=>({...element('button',text,cl),onclick:fn}),aiAvatar:p=>element('span',p==='gpt'?'GPT':'GR','ai-avatar'),$:id=>es[id],id:()=>options.channels?String(++counter).padStart(32,'0'):String(++counter),confirm:()=>{throw Error('Unexpected extra confirmation');},composerHasObject:s=>s.includes('\uFFFC'),composerObjectHint:'Стикер',toast(x){toasts.push(x);},showAgentConfig(p){es.modal.open=true;es['modal-title'].textContent='Settings '+p;},showAgentList(){ctx.modal('Мои ИИ');},showInviteMenu(){ctx.modal('Новое приглашение');},invitationEntry(){ctx.modal('Подключиться по приглашению');},settingsRow:(label,icon,color,fn)=>({...element('button',label),onclick:fn}),settingsGroup:(...rows)=>{const g=element('div');g.append(...rows);return g;},showContactProfile(){},setHomeSection(){},renderCallHistory(){},select(){},closeModal(){es.modal.open=false;modalHistory.length=0;es['modal-body'].replaceChildren();},
  modal(title,...children){const previous=es['modal-title'].textContent;if(options.modalHistory&&es.modal.open&&previous&&title!==previous){const earlier=modalHistory.map(e=>e.title).lastIndexOf(title);if(earlier>=0)modalHistory.splice(earlier);else modalHistory.push({title:previous,children:[...es['modal-body'].children],scroll:0});}es.modal.open=true;es['modal-title'].textContent=title;es['modal-body'].replaceChildren(...children);},
  api:async(path,body,timeoutMs)=>{
   requests.push({path,body,...(timeoutMs===undefined?{}:{timeoutMs})});
   if(path.startsWith('channels/')){
    if(!options.channels){const e=Error('disabled');e.status=404;throw e;}
    if(path==='channels/list')return {version:1,manualOnly:true,...(options.channelSetupRequired&&!channels.length?{setupRequired:true}:{}),channels:channels.map(c=>({...c,posts:posts.filter(p=>p.channel===c.id).length})),...(options.channelAvatars?{avatarSupported:true}:{})};
    if(path==='channels/create'){let c=channels.find(x=>x.id===body.id);if(!c){c={id:body.id,title:body.title,topic:body.topic,provider:body.provider,created:1,updated:1,posts:0};channels.push(c);}if(options.failChannelCreateOnce&&!channelCreateFailed){channelCreateFailed=true;throw Error('Lost ACK');}return {channel:c};}
    if(path.startsWith('channels/posts?')){const id=new URLSearchParams(path.split('?')[1]).get('channel');return {channel:channels.find(x=>x.id===id),posts:posts.filter(p=>p.channel===id),more:false,nextBefore:null,...(options.channelAvatars?{avatarSupported:true}:{}),...(options.channelPhotos?{photoSupported:true}:{})};}
    if(path==='channels/avatar'&&options.channelAvatars){const c=channels.find(x=>x.id===body.channel);c.avatar=body.avatar;return {channel:c.id,avatar:c.avatar};}
    if(path==='channels/photo-post'&&options.channelPhotos){const post={id:body.id,channel:body.channel,text:body.text,created:2,source:'owner',photo:1};posts=posts.filter(p=>p.id!==body.id);posts.push(post);if(options.failPhotoOnce){options.failPhotoOnce=false;throw Error('Lost ACK');}return {post};}
    if(path==='channels/post'){const post={id:body.id,channel:body.channel,text:body.text,created:2,source:'owner'};posts.push(post);return {post};}
   }
   if(gateStatus!==200){const e=Error('disabled');e.status=gateStatus;throw e;}
   if(path==='ai-dialogs/list'){if(options.holdCatalogAfterSend&&turns.length)await new Promise(r=>releaseCatalog=r);return {version:1,sources:[{id:'personal',name:'Личные'},{id:'ai',name:'ИИ'},{id:'telegram',name:'Telegram'}],dialogs:names.map(p=>({source:'ai',provider:p,configured:configured&&p==='gpt',updated:options.staleCatalog?0:turns.length&&p==='gpt'?2:0,...(options.unread?{unread:turns.filter(t=>(!t.provider||t.provider===p)&&t.unread===true).length}:{})})),...(options.unread?{unreadSupported:true}:{})};}
   if(path==='gpt-config'||path.startsWith('agent-config?provider='))return config;
   if(path.startsWith('ai-dialogs/history')){const q=new URLSearchParams(path.split('?')[1]),provider=q.get('provider'),before=q.get('before'),rows=turns.filter(t=>(!t.provider||t.provider===provider)&&(!before||t.created<Number(before)));const size=options.pageSize||40;if(options.holdRecoveryHistory&&sendAttempts===1){startRecovery();await new Promise(r=>releaseRecovery=r);}const currentModel=provider==='grok'&&options.grokModel?options.grokModel:config.model;return {config:{...config,model:currentModel},turns:rows.slice(-size),more:rows.length>size,...(options.unread?{unreadSupported:true}:{}),...(officeEnabled?{officeArtifacts:1,...(options.noOfficeStorage?{}:{officeStorage:1})}:{}),...(options.imageGeneration&&provider==='gpt'?{imageGeneration:1}:{}),...(options.attachmentAnalysis?{attachmentAnalysis:{version:1,model:currentModel,formats:provider==='grok'&&options.grokTextOnly?['text/plain']:['image/jpeg','image/png','text/plain'],imageMax:1024*1024,textMax:12000}}:{})};}
   if(path.startsWith('ai-dialogs/artifact?')){const q=new URLSearchParams(path.split('?')[1]),record=savedOffice.get(q.get('id'));if(!record||record.provider!==q.get('provider'))throw Error('missing');return record;}
   if(path==='ai-image/quote')return {id:'a'.repeat(32),expires:Date.now()+60000,signature:'b'.repeat(64),model:'gpt-image-2.6-flare',size:816,quality:'low',format:'webp',priceVariable:true,dailyLimit:1,textInputPerMillionUsd:5,imageOutputPerMillionUsd:30};
   if(path==='ai-dialogs/read'){for(const t of turns)if(body.ids.includes(t.id))t.unread=false;return {unread:turns.filter(t=>t.unread===true).length};}
   if(path==='ai-dialogs/send'||path==='ai-dialogs/analyze'){
    startSend();sendAttempts++;if(options.holdSend)await new Promise(r=>releaseSend=r);if(options.failSend)throw Error('fixture network failure');
    if(options.rateOnce&&sendAttempts===1){config.used=config.limit;const e=Error('fixture 429');e.status=429;throw e;}
    if(options.badAckOnce&&sendAttempts===1)return {turn:{id:'other-request',status:'answered',prompt:'wrong',answer:'wrong'}};
    const marker=(body.artifactType==='xlsx'?'Excel':'Word')+' подготовлен. Файл доступен только в открытом предпросмотре; история хранит лишь эту отметку.';
    const row={id:body.id,provider:body.provider,prompt:body.prompt,answer:body.artifactType||body.prompt==='ordinary-marker'?marker:'тест-ответ',status:'answered',created:Date.UTC(2026,11,25,12)+counter,...(body.artifactType?{artifact_type:body.artifactType,artifact_saved:!!options.persistOffice}: {})};turns=[...turns,row];
    const artifact=body.artifactType==='docx'?{v:1,type:'docx',title:'Чаты',paragraphs:['<script>не HTML</script>','Создать Word']}:{v:1,type:'xlsx',sheet:'Контакты',rows:[['=SUM(1)','Создать Excel']]};
    if(body.artifactType&&options.persistOffice)savedOffice.set(body.id,{id:body.id,provider:body.provider,type:body.artifactType,artifactJson:JSON.stringify(artifact)});
    if(options.lostAckOnce&&sendAttempts===1)throw Error('fixture lost response');
    return {turn:row,...(body.artifactType?{artifactJson:body.prompt==='invalid'?'!':JSON.stringify(artifact)}:{})};
   }
   throw Error(path);
  }});
 if(options.realLogos){
  const logoSource=app.slice(app.indexOf('// Owner-selected local logos.'),app.indexOf('async function showAgentList(')),nodes=[],stored=new Map();
  const rich=(tag,text,cl)=>{const e=element(tag,text,cl);let value=e.textContent;Object.defineProperty(e,'textContent',{get(){return value+this.children.map(x=>x.textContent||'').join('');},set(v){value=v;for(const x of this.children)x.parentNode=null;this.children=[];}});
   const append=e.append;e.append=function(...xs){append.apply(this,xs);for(const x of xs)x.parentNode=this;};
   e.replaceChildren=function(...xs){this.textContent='';this.append(...xs);};nodes.push(e);return e;};
  ctx.node=rich;ctx.btn=(text,fn,cl)=>Object.assign(rich('button',text,cl),{onclick:fn});ctx.crypto=webcrypto;ctx.TextEncoder=TextEncoder;ctx.addressB64=x=>Buffer.from(x).toString('base64');ctx.addressUnb64=x=>Uint8Array.from(Buffer.from(x,'base64'));ctx.localStorage={getItem:k=>stored.get(k),setItem:(k,v)=>stored.set(k,v)};ctx.document={querySelectorAll:()=>nodes.filter(n=>n.dataset.localAiLogo)};
  vm.runInContext(logoSource+'\nglobalThis.logoTest={reset:resetLocalAiLogos,seal:localAiLogoSeal,read:readLocalAiLogos,write:v=>localStorage.setItem(localAiLogoSlot,v)};',ctx);
 }
 ctx.AbortController=AbortController;ctx.document.addEventListener=()=>{};ctx.document.createElementNS=(_ns,tag)=>element(tag);
 const opened=[];ctx.compressAvatar=async()=>options.avatarUpload;ctx.window={matchMedia:()=>({matches:true}),open(...args){opened.push(args);}};
 vm.runInContext(pickerHelper+'\n'+enterHelper+'\n'+source.replace("const loadAiOfficeModule=()=>import('./office-artifacts.js');","const loadAiOfficeModule=()=>loadOffice();").replace("const loadAiImageModule=()=>import('./ai-image-output.js');","const loadAiImageModule=()=>loadImage();")+'\n'+modalBackSource+'\nglobalThis.testUI={back:modalBack,refresh:aiDialogRefresh,render:renderContacts,reset:aiDialogReset,resetChannels,filterBar:aiDialogFilterBar,select:showAiDialog,profile:openAiContactProfile,officePreview:(p,type,raw)=>showAiOfficePreview(p,type,raw,()=>true,agentInfo[p].name),section:s=>{homeSection=s;aiDialogFilterBar();renderContacts();}};',ctx);
 return {es,ctx,ui:ctx.testUI,requests,downloads,toasts,opened,disable:status=>{gateStatus=status;},setModel:model=>{config.model=model;},setLimit:limit=>{config.limit=limit;},startedSend,startedRecovery,releaseRecovery:()=>releaseRecovery?.(),releaseSend:()=>releaseSend?.(),releaseCatalog:()=>releaseCatalog?.(),allow:()=>{allow=true;},click:async(e,label)=>{const x=find(e,y=>y.tag==='button'&&(y.textContent===label||y.attrs['aria-label']===label));assert.ok(x,label);return x.onclick();}};
}
test('source filter, search and unread contact preserved; AI chooser explicit send, no additional popup, placeholder guard and isolated payload',async()=>{
 const f=fixture();await f.ui.refresh();const {es}=f;
 assert.deepEqual(es['home-chat-tabs'].children.map(x=>x.textContent),['Чаты','ИИ','Каналы']);
 assert.ok(find(es.contacts,e=>e.textContent==='Вова'));assert.ok(find(es.contacts,e=>e.className==='unread-badge'&&e.textContent==='2'));assert.equal(find(es.contacts,e=>e.textContent==='GPT'),undefined);
 await f.click(es['home-chat-tabs'],'ИИ');assert.equal(find(es.contacts,e=>e.textContent==='Вова'),undefined);assert.equal(find(es.contacts,e=>e.textContent==='GPT'),undefined);assert.ok(find(es.contacts,e=>e.textContent==='Пока нет диалогов ИИ'));assert.equal(es['home-chat-filters'].hidden,false);assert.equal(es['home-chat-filters'].attrs['aria-hidden'],'false');assert.ok(find(es['home-chat-filters'],e=>e.dataset.filter==='unread').disabled);
 es['home-search-input'].value='no match';f.ui.render();assert.equal(find(es.contacts,e=>e.textContent==='GPT'),undefined);
 es['home-search-input'].value='';f.ui.render();
 assert.equal(find(es.contacts,e=>e.textContent==='Новый диалог ИИ'),undefined);f.ui.section('contacts');
 const aiSection=find(es.contacts,e=>e.className==='ai-contact-section');assert.ok(aiSection);assert.equal(es.contacts.children[0],aiSection);assert.equal(aiSection.attrs['role'],'group');assert.equal(aiSection.attrs['aria-label'],'Мои ИИ');assert.equal(find(aiSection,e=>e.textContent==='Мои ИИ'),undefined);assert.equal(find(aiSection,e=>e.attrs['aria-label']==='Добавить ИИ'),undefined);const add=es['new-compose'];assert.equal(add.attrs['aria-label'],'Добавить');assert.equal(add.hidden,false);await add.onclick();assert.equal(es['modal-title'].textContent,'Добавить');await f.click(es['modal-body'],'Добавить ИИ');assert.equal(es['modal-title'].textContent,'Мои ИИ');
 const aiContact=find(es.contacts,e=>e.className==='contact ai-contact-row');assert.ok(aiContact);assert.ok(find(aiContact,e=>e.textContent==='GPT'));assert.equal(find(es.contacts,e=>e.textContent==='Grok'),undefined);assert.equal(f.requests.filter(r=>r.body).length,0);
 await find(aiContact,e=>e.className==='contact-main').onclick();assert.equal(es['modal-title'].textContent,'Профиль ИИ');assert.ok(find(es['modal-body'],e=>e.textContent==='gpt-6-luna'));assert.ok(find(es['modal-body'],e=>e.textContent==='3 / 10'));assert.ok(find(es['modal-body'],e=>e.textContent==='Ключ сохранён · ••••••'));assert.equal(f.requests.filter(r=>r.body).length,0);
 await f.click(es['modal-body'],'Чат');assert.equal(es['modal-title'].textContent,'GPT');
 const field=find(es['modal-body'],e=>e.tag==='textarea');field.value='\uFFFC';field.oninput();
 await f.click(es['modal-body'],'Отправить');assert.equal(f.requests.filter(r=>r.body).length,0);
 field.value='Привет';field.oninput();await f.click(es['modal-body'],'Отправить');const writes=f.requests.filter(r=>r.body);assert.equal(writes.length,1);assert.equal(writes[0].body.provider,'gpt');assert.equal(writes[0].body.prompt,'Привет');assert.equal(writes[0].body.consent,true);assert.equal(writes[0].body.contact,undefined);assert.ok(find(es['modal-body'],e=>e.textContent==='тест-ответ'));
 f.ui.section('chats');assert.ok(find(es.contacts,e=>e.textContent==='GPT'));f.ui.reset();assert.deepEqual(es['home-chat-tabs'].children.map(x=>x.textContent),['Чаты','Каналы']);
});
test('flag off preserves normal contacts and no AI controls',async()=>{
 const f=fixture(false);await f.ui.refresh();f.ui.render();f.ui.filterBar();assert.deepEqual(f.es['home-chat-tabs'].children.map(x=>x.textContent),['Чаты','Каналы']);assert.ok(find(f.es.contacts,e=>e.textContent==='Вова'));assert.equal(find(f.es.contacts,e=>e.textContent==='Новый диалог ИИ'),undefined);
});

test('owner AI source labels, disclosure and input localize but written messages remain exact',async()=>{
 const f=fixture(true,'en');await f.ui.refresh();assert.deepEqual(f.es['home-chat-tabs'].children.map(x=>x.textContent),['Chats','AI','Channels']);await f.ui.select('gpt');assert.equal(f.es['modal-title'].textContent,'GPT');assert.ok(find(f.es['modal-body'],e=>e.textContent.includes('This chat is yours only')));const field=find(f.es['modal-body'],e=>e.tag==='textarea');field.value='Чаты';field.oninput();await f.click(f.es['modal-body'],'Send');assert.equal(f.requests.find(r=>r.body).body.prompt,'Чаты');assert.ok(find(f.es['modal-body'],e=>e.textContent==='тест-ответ'));
});

test('Office creation panel is absent even when enabled; saved Office status and guarded local preview remain supported',async()=>{
 const status='Word подготовлен. Файл доступен только в открытом предпросмотре; история хранит лишь эту отметку.';
 for(const language of ['ru','en']){
  const f=fixture(true,language,true,true,{initialTurns:[{id:'old',prompt:'old',answer:status,status:'answered',artifact_type:'docx',created:1}]});await f.ui.refresh();await f.ui.select('gpt');const body=f.es['modal-body'];
  const label=(ru,en)=>language==='ru'?ru:en;
  for(const text of ['Создать Word','Создать Excel','Create Word','Create Excel','Создать файл','Create file'])assert.equal(find(body,e=>e.tag==='button'&&(e.textContent===text||e.attrs['aria-label']===text)),undefined);
  assert.equal(find(body,e=>e.className==='ai-chat-format-menu'),undefined);
  assert.ok(find(body,e=>e.textContent===label(status,'Word file prepared. The file is only available in the open preview; history keeps only this status.')));
  for(const [format,type,raw,expected] of [['Word','docx',{v:1,type:'docx',title:'Чаты',paragraphs:['<script>не HTML</script>']},'<script>не HTML</script>'],['Excel','xlsx',{v:1,type:'xlsx',sheet:'Контакты',rows:[['=SUM(1)']]},'=SUM(1)']]){
   await f.ui.officePreview('gpt',type,JSON.stringify(raw));assert.ok(find(body,e=>e.textContent===expected));
   const save=find(body,e=>e.textContent===label('Сохранить ','Save ')+format),stale=save.onclick;
   await stale();assert.ok(f.downloads.at(-1).name.endsWith('.'+type));const bytes=new Uint8Array(await f.downloads.at(-1).file.arrayBuffer());assert.deepEqual([...bytes.slice(0,4)],[80,75,3,4]);
   const count=f.downloads.length;await f.click(body,label('Закрыть предпросмотр','Close preview'));await stale();assert.equal(f.downloads.length,count);
  }
  assert.equal(f.requests.filter(r=>r.body).length,0);assert.equal(f.downloads.length,2);
  const field=find(body,e=>e.tag==='textarea');field.value='ordinary-marker';field.oninput();await f.click(body,label('Отправить','Send'));assert.ok(find(body,e=>e.textContent===status));assert.equal(f.requests.filter(r=>r.body).length,1);assert.equal(f.requests.find(r=>r.body).body.artifactType,undefined);
  await assert.rejects(f.ui.officePreview('gpt','docx','!'));assert.equal(f.downloads.length,2);
 }
});

test('AI profile reads owner config, displays real limits and hidden key, no fictitious call or image/video action',async()=>{
 for(const language of ['ru','en']){
  const f=fixture(true,language);await f.ui.refresh();await f.ui.profile('gpt');const body=f.es['modal-body'];
  assert.equal(f.es['modal-title'].textContent,language==='ru'?'Профиль ИИ':'AI profile');assert.ok(find(body,e=>e.textContent==='3 / 10'));assert.ok(find(body,e=>e.textContent==='gpt-6-luna'));
  assert.ok(find(body,e=>e.textContent===(language==='ru'?'Ключ сохранён · ••••••':'Key saved · ••••••')));assert.equal(find(body,e=>e.tag==='input'),undefined);
  for(const label of ['Звонок','Видео','Картинка','Call','Video','Image'])assert.equal(find(body,e=>e.tag==='button'&&e.textContent===label),undefined);
  await f.click(body,language==='ru'?'Настройки ИИ':'AI settings');assert.equal(f.es['modal-title'].textContent,'Settings gpt');assert.equal(f.requests.filter(r=>r.body).length,0);assert.ok(f.requests.some(r=>r.path==='gpt-config'));
 }
});

test('directory AI section exists only after a saved key, above normal contacts and hidden on unmatched search',async()=>{
 const empty=fixture(true,'ru',false,false);await empty.ui.refresh();empty.ui.section('contacts');assert.equal(find(empty.es.contacts,e=>e.className==='ai-contact-section'),undefined);assert.ok(find(empty.es.contacts,e=>e.textContent==='Вова'));
 const ready=fixture();await ready.ui.refresh();ready.ui.section('contacts');assert.equal(ready.es.contacts.children[0].className,'ai-contact-section');assert.ok(find(ready.es.contacts,e=>e.textContent==='GPT'));ready.es['home-search-input'].value='no match';ready.ui.render();assert.equal(find(ready.es.contacts,e=>e.className==='ai-contact-section'),undefined);
});

test('personal AI screen uses real history, distinct bubbles, question timestamp only, a compact disclosure and one bottom composer',async()=>{
 const created=Date.UTC(2026,11,25,12),turns=[{id:'1',prompt:'Чаты',answer:'Контакты',status:'answered',created},{id:'2',prompt:'Older failure',error:'fixture diagnostic',status:'error',created:created+1000}];const f=fixture(true,'en',false,{initialTurns:turns});await f.ui.refresh();await f.ui.select('gpt');const body=f.es['modal-body'];
 const screen=find(body,e=>e.className==='ai-chat-screen'),history=find(screen,e=>e.className.includes('ai-chat-history')),footer=find(screen,e=>e.className==='ai-chat-footer');
 assert.ok(screen&&history&&footer);assert.equal(screen.children.at(-1),footer);assert.ok(find(history,e=>e.className==='ai-chat-message'&&e.textContent==='Чаты'));assert.ok(find(history,e=>e.className.includes('ai-dialog-in')&&e.textContent==='Контакты'));assert.equal(history.children.filter(x=>x.className.includes('ai-chat-message-row')&&x.className.includes(' out')).length,2);
 const times=history.children.flatMap(x=>x.children.flatMap(y=>y.children.filter(z=>z.tag==='time')));assert.equal(times.length,2);assert.match(times[0].textContent,/\d+:\d+/);assert.match(find(history,x=>x.className==='day').textContent,/December/);
 assert.match(find(screen,e=>e.className==='ai-chat-summary').textContent,/API charges may apply/);assert.equal(find(screen,e=>e.className==='ai-chat-detail').hidden,true);assert.equal(find(screen,e=>e.className==='ai-chat-notice').hidden,true);assert.equal(f.es['modal-title'].textContent,'GPT');
 await f.click(f.es['modal-title'],'How AI uses chat history');assert.equal(find(screen,e=>e.className==='ai-chat-detail').hidden,false);assert.equal(find(screen,e=>e.className==='ai-chat-notice').hidden,false);
 assert.equal(f.requests.filter(x=>x.body).length,0);
 assert.ok(find(footer,e=>e.attrs['aria-label']==='Send'&&e.textContent==='↑'));
});
test('scroll pagination prepends saved history without calling AI; button and keyboard remain explicit, composer grows and IME does not send',async()=>{
 const turns=[1,2,3,4].map(n=>({id:String(n),prompt:'q'+n,answer:'a'+n,status:'answered',created:n*1000}));const f=fixture(true,'en',false,{initialTurns:turns,pageSize:2});await f.ui.refresh();await f.ui.select('gpt');const body=f.es['modal-body'],history=find(body,e=>e.className.includes('ai-chat-history')),field=find(body,e=>e.tag==='textarea');
 assert.equal(find(history,e=>e.textContent==='q1'),undefined);await f.click(body,'Previous');assert.ok(find(history,e=>e.textContent==='q1'));assert.ok(find(history,e=>e.textContent==='q4'));assert.equal(f.requests.filter(x=>x.body).length,0);
 field.scrollHeight=108;field.value='multiline\nquestion';field.oninput();assert.equal(field.style.height,'110px');
 let prevented=0;field.events.compositionstart();field.onkeydown({key:'Enter',isComposing:true,preventDefault(){prevented++;}});field.events.compositionend();assert.equal(prevented,0);
 field.onkeydown({key:'Enter',shiftKey:true,preventDefault(){prevented++;}});assert.equal(prevented,0);assert.equal(f.requests.filter(x=>x.body).length,0);
 field.onkeydown({key:'Enter',preventDefault(){prevented++;}});assert.equal(prevented,1);await f.startedSend;await new Promise(r=>setTimeout(r,0));assert.equal(f.requests.filter(x=>x.body).length,1);
});
test('in-flight answer stays on original provider; switching dialog preserves another draft and never auto-sends',async()=>{
 const f=fixture(true,'en',false,{holdSend:true});await f.ui.refresh();await f.ui.select('gpt');let field=find(f.es['modal-body'],e=>e.tag==='textarea');field.value='GPT question';field.oninput();const pending=f.click(f.es['modal-body'],'Send');await f.startedSend;
 assert.ok(find(f.es['modal-body'],e=>e.textContent==='GPT question'));await f.ui.select('grok');field=find(f.es['modal-body'],e=>e.tag==='textarea');field.value='Grok draft';field.oninput();f.releaseSend();await pending;
 assert.equal(f.es['modal-title'].textContent,'Grok');assert.equal(field.value,'Grok draft');assert.equal(find(f.es['modal-body'],e=>e.textContent==='тест-ответ'),undefined);
 assert.equal(f.requests.filter(x=>x.body).length,1);await f.ui.select('gpt');assert.ok(find(f.es['modal-body'],e=>e.textContent==='тест-ответ'));assert.equal(f.requests.filter(x=>x.body).length,1);
});
test('transport failure restores text and identical explicit retry id, keeps error visible with no automatic write',async()=>{
 const f=fixture(true,'en',false,{failSend:true});await f.ui.refresh();await f.ui.select('gpt');const body=f.es['modal-body'],field=find(body,e=>e.tag==='textarea');field.value='retry me';field.oninput();await f.click(body,'Send');
 assert.equal(field.value,'retry me');assert.match(find(body,e=>e.className==='ai-chat-live').textContent,/fixture network failure/);assert.match(find(body,e=>e.className==='ai-chat-live').textContent,/No automatic retry/);assert.equal(f.requests.filter(x=>x.body).length,1);await f.click(body,'Send');const writes=f.requests.filter(x=>x.body);assert.equal(writes.length,2);assert.equal(writes[0].body.id,writes[1].body.id);
});

test('reopening the same provider during a pending request resumes saved answer without a second send',async()=>{
 const f=fixture(true,'ru',false,{holdSend:true});await f.ui.refresh();await f.ui.select('gpt');let field=find(f.es['modal-body'],e=>e.tag==='textarea');field.value='pending';field.oninput();const pending=f.click(f.es['modal-body'],'Отправить');await f.startedSend;
 await f.ui.select('grok');await f.ui.select('gpt');field=find(f.es['modal-body'],e=>e.tag==='textarea');assert.equal(field.disabled,true);f.releaseSend();await pending;await new Promise(r=>setTimeout(r,300));
 assert.equal(f.requests.filter(x=>x.body).length,1);assert.equal(field.disabled,false);assert.equal(field.value,'');assert.ok(find(f.es['modal-body'],e=>e.textContent==='тест-ответ'));
});
test('chat layout reserves keyboard-safe viewport, history scrolling and persistent bottom composer',()=>{
 const css=readFileSync(new URL('../public/style.css',import.meta.url),'utf8');
 assert.match(css,/#modal\.detail-sheet:has\(\.ai-chat-screen\)\[open\][^{]*\{[^}]*height:var\(--app-vh,100dvh\)/);
 assert.match(css,/\.ai-chat-history\{[^}]*flex:1 1 auto;min-height:0;overflow:auto/);
 assert.match(css,/\.ai-chat-footer\{[^}]*flex:none;[^}]*safe-area-inset-bottom/);
});

test('profile header with actual text-only brand fallback preserves exact title and opens the owner profile without generation',async()=>{
 const f=fixture(true,'en');await f.ui.refresh();await f.ui.select('gpt');assert.equal(f.es['modal-title'].textContent,'GPT');const profile=find(f.es['modal-title'],x=>x.attrs['aria-label']==='AI profile · GPT');assert.ok(profile);const avatar=find(profile,x=>x.className.includes('ai-avatar'));assert.equal(avatar.dataset.aiHeaderLabel,'GPT');assert.equal(avatar.textContent,'');await profile.onclick();assert.equal(f.es['modal-title'].textContent,'AI profile');assert.ok(find(f.es['modal-body'],x=>x.textContent==='gpt-6-luna'));assert.equal(f.requests.filter(x=>x.body).length,0);
});

test('fresh gate removal closes new-format private profile/chat, clears draft, restores personal contacts and never sends',async()=>{
 const f=fixture();await f.ui.refresh();await f.ui.select('gpt');const field=find(f.es['modal-body'],e=>e.tag==='textarea');field.value='private draft';field.oninput();f.disable(405);await f.ui.refresh();assert.equal(f.es.modal.open,false);assert.equal(f.es['modal-body'].children.length,0);assert.deepEqual(f.es['home-chat-tabs'].children.map(x=>x.textContent),['Чаты','Каналы']);assert.ok(find(f.es.contacts,x=>x.textContent==='Вова'));assert.equal(f.requests.filter(x=>x.body).length,0);
});

test('main owner reset destroys suspended private AI profile as well as the visible screen',async()=>{
 const f=fixture(true,'en');await f.ui.refresh();await f.ui.profile('gpt');
 f.ctx.modalHistory.push({title:'AI profile'});
 f.es['modal-title'].textContent='Other settings';
 assert.equal(f.es.modal.open,true);f.ui.reset();assert.equal(f.es.modal.open,false);assert.equal(f.es['modal-body'].children.length,0);
});

test('Back from an AI header profile rebuilds the chat with live controls, header avatar and unsent draft',async()=>{
 const f=fixture(true,'en',true,true,{modalHistory:true});await f.ui.refresh();await f.ui.select('gpt');
 const field=find(f.es['modal-body'],e=>e.tag==='textarea');field.value='unsent fixture';field.oninput();
 await f.click(f.es['modal-title'],'AI profile · GPT');
 assert.equal(f.es['modal-title'].textContent,'AI profile');
 await f.ui.back();await new Promise(r=>setImmediate(r));
 assert.equal(f.es['modal-title'].textContent,'GPT');
 const restored=find(f.es['modal-body'],e=>e.tag==='textarea');assert.equal(restored.value,'unsent fixture');
 assert.notEqual(restored,field);assert.ok(find(f.es['modal-title'],e=>e.attrs['aria-label']==='AI profile · GPT'));
 assert.equal(f.requests.filter(x=>x.body).length,0);
 restored.value='explicit message';restored.oninput();await f.click(f.es['modal-body'],'Send');
 assert.equal(f.requests.filter(x=>x.body).length,1);
 assert.equal(f.requests.find(x=>x.body).body.prompt,'explicit message');
});

test('Back from Chat to the AI profile refreshes owner configuration and leaves the chat button live',async()=>{
 const f=fixture(true,'en',false,true,{modalHistory:true});await f.ui.refresh();await f.ui.profile('gpt');
 await f.click(f.es['modal-body'],'Chat');assert.equal(f.es['modal-title'].textContent,'GPT');
 await f.ui.back();await new Promise(r=>setImmediate(r));assert.equal(f.es['modal-title'].textContent,'AI profile');
 await f.click(f.es['modal-body'],'Chat');assert.equal(f.es['modal-title'].textContent,'GPT');
 assert.equal(f.requests.filter(x=>x.body).length,0);
});


test('Back cannot reactivate a suspended private AI screen after its gate/session resets',async()=>{
 const f=fixture(true,'en',false,true,{modalHistory:true});await f.ui.refresh();await f.ui.profile('gpt');await f.click(f.es['modal-body'],'Chat');
 f.ui.reset();const requests=f.requests.length;await f.ui.back();
 assert.equal(f.es.modal.open,false);assert.equal(f.requests.length,requests);
});

test('private attachment fixture: hidden by default, explicit choice/preview, no automatic upload and one send',async()=>{
 const off=fixture();await off.ui.refresh();await off.ui.select('gpt');assert.equal(find(off.es['modal-body'],x=>x.attrs['aria-label']==='Выбрать файл для анализа').hidden,true);
 const f=fixture(true,'ru',false,true,{attachmentAnalysis:true});await f.ui.refresh();await f.ui.select('gpt');
 const screen=f.es['modal-body'],attach=find(screen,x=>x.attrs['aria-label']==='Выбрать файл для анализа');assert.equal(attach.hidden,false);
 const fileInput=find(screen,x=>x.type==='file'),field=find(screen,x=>x.className==='ai-chat-field');
 const bytes=new TextEncoder().encode('fixture selected text');fileInput.files=[{name:'fixture.txt',type:'text/plain',size:bytes.length,arrayBuffer:async()=>bytes.buffer}];
 const before=f.requests.length;await fileInput.onchange();assert.equal(f.requests.length,before);
 const preview=find(screen,x=>x.className==='ai-chat-attachment-preview');assert.equal(preview.hidden,false);
 assert.ok(find(preview,x=>x.textContent.includes('fixture.txt')));assert.ok(find(preview,x=>x.textContent.includes('fixture selected text')));
 field.value='объясни';field.oninput();await f.click(screen,'Отправить файл выбранному ИИ');const req=f.requests.filter(x=>x.path==='ai-dialogs/analyze');
 assert.equal(req.length,1);assert.deepEqual(JSON.parse(JSON.stringify(req[0].body.attachment)),{mime:'text/plain',base64:Buffer.from(bytes).toString('base64')});
 assert.equal(req[0].body.analysisConsent,true);assert.equal(req[0].body.model,'gpt-6-luna');assert.equal(preview.hidden,true);
 assert.equal(f.requests.filter(x=>x.path==='ai-dialogs/send').length,0);
});

test('invalid attachment and navigation never fall back to sending full-history text without explicit removal',async()=>{
 const f=fixture(true,'ru',false,true,{attachmentAnalysis:true});await f.ui.refresh();await f.ui.select('gpt');let screen=f.es['modal-body'],field=find(screen,x=>x.className==='ai-chat-field'),input=find(screen,x=>x.type==='file');
 field.value='объясни этот файл';field.oninput();const bytes=new Uint8Array([1,2,3]);input.files=[{name:'bad.png',type:'image/png',size:3,arrayBuffer:async()=>bytes.buffer}];await input.onchange();
 assert.ok(find(screen,x=>x.textContent.includes('Файл не готов')));assert.equal(find(screen,x=>x.className==='ai-chat-send').disabled,true);await find(screen,x=>x.className==='ai-chat-send').onclick();assert.equal(f.requests.filter(x=>x.body).length,0);
 await f.ui.select('grok');await f.ui.select('gpt');screen=f.es['modal-body'];field=find(screen,x=>x.className==='ai-chat-field');assert.equal(field.value,'объясни этот файл');assert.ok(find(screen,x=>x.textContent.includes('Файл не готов')));await find(screen,x=>x.className==='ai-chat-send').onclick();assert.equal(f.requests.filter(x=>x.body).length,0);
 await f.click(screen,'Убрать файл');await f.click(screen,'Отправить');assert.equal(f.requests.filter(x=>x.path==='ai-dialogs/send').length,1);
});

test('image analysis waits for bounded decode and model-change invalidation requires explicit reselect',async()=>{
 let release,decodes=0;class FakeImage{constructor(){this.naturalWidth=1;this.naturalHeight=1;}decode(){decodes++;return new Promise(r=>release=r);}removeAttribute(){}}
 const f=fixture(true,'en',false,true,{attachmentAnalysis:true,Image:FakeImage});await f.ui.refresh();await f.ui.select('gpt');const screen=f.es['modal-body'],field=find(screen,x=>x.className==='ai-chat-field'),input=find(screen,x=>x.type==='file');
 const bytes=Uint8Array.from(Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGP4z8AAAAMBAQDJ/pLvAAAAAElFTkSuQmCC','base64'));
 const select=()=>{input.files=[{type:'image/png',name:'fixture.png',size:bytes.length,arrayBuffer:async()=>bytes.buffer}];return input.onchange();};
 field.value='selected image only';field.oninput();const preparing=select();await new Promise(r=>setImmediate(r));assert.equal(decodes,1);const send=find(screen,x=>x.className==='ai-chat-send');assert.equal(send.disabled,true);await send.onclick();assert.equal(f.requests.filter(x=>x.body).length,0);release();await preparing;assert.equal(send.disabled,false);
 f.setModel('gpt-6.2-sol');await f.click(f.es['modal-title'],'How AI uses chat history');await f.click(screen,'Refresh history');assert.equal(send.disabled,true);assert.ok(find(screen,x=>x.textContent.includes('File is not ready')));await send.onclick();assert.equal(f.requests.filter(x=>x.body).length,0);
 const reselect=select();await new Promise(r=>setImmediate(r));release();await reselect;assert.equal(send.disabled,false);await send.onclick();const writes=f.requests.filter(x=>x.body);assert.equal(writes.length,1);assert.equal(writes[0].path,'ai-dialogs/analyze');assert.equal(writes[0].body.model,'gpt-6.2-sol');
});
test('actual decode failure does not enable text fallback in a private AI screen',async()=>{
 class BrokenImage{decode(){return Promise.reject(Error('bad decode'));}removeAttribute(){}}
 const f=fixture(true,'en',false,true,{attachmentAnalysis:true,Image:BrokenImage});await f.ui.refresh();await f.ui.select('gpt');const screen=f.es['modal-body'],field=find(screen,x=>x.className==='ai-chat-field'),input=find(screen,x=>x.type==='file');
 const bytes=Uint8Array.from(Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGP4z8AAAAMBAQDJ/pLvAAAAAElFTkSuQmCC','base64'));field.value='explain';field.oninput();input.files=[{type:'image/png',name:'invalid.png',size:bytes.length,arrayBuffer:async()=>bytes.buffer}];await input.onchange();assert.ok(find(screen,x=>x.textContent.includes('File is not ready')));await find(screen,x=>x.className==='ai-chat-send').onclick();assert.equal(f.requests.filter(x=>x.body).length,0);
});

test('real local-logo helper keeps actual AI chat title identity after async fallback, restored image, image error and session scrub',async()=>{
 const f=fixture(true,'ru',false,true,{realLogos:true});await f.ui.refresh();await f.ui.select('grok');
 const title=f.es['modal-title'],header=()=>find(title,e=>Object.hasOwn(e.dataset,'aiHeaderLabel'));
 await f.ctx.logoTest.read();await Promise.resolve();assert.equal(title.textContent,'Grok');assert.equal(header().textContent,'');assert.equal(header().dataset.aiHeaderLabel,'GR');
 // Actual showAiDialog current() must still allow a send after asynchronous no-pack fallback.
 let field=find(f.es['modal-body'],e=>e.tag==='textarea');field.value='first';field.oninput();await f.click(f.es['modal-body'],'Отправить');assert.equal(f.requests.filter(r=>r.body).at(-1).body.prompt,'first');
 // Load a stored synthetic logo pack, then open the real dialog again.
 const data='data:image/jpeg;base64,/9j/AA==',json=JSON.stringify({v:1,logos:Object.fromEntries(['gpt','grok','claude','gemini','deepseek'].map(p=>[p,data]))});
 f.ctx.fixturePack=json;const pack=vm.runInContext('JSON.parse(fixturePack)',f.ctx);const sealed=await f.ctx.logoTest.seal(f.ctx.key,pack);f.ctx.logoTest.write(sealed);f.ctx.logoTest.reset();
 await f.ui.select('grok');await f.ctx.logoTest.read();await Promise.resolve();
 const logo=header().children[0];assert.equal(logo.src,data);assert.equal(header().dataset.localAiLogoPresent,'true');assert.equal(title.textContent,'Grok');
 logo.onerror();assert.equal(header().textContent,'');assert.equal(header().children.length,0);assert.equal(header().dataset.localAiLogoPresent,undefined);assert.equal(title.textContent,'Grok');
 field=find(f.es['modal-body'],e=>e.tag==='textarea');field.value='second';field.oninput();await f.click(f.es['modal-body'],'Отправить');assert.equal(f.requests.filter(r=>r.body).at(-1).body.prompt,'second');
 // Reset/owner change scrubs any previously painted logo and leaves title unchanged.
 await f.ui.select('grok');await f.ctx.logoTest.read();await Promise.resolve();assert.equal(header().children.length,1);
 f.ctx.logoTest.reset();f.ctx.key='different-owner';assert.equal(header().children.length,0);assert.equal(header().textContent,'');assert.equal(title.textContent,'Grok');assert.equal(await f.ctx.logoTest.read(),null);
});

test('opening empty AI chat does not list it; confirmed first turn appears in All before catalog refresh returns',async()=>{
 const f=fixture(true,'en',false,true,{holdCatalogAfterSend:true});await f.ui.refresh();assert.equal(find(f.es.contacts,x=>x.className==='contact ai-dialog-row'),undefined);
 await f.ui.select('gpt');assert.equal(find(f.es.contacts,x=>x.className==='contact ai-dialog-row'),undefined);const field=find(f.es['modal-body'],x=>x.tag==='textarea');field.value='hello';field.oninput();await f.click(f.es['modal-body'],'Send');assert.ok(find(f.es.contacts,x=>x.className==='contact ai-dialog-row'));assert.equal(f.requests.filter(x=>x.body).length,1);f.releaseCatalog();await new Promise(r=>setTimeout(r,0));const row=find(f.es.contacts,x=>x.className==='contact ai-dialog-row');assert.ok(row);await find(row,x=>x.className==='contact-main').onclick();assert.equal(f.es['modal-title'].textContent,'GPT');assert.ok(find(f.es['modal-body'],x=>x.textContent==='тест-ответ'));assert.equal(f.requests.filter(x=>x.body).length,1);
});

test('private AI chat mirrors message rows, shows only proven request times, compact info and normal auto-grow',async()=>{
 const created=Date.UTC(2026,11,25,12),f=fixture(true,'en',true,true,{initialTurns:[{id:'one',prompt:'Question',answer:'Answer',status:'answered',created}]});
 await f.ui.refresh();await f.ui.select('gpt');const body=f.es['modal-body'],screen=find(body,e=>e.className==='ai-chat-screen'),history=find(screen,e=>e.className.includes('ai-chat-history'));
 const out=find(history,e=>e.className==='message-row out ai-chat-message-row'),incoming=find(history,e=>e.className==='message-row in ai-chat-message-row');
 assert.ok(out&&incoming);assert.ok(find(out,e=>e.className.includes('bubble out')));assert.ok(find(incoming,e=>e.className.includes('ai-dialog-in')));assert.ok(find(out,e=>e.tag==='time'));assert.equal(find(incoming,e=>e.tag==='time'),undefined);
 const refresh=find(screen,e=>e.attrs['aria-label']==='Refresh history');assert.equal(refresh.hidden,true);await f.click(f.es['modal-title'],'How AI uses chat history');assert.equal(refresh.hidden,false);await f.click(f.es['modal-title'],'How AI uses chat history');assert.equal(refresh.hidden,true);
 const summary=find(screen,e=>e.className==='ai-chat-summary'),quota=find(screen,e=>e.className==='ai-chat-quota');assert.match(summary.textContent,/API charges may apply/);assert.doesNotMatch(quota.textContent,/charges/);assert.match(quota.textContent,/3 \/ 10/);
 const field=find(screen,e=>e.tag==='textarea');field.scrollHeight=500;field.value='line '.repeat(100);field.oninput();assert.equal(field.style.overflowY,'auto');assert.ok(parseInt(field.style.height)>46&&parseInt(field.style.height)<=158);
 field.value='';field.scrollHeight=46;field.oninput();assert.equal(field.style.overflowY,'hidden');assert.ok(parseInt(field.style.height)<=50);
});

test('private AI composer clones the existing ordinary-chat SVGs and keeps accessible send and attachment labels',async()=>{
 const f=fixture(true,'en',false,true,{attachmentAnalysis:true});
 const selectors=[];f.ctx.document={querySelector(selector){selectors.push(selector);return {cloneNode(deep){assert.equal(deep,true);return element('svg','',selector);}};}};
 await f.ui.refresh();await f.ui.select('gpt');const body=f.es['modal-body'];
 const send=find(body,e=>e.attrs['aria-label']==='Send'),plus=find(body,e=>e.attrs['aria-label']==='Choose attachment to analyze');
 assert.ok(send&&plus);assert.equal(send.textContent,'');assert.equal(plus.textContent,'');assert.equal(plus.children[0].className,'#new-compose svg');
 assert.equal(send.children[0].className,'#composer .send svg');assert.equal(find(body,e=>e.className==='ai-chat-icon ai-chat-attach'),undefined);assert.deepEqual(selectors,['#new-compose svg','#composer .send svg']);
});


test('AI unread ACK only for actually visible answered IDs, not hidden, pending or historical read turns',async()=>{
 const visible='a'.repeat(32),hidden='b'.repeat(32),pending='c'.repeat(32),old='d'.repeat(32);
 const turns=[{id:visible,prompt:'1',answer:'a',status:'answered',created:1,unread:true},{id:hidden,prompt:'2',answer:'b',status:'answered',created:2,unread:true},{id:pending,prompt:'3',status:'pending',created:3,unread:true},{id:old,prompt:'4',answer:'d',status:'answered',created:4,unread:false}];
 const f=fixture(true,'ru',false,true,{initialTurns:turns.map(x=>({...x})),unread:true});await f.ui.refresh();await f.ui.select('gpt');await new Promise(r=>setImmediate(r));
 const read=f.requests.filter(x=>x.path==='ai-dialogs/read');assert.equal(read.length,1);assert.deepEqual(JSON.parse(JSON.stringify(read[0].body)),{provider:'gpt',ids:[visible]});
 const history=find(f.es['modal-body'],e=>e.className.includes('ai-dialog-history'));history.events.scroll();await new Promise(r=>setImmediate(r));assert.equal(f.requests.filter(x=>x.path==='ai-dialogs/read').length,1);
 const g=fixture(true,'ru',false,true,{initialTurns:turns.map(x=>({...x})),unread:true,hidden:true});await g.ui.refresh();await g.ui.select('gpt');await new Promise(r=>setImmediate(r));assert.equal(g.requests.filter(x=>x.path==='ai-dialogs/read').length,0);
});


test('Contacts plus opens one local menu, actions work only after explicit click, Back restores menu',async()=>{
 const f=fixture(true,'ru',false,true,{modalHistory:true});await f.ui.refresh();f.ui.section('contacts');const plus=f.es['new-compose'];const before=f.requests.length;
 await plus.onclick();assert.equal(f.es['modal-title'].textContent,'Добавить');assert.equal(f.requests.length,before);
 await f.click(f.es['modal-body'],'Пригласить');assert.equal(f.es['modal-title'].textContent,'Новое приглашение');await f.ui.back();assert.equal(f.es['modal-title'].textContent,'Добавить');
 await f.click(f.es['modal-body'],'Добавить контакт');assert.equal(f.es['modal-title'].textContent,'Подключиться по приглашению');await f.ui.back();assert.equal(f.es['modal-title'].textContent,'Добавить');
 await f.click(f.es['modal-body'],'Добавить ИИ');assert.equal(f.es['modal-title'].textContent,'Мои ИИ');await f.ui.back();assert.equal(f.es['modal-title'].textContent,'Добавить');await f.ui.back();assert.equal(f.es.modal.open,false);assert.equal(f.requests.length,before);
});

test('explicit AI channel command creates only after editable owner confirmation, without any paid provider call',async()=>{
 const f=fixture(true,'ru',false,true,{channels:true,modalHistory:true});await f.ui.refresh();await f.ui.select('gpt');
 const field=find(f.es['modal-body'],e=>e.tag==='textarea');field.value='Создай новостной канал про Космос';field.oninput();await f.click(f.es['modal-body'],'Отправить');await new Promise(r=>setImmediate(r));
 assert.equal(f.es['modal-title'].textContent,'Новый канал');assert.equal(f.requests.filter(r=>r.body).length,0);
 const title=find(f.es['modal-body'],e=>e.tag==='input'),topic=find(f.es['modal-body'],e=>e.tag==='textarea');assert.equal(title.value,'Космос');assert.equal(topic.value,'Космос');title.value='Мой космос';
 await f.click(f.es['modal-body'],'Создать канал');await new Promise(r=>setImmediate(r));
 const writes=f.requests.filter(r=>r.body);assert.equal(writes.length,1);assert.equal(writes[0].path,'channels/create');assert.equal(writes[0].body.title,'Мой космос');assert.equal(writes[0].body.topic,'Космос');assert.equal(writes[0].body.provider,'gpt');assert.equal(writes[0].body.action,'create-channel');assert.equal(writes[0].body.consent,true);assert.match(writes[0].body.id,/^[a-f0-9]{32}$/);
 assert.equal(f.es['modal-title'].textContent,'Канал');assert.ok(find(f.es['modal-body'],e=>e.textContent.includes('автоматических новостей нет')));const feed=f.es['modal-body'].children[0],form=find(feed,e=>e.className==='channel-feed-compose'),actions=find(feed,e=>e.className==='channel-feed-actions');assert.equal(form.hidden,true);await find(feed.channelHeader,e=>e.className==='channel-feed-menu').onclick();await f.click(actions,'Добавить запись');assert.equal(form.hidden,false);const note=find(form,e=>e.tag==='textarea');note.value='Моя заметка';note.oninput();await f.click(form,'Добавить запись');assert.equal(f.requests.filter(r=>r.body).at(-1).path,'channels/post');assert.ok(find(f.es['modal-body'],e=>e.textContent==='Моя заметка'));assert.equal(f.requests.filter(r=>r.path==='ai-dialogs/send').length,0);
});
test('disabled channel gate and cancel leave original AI draft intact with no paid send',async()=>{
 const f=fixture(true,'ru',false,true,{modalHistory:true});await f.ui.refresh();await f.ui.select('gpt');
 const field=find(f.es['modal-body'],e=>e.tag==='textarea');field.value='Создай канал про космос';field.oninput();await f.click(f.es['modal-body'],'Отправить');await new Promise(r=>setImmediate(r));
 assert.equal(f.es['modal-title'].textContent,'Новый канал');assert.ok(find(f.es['modal-body'],e=>e.textContent==='Каналы пока недоступны на твоём сервере'));assert.ok(find(f.es['modal-body'],e=>e.textContent==='Создать канал').disabled);
 f.ui.back();await new Promise(r=>setImmediate(r));assert.equal(find(f.es['modal-body'],e=>e.tag==='textarea').value,'Создай канал про космос');assert.equal(f.requests.filter(r=>r.body).length,0);
});

test('channel setup-required first use and lost create ACK retry keep one ID; owner reset removes channel state',async()=>{
 const f=fixture(true,'en',false,true,{channels:true,channelSetupRequired:true,failChannelCreateOnce:true,modalHistory:true});
 await f.ui.refresh();await f.ui.select('gpt');
 const field=find(f.es['modal-body'],e=>e.tag==='textarea');field.value='Create a news channel about Robotics';field.oninput();await f.click(f.es['modal-body'],'Send');await new Promise(r=>setImmediate(r));
 assert.equal(f.es['modal-title'].textContent,'New channel');assert.equal(find(f.es['modal-body'],e=>e.tag==='input').value,'Robotics');
 await f.click(f.es['modal-body'],'Create channel');assert.equal(f.es['modal-title'].textContent,'New channel');
 const first=f.requests.filter(r=>r.path==='channels/create')[0];assert.ok(first);assert.equal(first.body.consent,true);
 await f.click(f.es['modal-body'],'Create channel');const writes=f.requests.filter(r=>r.path==='channels/create');assert.equal(writes.length,2);assert.deepEqual(writes[0].body,writes[1].body);assert.equal(f.es['modal-title'].textContent,'Channel');assert.equal(f.requests.filter(r=>r.path==='ai-dialogs/send').length,0);
 f.ui.resetChannels();assert.equal(f.es.modal.open,false);assert.equal(f.es['modal-body'].children.length,0);
});

test('AI header info starts collapsed, explicit tap reveals quota and privacy; first-use hint and actionable limit stay visible',async()=>{
 const f=fixture(true,'en',false,true,{exhausted:true});await f.ui.refresh();await f.ui.select('gpt');const body=f.es['modal-body'],heading=f.es['modal-title'];
 const notice=find(body,e=>e.className==='ai-chat-notice'),info=find(heading,e=>e.attrs['aria-label']==='How AI uses chat history');
 assert.ok(info&&notice);assert.equal(heading.textContent,'GPT');assert.equal(notice.hidden,true);assert.equal(info.attrs['aria-expanded'],'false');
 assert.match(find(body,e=>e.className==='ai-chat-empty').textContent,/not end-to-end encrypted.*API charges may apply/);
 assert.equal(find(body,e=>e.className==='ai-chat-live').textContent,'Daily AI request limit reached');
 const count=f.requests.length;await info.onclick();assert.equal(notice.hidden,false);assert.equal(info.attrs['aria-expanded'],'true');assert.match(find(notice,e=>e.className==='ai-chat-quota').textContent,/10 \/ 10/);
 assert.equal(f.requests.length,count);await info.onclick();assert.equal(notice.hidden,true);assert.equal(find(body,e=>e.className==='ai-chat-live').textContent,'Daily AI request limit reached');
 assert.equal(f.requests.filter(x=>x.body).length,0);f.ui.reset();await info.onclick();assert.equal(notice.hidden,true);
});

test('single attachment plus opens the native picker, rejects video locally without reading or sending across AI providers',async()=>{
 for(const provider of ['gpt','grok'])for(const language of ['ru','en']){
  const f=fixture(true,language,true,true,{attachmentAnalysis:true});await f.ui.refresh();await f.ui.select(provider);const body=f.es['modal-body'],plus=find(body,e=>e.className==='ai-chat-icon ai-chat-plus'),picker=find(body,e=>e.type==='file'),field=find(body,e=>e.className==='ai-chat-field');let clicks=0,reads=0;picker.click=()=>clicks++;assert.equal(plus.hidden,false);await plus.onclick();assert.equal(clicks,0);const menu=find(body,e=>e.className==='composer-attachment-menu');assert.ok(menu);await find(menu,e=>e.tag==='button'&&e.children.some(x=>x.textContent===translateUi(language,'Фото'))).onclick();assert.equal(clicks,1);assert.match(picker.accept,/image\/png/);assert.doesNotMatch(picker.accept,/video/);
  assert.equal(find(body,e=>e.className==='ai-chat-format-menu'||e.className==='ai-chat-icon ai-chat-attach'),undefined);field.value='video';field.oninput();picker.files=[{name:'example.mp4',type:'video/mp4',size:12,arrayBuffer:async()=>{reads++;return new ArrayBuffer(12);}}];await picker.onchange();
  assert.equal(reads,0);assert.ok(find(body,e=>e.textContent.includes(language==='ru'?'Видео пока не поддерживается':'This AI does not support video')));const send=find(body,e=>e.className==='ai-chat-send');assert.equal(send.disabled,true);await send.onclick();assert.equal(f.requests.filter(x=>x.body).length,0);
 }
});

test('private quota 429 refreshes authoritative history, keeps exact draft; updated owner limit allows only explicit new Send',async()=>{
 const f=fixture(true,'en',false,{rateOnce:true});await f.ui.refresh();await f.ui.select('gpt');
 const body=f.es['modal-body'],field=find(body,e=>e.tag==='textarea'),gets=()=>f.requests.filter(x=>x.path.startsWith('ai-dialogs/history')).length,writes=()=>f.requests.filter(x=>x.path==='ai-dialogs/send');
 const initial=gets();field.value='hello';field.oninput();await f.click(body,'Send');
 assert.equal(writes().length,1);assert.equal(writes()[0].timeoutMs,65000);
 assert.equal(gets(),initial+1);assert.equal(field.value,'hello');assert.equal(find(body,e=>e.className==='ai-chat-live').textContent,'Daily AI request limit reached');assert.equal(find(body,e=>e.textContent==='AI is replying…'),undefined);
 const confirmed=writes()[0].body.id;await f.click(body,'Send');assert.equal(writes().length,1,'known exhausted quota preflights by GET only');
 f.setLimit(100);await f.click(body,'Send');assert.equal(writes().length,2);assert.equal(writes()[1].body.id,confirmed);assert.equal(field.value,'');assert.ok(find(body,e=>e.textContent==='тест-ответ'));
});

test('private lost response after commit reconciles matching turn by GET, no duplicate provider request',async()=>{
 for(const provider of ['gpt','grok']){
  const f=fixture(true,'en',false,{lostAckOnce:true});await f.ui.refresh();await f.ui.select(provider);const body=f.es['modal-body'],field=find(body,e=>e.tag==='textarea');
  field.value='hello';field.oninput();await f.click(body,'Send');
  const writes=f.requests.filter(x=>x.path==='ai-dialogs/send');assert.equal(writes.length,1);assert.equal(writes[0].timeoutMs,65000);assert.equal(writes[0].body.provider,provider);
  assert.equal(field.value,'');assert.ok(find(body,e=>e.textContent==='тест-ответ'));assert.equal(find(body,e=>e.className==='ai-chat-live').textContent,'');assert.equal(find(body,e=>e.className.includes('ai-chat-recovery')).hidden,true);
 }
});

test('private malformed successful ACK cannot discard a draft or leave a fake pending bubble',async()=>{
 const f=fixture(true,'en',false,{badAckOnce:true});await f.ui.refresh();await f.ui.select('gpt');const body=f.es['modal-body'],field=find(body,e=>e.tag==='textarea');
 field.value='keep me';field.oninput();await f.click(body,'Send');
 const writes=()=>f.requests.filter(x=>x.path==='ai-dialogs/send');assert.equal(writes().length,1);assert.equal(field.value,'keep me');assert.match(find(body,e=>e.className==='ai-chat-live').textContent,/No automatic retry/);assert.equal(find(body,e=>e.className.includes('ai-chat-recovery')).hidden,false);assert.equal(find(body,e=>e.className.includes('ai-dialog-out')),undefined);
 await f.click(body,'Send');assert.equal(writes().length,2);assert.equal(writes()[0].body.id,writes()[1].body.id);assert.ok(find(body,e=>e.textContent==='тест-ответ'));
});

test('private refresh and pagination cannot race the active send; pending response does not overwrite a newer answer',async()=>{
 const f=fixture(true,'en',false,{holdSend:true});await f.ui.refresh();await f.ui.select('gpt');const body=f.es['modal-body'],field=find(body,e=>e.tag==='textarea');
 field.value='question';field.oninput();const pending=f.click(body,'Send');await f.startedSend;
 const initial=f.requests.filter(x=>x.path.startsWith('ai-dialogs/history')).length;
 const refresh=find(body,e=>e.className==='ai-chat-refresh');assert.equal(refresh.disabled,true);await refresh.onclick();assert.equal(f.requests.filter(x=>x.path.startsWith('ai-dialogs/history')).length,initial);
 f.releaseSend();await pending;assert.ok(find(body,e=>e.textContent==='тест-ответ'));assert.equal(f.requests.filter(x=>x.path==='ai-dialogs/send').length,1);
});

test('private read-only recovery does not erase a new draft typed while lost-ACK history is loading',async()=>{
 const f=fixture(true,'en',false,{lostAckOnce:true,holdRecoveryHistory:true});await f.ui.refresh();await f.ui.select('gpt');const body=f.es['modal-body'],field=find(body,e=>e.tag==='textarea');
 field.value='first';field.oninput();const pending=f.click(body,'Send');await f.startedRecovery;field.value='second independent draft';field.oninput();f.releaseRecovery();await pending;
 assert.equal(field.value,'second independent draft');assert.ok(find(body,e=>e.textContent==='тест-ответ'));assert.equal(f.requests.filter(x=>x.path==='ai-dialogs/send').length,1);
});

test('private attachment lost ACK reconciles its original operation despite restored attachment draft id',async()=>{
 const f=fixture(true,'en',false,{attachmentAnalysis:true,lostAckOnce:true});await f.ui.refresh();await f.ui.select('gpt');const body=f.es['modal-body'],field=find(body,e=>e.tag==='textarea'),picker=find(body,e=>e.type==='file');
 const raw=new TextEncoder().encode('synthetic attachment');picker.files=[{name:'fixture.txt',type:'text/plain',size:raw.length,arrayBuffer:async()=>raw.buffer}];await picker.onchange();
 field.value='question';field.oninput();await f.click(body,'Send file to selected AI');
 assert.equal(field.value,'');assert.ok(find(body,e=>e.textContent==='тест-ответ'));assert.equal(f.requests.filter(x=>x.path==='ai-dialogs/analyze').length,1);assert.equal(f.requests.filter(x=>x.path==='ai-dialogs/send').length,0);assert.equal(find(body,e=>e.className==='ai-chat-attachment-preview').hidden,true);
});

test('OFF image route stays local, and ON private image confirmation is independent from exhausted text quota and recovery',async()=>{
 const off=fixture(true,'en',false,{exhausted:true});await off.ui.refresh();await off.ui.select('gpt');
 let body=off.es['modal-body'],field=find(body,e=>e.tag==='textarea');field.value='Create image of shapes';field.oninput();
 const before=off.requests.length;await off.click(body,'Send');assert.equal(off.requests.length,before);assert.equal(field.value,'Create image of shapes');assert.equal(find(body,e=>e.className==='ai-chat-live').textContent,'Image generation is not available yet');
 const calls=[],raster=new Blob(['fixture'],{type:'image/webp'}),canvas=element('canvas');
 const on=fixture(true,'en',false,{exhausted:true,imageGeneration:true,imageFetch:async(url,init)=>{calls.push({url,body:JSON.parse(init.body)});return {ok:true};},imageModule:{readImageEnvelope:async()=>new Uint8Array([1]),prepareImagePreview:async()=>({canvas,blob:raster})}});
 await on.ui.refresh();await on.ui.select('gpt');body=on.es['modal-body'];field=find(body,e=>e.tag==='textarea');field.value='Create image of shapes';field.oninput();
 const reads=on.requests.filter(x=>x.path.startsWith('ai-dialogs/history')).length;await on.click(body,'Send');assert.equal(on.requests.filter(x=>x.path.startsWith('ai-dialogs/history')).length,reads);assert.equal(on.requests.filter(x=>x.path==='ai-image/quote').length,1);assert.equal(on.requests.find(x=>x.path==='ai-image/quote').timeoutMs,15000);assert.equal(calls.length,0);
 await on.click(body,'Confirm paid generation');assert.equal(calls.length,1);assert.equal(on.requests.filter(x=>x.path==='ai-dialogs/send').length,0);assert.ok(find(body,e=>e.tag==='canvas'));assert.equal(field.value,'');
});

test('explicit image cancellation keeps original prompt and unknown-charge status; never falls back into text recovery or retries',async()=>{
 let ready;const started=new Promise(r=>ready=r),calls=[];
 const f=fixture(true,'en',false,{imageGeneration:true,imageFetch:async(url,init)=>{calls.push({url,body:JSON.parse(init.body)});ready();return new Promise((_,reject)=>init.signal.addEventListener('abort',()=>reject(Error('aborted')),{once:true}));}});
 await f.ui.refresh();await f.ui.select('gpt');const body=f.es['modal-body'],field=find(body,e=>e.tag==='textarea');field.value='Create image of shapes';field.oninput();await f.click(body,'Send');
 const pending=f.click(body,'Confirm paid generation');await started;await f.click(body,'Stop waiting');await pending;
 assert.equal(calls.length,1);assert.equal(field.value,'Create image of shapes');assert.match(find(body,e=>e.className==='ai-chat-live').textContent,/may have been charged.*No automatic retry/);assert.equal(f.requests.filter(x=>x.path==='ai-dialogs/send').length,0);assert.equal(find(body,e=>e.tag==='canvas'),undefined);
});

test('private image request explicit anchored prompt and local quote and separate paid confirmation; inline raster/download; no text fallback',async()=>{
 const calls=[],raster=new Blob(['fixture'],{type:'image/webp'}),canvas=element('canvas');
 const f=fixture(true,'en',false,{imageGeneration:true,imageFetch:async(url,init)=>{calls.push({url,body:JSON.parse(init.body)});return {ok:true};},imageModule:{readImageEnvelope:async()=>new Uint8Array([1]),prepareImagePreview:async()=>({canvas,blob:raster})}});
 await f.ui.refresh();await f.ui.select('gpt');const body=f.es['modal-body'],field=find(body,e=>e.tag==='textarea');
 field.value='нарисуй картинку зайца тут';field.oninput();assert.equal(f.requests.filter(x=>x.path==='ai-image/quote').length,0);await f.click(body,'Send');assert.equal(calls.length,0);assert.equal(f.requests.filter(x=>x.path==='ai-image/quote').length,1);assert.equal(f.requests.find(x=>x.path==='ai-image/quote').body.prompt,'нарисуй картинку зайца тут');assert.ok(find(body,e=>e.tag==='small'&&e.textContent.includes('$0.022')&&e.textContent.includes('not a cap')&&e.textContent.includes('No automatic retry')));
 field.value='Create image of changed';field.oninput();assert.equal(find(body,e=>e.textContent==='Confirm paid generation'),undefined);
 await f.click(body,'Send');assert.equal(calls.length,0);await f.click(body,'Confirm paid generation');assert.equal(calls.length,1);assert.equal(calls[0].url,'/api/ai-image/generate');assert.equal(calls[0].body.prompt,'Create image of changed');assert.equal(calls[0].body.consent,true);
 assert.ok(find(body,e=>e.tag==='canvas'));assert.ok(!f.requests.some(x=>x.path==='ai-dialogs/send'));await f.click(body,'Download image');assert.equal(f.downloads.length,1);assert.equal(f.downloads[0].name,'svyaz-image.webp');
 await f.ui.select('grok');assert.equal(find(f.es['modal-body'],e=>e.textContent==='Image'),undefined);assert.equal(calls.length,1);const grokField=find(f.es['modal-body'],e=>e.tag==='textarea');grokField.value='Draw a picture of a cat';grokField.oninput();await f.click(f.es['modal-body'],'Send');assert.equal(calls.length,1);assert.equal(f.requests.filter(x=>x.path==='ai-image/quote').length,2);assert.equal(f.requests.filter(x=>x.path==='ai-dialogs/send').length,0);
});
test('natural Office follow-up opens explicit visible bounded same-GPT context; one consented native file download',async()=>{
 const prev={id:'latest',provider:'gpt',prompt:'Составь таблицу',answer:'Яблоки — 3, груши — 5',status:'answered',created:2};
 const earlier={id:'earlier',provider:'gpt',prompt:'private old history',answer:'never send this',status:'answered',created:1};
 const other={id:'grok',provider:'grok',prompt:'other provider',answer:'never send Grok data',status:'answered',created:3};
 for(const [command,type,save] of [['в эксель плиз','xlsx','Сохранить Excel'],['формат эксель','xlsx','Сохранить Excel'],['а файл ворд','docx','Сохранить Word']]){
  const f=fixture(true,'ru',true,true,{initialTurns:[earlier,prev,other]});await f.ui.refresh();await f.ui.select('gpt');const body=f.es['modal-body'],field=find(body,e=>e.tag==='textarea');
  assert.equal(find(body,e=>e.className==='ai-chat-office-consent').hidden,true);
  field.value=command;field.oninput();await f.click(body,'Отправить');
  const context=find(body,e=>e.className==='ai-chat-office-context').textContent;
  assert.ok(context.includes(command)&&context.includes(prev.prompt)&&context.includes(prev.answer));
  assert.doesNotMatch(context,/private old|never send|other provider/);
  assert.equal(f.requests.filter(x=>x.path==='ai-dialogs/send').length,0);
  const confirm=find(body,e=>e.textContent==='Подтвердить создание файла');await confirm.onclick();
  const writes=f.requests.filter(x=>x.path==='ai-dialogs/send');assert.equal(writes.length,1);assert.equal(writes[0].body.artifactType,type);assert.equal(writes[0].body.prompt,context);assert.equal(writes[0].body.model,'gpt-6-luna');assert.equal(writes[0].body.provider,'gpt');assert.equal(writes[0].body.consent,true);
  assert.ok(find(body,e=>e.textContent===save));await f.click(body,save);
  const downloaded=f.downloads.at(-1);assert.ok(downloaded.name.endsWith('.'+type));assert.deepEqual([...new Uint8Array(await downloaded.file.arrayBuffer()).slice(0,4)],[80,75,3,4]);
  await confirm.onclick();assert.equal(f.requests.filter(x=>x.path==='ai-dialogs/send').length,1);
 }
});
test('explicit full Office request uses only exact typed question; edit, cancel, provider switch and disabled route never send',async()=>{
 const prev={id:'old',provider:'gpt',prompt:'secret previous',answer:'do not use',status:'answered',created:1};
 const f=fixture(true,'en',true,true,{initialTurns:[prev]});await f.ui.refresh();await f.ui.select('gpt');let body=f.es['modal-body'],field=find(body,e=>e.tag==='textarea');
 field.value='Create Word: apples\n and pears';field.oninput();await f.click(body,'Send');
 assert.equal(find(body,e=>e.className==='ai-chat-office-context').textContent,field.value);
 let confirm=find(body,e=>e.textContent==='Confirm file creation');field.value='Create Excel: changed data';field.oninput();await confirm.onclick();assert.equal(f.requests.filter(x=>x.path==='ai-dialogs/send').length,0);
 await f.click(body,'Send');confirm=find(body,e=>e.textContent==='Confirm file creation');await f.click(body,'Cancel');await confirm.onclick();assert.equal(f.requests.filter(x=>x.path==='ai-dialogs/send').length,0);
 await f.click(body,'Send');confirm=find(body,e=>e.textContent==='Confirm file creation');await f.ui.select('grok');await confirm.onclick();assert.equal(f.requests.filter(x=>x.path==='ai-dialogs/send').length,0);
 field=find(body,e=>e.tag==='textarea');field.value='Create Excel: changed data';field.oninput();await f.click(body,'Send');assert.equal(f.requests.filter(x=>x.path==='ai-dialogs/send').length,0);
 const off=fixture(true,'ru',false);await off.ui.refresh();await off.ui.select('gpt');body=off.es['modal-body'];field=find(body,e=>e.tag==='textarea');field.value='а файл ворд';field.oninput();await off.click(body,'Отправить');assert.equal(off.requests.filter(x=>x.path==='ai-dialogs/send').length,0);assert.equal(find(body,e=>e.className==='ai-chat-office-consent').hidden,true);
});
test('Office follow-up missing, oversized, failed, prior artifact or encrypted context is rejected locally with editable draft',async()=>{
 for(const previous of [null,{id:'x',prompt:'question',answer:'x'.repeat(3000),status:'answered',created:1},{id:'x',prompt:'question',status:'error',created:1},{id:'x',prompt:'question',answer:'Word prepared',artifact_type:'docx',status:'answered',created:1},{id:'x',prompt:'question',answer:'SVYAZ_E2EE1:fixture',status:'answered',created:1}]){
  const f=fixture(true,'ru',true,true,{initialTurns:previous?[previous]:[]});await f.ui.refresh();await f.ui.select('gpt');const body=f.es['modal-body'],field=find(body,e=>e.tag==='textarea');
  field.value='в эксель плиз';field.oninput();await f.click(body,'Отправить');
  assert.equal(find(body,e=>e.className==='ai-chat-office-consent').hidden,true);
  assert.match(find(body,e=>e.className==='ai-chat-live').textContent,/Напиши, какие данные/);assert.equal(field.value,'в эксель плиз');assert.equal(f.requests.filter(x=>x.path==='ai-dialogs/send').length,0);
 }
});
test('Office lost ACK reconciles read-only without another paid request and never fabricates file download',async()=>{
 const f=fixture(true,'en',true,true,{lostAckOnce:true});await f.ui.refresh();await f.ui.select('gpt');const body=f.es['modal-body'],field=find(body,e=>e.tag==='textarea');
 field.value='Create Word: synthetic contents';field.oninput();await f.click(body,'Send');await f.click(body,'Confirm file creation');
 assert.equal(f.requests.filter(x=>x.path==='ai-dialogs/send').length,1);assert.ok(f.requests.some(x=>x.path.startsWith('ai-dialogs/history')));assert.equal(f.downloads.length,0);
 assert.ok(find(body,e=>e.textContent==='Word file prepared. The file is only available in the open preview; history keeps only this status.'));
 assert.equal(find(body,e=>e.textContent==='Save Word'),undefined);
});
test('new persisted Excel card is reopenable after preview closes and dialog reload, download is local GET only',async()=>{
 const shareCalls=[];const f=fixture(true,'ru',true,true,{persistOffice:true,share:async data=>shareCalls.push(data),initialTurns:[{id:'previous',provider:'gpt',prompt:'таблица',answer:'фрукты 3',status:'answered',created:1}]});await f.ui.refresh();await f.ui.select('gpt');const body=f.es['modal-body'];const field=find(body,e=>e.tag==='textarea');
 field.value='в эксель плиз';field.oninput();await f.click(body,'Отправить');assert.equal(f.requests.filter(x=>x.path==='ai-dialogs/send').length,0);await f.click(body,'Подтвердить создание файла');assert.equal(f.requests.find(x=>x.path==='ai-dialogs/send').body.persistOffice,true);
 assert.ok(find(body,e=>e.textContent==='Сохранить Excel'));await f.click(body,'Закрыть предпросмотр');
 assert.ok(find(body,e=>e.className==='ai-office-file-card'));await f.ui.select('gpt');assert.ok(find(body,e=>e.className==='ai-office-file-card'));
 await f.click(body,'Скачать файл');assert.ok(f.downloads.at(-1).name.endsWith('.xlsx'));assert.deepEqual([...new Uint8Array(await f.downloads.at(-1).file.arrayBuffer()).slice(0,4)],[80,75,3,4]);
 await f.click(body,'Открыть файл');assert.ok(find(body,e=>e.textContent==='Сохранить Excel'));assert.equal(shareCalls.length,0);await f.click(body,'Сохранить через «Поделиться»');assert.equal(shareCalls.length,1);assert.ok(shareCalls[0].files[0].name.endsWith('.xlsx'));assert.equal(shareCalls[0].files[0].type,'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
 assert.equal(f.requests.filter(x=>x.path==='ai-dialogs/send').length,1);assert.equal(f.requests.filter(x=>x.path.startsWith('ai-dialogs/artifact?')).length,2);assert.equal(f.requests.filter(x=>x.path.startsWith('ai-dialogs/artifact?')).every(x=>x.body===undefined),true);
});
test('lost Office ACK history reveals saved Word download without retry; old marker and missing migration have no paid fallback',async()=>{
 const f=fixture(true,'ru',true,true,{persistOffice:true,lostAckOnce:true,initialTurns:[{id:'old',prompt:'old',answer:'legacy marker',artifact_type:'docx',status:'answered',created:1}]});await f.ui.refresh();await f.ui.select('gpt');const body=f.es['modal-body'],field=find(body,e=>e.tag==='textarea');
 assert.ok(find(body,e=>e.textContent==='Файл не был сохранён. Из этой отметки восстановить его нельзя.'));assert.equal(find(body,e=>e.className==='ai-office-file-card'),undefined);
 field.value='Создай Word: тест';field.oninput();await f.click(body,'Отправить');await f.click(body,'Подтвердить создание файла');
 assert.ok(find(body,e=>e.className==='ai-office-file-card'));await f.click(body,'Скачать файл');assert.ok(f.downloads.at(-1).name.endsWith('.docx'));assert.equal(f.requests.filter(x=>x.path==='ai-dialogs/send').length,1);
 const off=fixture(true,'ru',true,true,{noOfficeStorage:true});await off.ui.refresh();await off.ui.select('gpt');const b=off.es['modal-body'],draft=find(b,e=>e.tag==='textarea');draft.value='Создай Word: тест';draft.oninput();await off.click(b,'Отправить');assert.equal(off.requests.filter(x=>x.path==='ai-dialogs/send').length,0);assert.equal(find(b,e=>e.className==='ai-chat-office-consent').hidden,true);
});
test('private Grok photo entry: no attachment means no paid text fallback, valid selected PNG preview sends once using Grok model',async()=>{
 class FakeImage{constructor(){this.naturalWidth=32;this.naturalHeight=16;}decode(){return Promise.resolve();}removeAttribute(){}}
 const f=fixture(true,'ru',false,true,{attachmentAnalysis:true,grokModel:'grok-4.7',Image:FakeImage});await f.ui.refresh();await f.ui.select('grok');
 const screen=f.es['modal-body'],field=find(screen,e=>e.className==='ai-chat-field'),fileInput=find(screen,e=>e.type==='file');
 assert.equal(find(screen,e=>e.attrs['aria-label']==='Выбрать файл для анализа').hidden,false);
 field.value='Что на последнем фото?';field.oninput();await f.click(screen,'Отправить');
 assert.equal(f.requests.filter(x=>x.body).length,0);assert.match(find(screen,e=>e.className==='ai-chat-live').textContent,/Прикрепи фото через плюс/);
 const bytes=Uint8Array.from(Buffer.from('iVBORw0KGgoAAAANSUhEUgAAACAAAAAQCAIAAAD4YuoOAAAAIElEQVR4nGNsaGhgoCVgoqnpoxaMWjBqwagFoxZQCQAAfJcBoOX3c/8AAAAASUVORK5CYII=','base64'));
 fileInput.files=[{name:'fixture.png',type:'image/png',size:bytes.length,arrayBuffer:async()=>bytes.buffer}];await fileInput.onchange();
 assert.ok(find(screen,e=>e.className==='ai-chat-attachment-preview'&&!e.hidden));assert.equal(f.requests.filter(x=>x.body).length,0);
 await f.click(screen,'Отправить файл выбранному ИИ');
 const req=f.requests.filter(x=>x.path==='ai-dialogs/analyze');assert.equal(req.length,1);assert.equal(req[0].body.provider,'grok');assert.equal(req[0].body.model,'grok-4.7');assert.equal(req[0].body.analysisConsent,true);assert.deepEqual(Object.keys(req[0].body).sort(),['analysisConsent','attachment','consent','id','model','prompt','provider']);
 assert.equal(req[0].body.attachment.base64,Buffer.from(bytes).toString('base64'));assert.equal(f.requests.filter(x=>x.path==='ai-dialogs/send').length,0);
});
test('Grok local tiny-image rejection and disabled/unsupported image capability preserve the draft, no text fallback or model switch',async()=>{
 class FakeImage{constructor(){this.naturalWidth=1;this.naturalHeight=1;}decode(){return Promise.resolve();}removeAttribute(){}}
 const f=fixture(true,'ru',false,true,{attachmentAnalysis:true,grokModel:'grok-4.7',Image:FakeImage});await f.ui.refresh();await f.ui.select('grok');
 const screen=f.es['modal-body'],field=find(screen,e=>e.className==='ai-chat-field'),fileInput=find(screen,e=>e.type==='file');
 field.value='Опиши фото';field.oninput();const bytes=Uint8Array.from(Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGP4z8AAAAMBAQDJ/pLvAAAAAElFTkSuQmCC','base64'));
 fileInput.files=[{name:'tiny.png',type:'image/png',size:bytes.length,arrayBuffer:async()=>bytes.buffer}];await fileInput.onchange();assert.ok(find(screen,e=>e.textContent.includes('Фото слишком маленькое для Grok')));
 assert.equal(find(screen,e=>e.className==='ai-chat-send').disabled,true);await find(screen,e=>e.className==='ai-chat-send').onclick();assert.equal(f.requests.filter(x=>x.body).length,0);assert.equal(field.value,'Опиши фото');
 for(const opts of [{grokModel:'grok-4.7'},{attachmentAnalysis:true,grokTextOnly:true,grokModel:'text-only-fixture'}]){
  const off=fixture(true,'ru',false,true,opts);await off.ui.refresh();await off.ui.select('grok');const body=off.es['modal-body'],draft=find(body,e=>e.className==='ai-chat-field');draft.value='Что на фото?';draft.oninput();await off.click(body,'Отправить');
  assert.equal(off.requests.filter(x=>x.body).length,0);assert.match(find(body,e=>e.className==='ai-chat-live').textContent,/Анализ фото Grok недоступен/);assert.equal(draft.value,'Что на фото?');
  draft.value='Привет';draft.oninput();await off.click(body,'Отправить');assert.equal(off.requests.filter(x=>x.path==='ai-dialogs/send').length,1);
 }
});

test('first touch on focused private AI composer preserves focus and uses one normal click; pointerdown alone spends nothing',async()=>{
 const f=fixture();await f.ui.refresh();await f.ui.select('gpt');const body=f.es['modal-body'],field=find(body,e=>e.className==='ai-chat-field'),send=find(body,e=>e.className==='ai-chat-send');
 field.value='first touch';field.oninput();f.ctx.document.activeElement=field;
 const ev={pointerType:'touch',button:0,isPrimary:true,cancelable:true,preventDefault(){this.defaultPrevented=true;}};
 send.events.pointerdown(ev);assert.equal(ev.defaultPrevented,true);assert.equal(f.requests.filter(r=>r.path==='ai-dialogs/send').length,0);
 await send.onclick();assert.equal(f.requests.filter(r=>r.path==='ai-dialogs/send').length,1);
});

test('manual channel sources open only on explicit click and avatar uses a local preview before save',async()=>{
 const png='data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+Xo+QAAAAASUVORK5CYII=',f=fixture(true,'ru',false,true,{channels:true,channelAvatars:true,avatarUpload:png,modalHistory:true});
 await f.ui.refresh();await f.ui.select('gpt');const body=f.es['modal-body'],field=find(body,e=>e.tag==='textarea');field.value='Создай канал про космос';field.oninput();await f.click(body,'Отправить');await new Promise(r=>setImmediate(r));await f.click(body,'Создать канал');await new Promise(r=>setImmediate(r));
 assert.equal(f.es['modal-title'].textContent,'Канал');
 const feed=body.children[0],form=find(feed,e=>e.className==='channel-feed-compose'),actions=find(feed,e=>e.className==='channel-feed-actions');await find(feed.channelHeader,e=>e.className==='channel-feed-menu').onclick();await f.click(actions,'Добавить запись');const note=find(form,e=>e.attrs['aria-label']==='Добавить заметку…');note.value='Источник (https://example.org/report). javascript:alert(1) https://user:pass@example.org/ https://127.0.0.1/ https://host.local./ https://example.org/photo.jpg';note.oninput();await f.click(form,'Добавить запись');
 const controls=[];(function walk(e){if(e.className==='channel-source-link')controls.push(e);for(const c of e.children)walk(c);})(body);
 assert.deepEqual(controls.map(e=>e.textContent),['Источник · example.org','Источник · example.org']);assert.deepEqual(controls.map(e=>e.title),['https://example.org/report','https://example.org/photo.jpg']);assert.equal(f.opened.length,0);assert.equal(find(body,e=>e.tag==='img'),undefined);
 assert.equal(controls[0].href,undefined);await controls[0].onclick();assert.deepEqual(f.opened,[['https://example.org/report','_blank','noopener,noreferrer']]);
 await find(body.children[0].channelHeader,e=>e.className==='channel-feed-menu').onclick();await f.click(find(body,e=>e.className==='channel-feed-actions'),'Фото канала');assert.equal(f.es['modal-title'].textContent,'Фото канала');
 const picker=find(body,e=>e.type==='file');assert.equal(picker.accept,'image/jpeg,image/png');
 picker.files=[{type:'image/png'}];await picker.onchange();
 assert.equal(find(body,e=>e.tag==='img').src,png);assert.equal(f.requests.filter(r=>r.path==='channels/avatar').length,0);
 await f.click(body,'Сохранить фото');assert.equal(f.es['modal-title'].textContent,'Канал');const writes=f.requests.filter(r=>r.path==='channels/avatar');assert.equal(writes.length,1);assert.equal(writes[0].body.avatar,png);assert.equal(writes[0].body.consent,true);assert.equal(find(body.children[0].channelHeader,e=>e.tag==='img').src,png);
 await find(body.children[0].channelHeader,e=>e.className==='channel-feed-menu').onclick();await f.click(find(body,e=>e.className==='channel-feed-actions'),'Фото канала');await f.click(body,'Убрать фото');assert.equal(f.requests.filter(r=>r.path==='channels/avatar').length,1);await f.click(body,'Сохранить фото');assert.equal(f.requests.filter(r=>r.path==='channels/avatar').at(-1).body.avatar,null);
 assert.equal(f.requests.filter(r=>r.path==='ai-dialogs/send'||r.path.startsWith('channels/news')).length,0);
});


test('channel photo preview is local until explicit publishing, exact lost ACK retry; explicit photo fallback without observer',async()=>{
 const f=fixture(true,'ru',false,true,{channels:true,channelPhotos:true,failPhotoOnce:true,modalHistory:true});
 const jpeg='test-local-jpeg';f.ctx.channelPhotoPrepare=async file=>{assert.equal(file.type,'image/jpeg');return jpeg;};await f.ui.refresh();await f.ui.select('gpt');
 const question=find(f.es['modal-body'],e=>e.tag==='textarea');question.value='Создай канал про Роботов';question.oninput();await f.click(f.es['modal-body'],'Отправить');await new Promise(r=>setImmediate(r));await f.click(f.es['modal-body'],'Создать канал');
 const body=f.es['modal-body'],feed=body.children[0],form=find(feed,e=>e.className==='channel-feed-compose'),actions=find(feed,e=>e.className==='channel-feed-actions');await find(feed.channelHeader,e=>e.className==='channel-feed-menu').onclick();await f.click(actions,'Добавить запись');const field=find(form,e=>e.tag==='textarea'),picker=find(form,e=>e.tag==='input'&&e.type==='file');assert.ok(picker);assert.equal(find(body,e=>e.textContent==='Фото записи').hidden,false);
 field.value='Новость с фото';field.oninput();picker.files=[{type:'image/jpeg'}];await picker.onchange();
 assert.equal(find(body,e=>e.tag==='img').src,'data:image/jpeg;base64,'+jpeg);assert.equal(f.requests.filter(r=>r.path==='channels/photo-post').length,0);
 await f.click(form,'Добавить запись');assert.equal(field.value,'Новость с фото');assert.ok(find(body,e=>e.tag==='img'));
 await f.click(form,'Добавить запись');const writes=f.requests.filter(r=>r.path==='channels/photo-post');assert.equal(writes.length,2);assert.deepEqual(writes[0].body,writes[1].body);assert.equal(writes[0].body.jpeg,jpeg);assert.equal(writes[0].body.consent,true);
 assert.ok(find(body,e=>e.textContent==='Показать фото'));assert.equal(find(body,e=>e.tag==='img'),undefined);assert.equal(f.requests.filter(r=>r.path==='ai-dialogs/send').length,0);assert.equal(f.requests.filter(r=>r.path.startsWith('channels/photo?')).length,0);
});
