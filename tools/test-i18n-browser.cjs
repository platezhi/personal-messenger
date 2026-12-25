// Optional browser smoke test: npm install playwright in your own test environment,
// install Chromium, or set SVYAZ_CHROMIUM to an existing Chromium executable.
// No remote APIs or private data: loopback-only HTTP, synthetic state and messages.
const {chromium}=require('playwright');
const {createServer}=require('node:http');
const {readFileSync}=require('node:fs');
const {join}=require('node:path');
const assert=require('node:assert/strict');
const root=join(__dirname,'../public');
const types={'.html':'text/html; charset=utf-8','.js':'application/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.json':'application/json','.webmanifest':'application/manifest+json','.png':'image/png'};
const headers={'Cache-Control':'no-store','Content-Security-Policy':"default-src 'self'; script-src 'self'; style-src 'self'; font-src 'self' data:; img-src 'self' data: blob:; media-src 'self' blob:; connect-src 'self'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'"};
const owner='synthetic-owner-only',created=Date.UTC(2026,11,24,12),contact={id:'a'.repeat(32),peer:'https://peer.fixture.workers.dev',name:'Настройки',created,last_message_at:created,unread:0,profile_version:0};
const messages=[{id:'f'.repeat(32),direction:'in',body:'Чаты',created,contact:contact.id,delivered:1}];
let existing=true,profileName='Владелец',requests=[],groupsEnabled=false;
const groupId='b'.repeat(32),memberId='c'.repeat(32),group={id:groupId,title:'Группы',archived:false},groupMember={id:memberId,name:'Чаты',role:'admin'};
const calls=[{contact:contact.id,callId:'1'.repeat(32),created,direction:'in',mode:'audio',outcome:'missed',signaled_at:created,ended_at:created+1000,answered_at:null,connected_at:null,connected_ms:null},{contact:contact.id,callId:'2'.repeat(32),created:created+1000,direction:'out',mode:'video',outcome:'ended',signaled_at:created,answered_at:created,connected_at:created+1000,connected_ms:65000,ended_at:created+66000}];
const server=createServer(async(req,res)=>{
 const url=new URL(req.url,'http://local'),path=url.pathname;
 const send=(status,value)=>{res.writeHead(status,{...headers,'Content-Type':'application/json'});res.end(JSON.stringify(value));};
 if(path.startsWith('/api/')){
  requests.push({path,method:req.method});
  if(req.headers.authorization!=='Bearer '+owner)return send(401,{error:'Неверный личный ключ'});
  if(path==='/api/state')return send(200,{name:existing?profileName:'',contacts:existing?[contact]:[],avatar_present:false,profile_version:0,details:{phone:'',email:'',links:[]}});
  if(path==='/api/profile'&&req.method==='POST'){let body='';for await(const chunk of req)body+=chunk;profileName=JSON.parse(body).name;existing=true;return send(200,{name:profileName,version:0,avatar_present:false,details:{phone:'',email:'',links:[]}});}
  if(path==='/api/messages')return send(200,{messages,more:false});
  if(path.startsWith('/api/ai-dialogs/')||path.startsWith('/api/receiver/'))return send(404,{error:'Не найдено'});
  if(path==='/api/call-history')return send(200,{calls});
  if(path.startsWith('/api/groups/')){
   if(!groupsEnabled)return send(404,{error:'Не найдено'});
   if(path==='/api/groups/list')return send(200,{hosted:[group],memberships:[{id:'e'.repeat(32),title:'Подключение',status:'joining'}]});
   if(path==='/api/groups/state')return send(200,{group,hosted:true,member:memberId,members:[groupMember],status:'active',events:[{seq:1,actor:memberId,kind:'message',body:{text:'Настройки'}}],cursor:1,clearSeq:0,more:false,pending:[{kind:'message',status:'queued'}]});
   return send(403,{error:'Нет доступа к группе'});
  }
  if(path==='/api/chat-storage')return send(200,{});
  if(path==='/api/call-usage')return send(200,{month:'2026-12',contacts:[]});
  if(path==='/api/calls'||path==='/api/call-events')return send(200,{events:[]});
  if(path==='/api/update')return send(200,{current:'1.9.19',latest:'1.9.19'});
  if(path==='/api/sync'||path==='/api/e2ee-status')return send(404,{error:'Не найдено'});
  return send(200,{ok:true});
 }
 if(path==='/sw.js'){res.writeHead(200,{...headers,'Content-Type':'application/javascript'});res.end('');return;}
 const file=path==='/'?'index.html':path.slice(1);
 if(!/^[a-zA-Z0-9_.-]+$/.test(file)){res.writeHead(404);res.end();return;}
 const ext=file.slice(file.lastIndexOf('.'));
 try{const body=readFileSync(join(root,file));res.writeHead(200,{...headers,'Content-Type':types[ext]||'application/octet-stream'});res.end(body);}
 catch{res.writeHead(404);res.end();}
});
async function run(){
 await new Promise(r=>server.listen(0,'127.0.0.1',r));
 const origin='http://127.0.0.1:'+server.address().port;
 const browser=await chromium.launch({executablePath:process.env.SVYAZ_CHROMIUM||undefined,headless:true,args:['--no-sandbox','--disable-dev-shm-usage']});
 const errors=[];
 async function makePage(width,height){const context=await browser.newContext({viewport:{width,height},serviceWorkers:'block'});await context.route('**/*',r=>r.request().url().startsWith(origin+'/')?r.continue():r.abort());const p=await context.newPage();p.setDefaultTimeout(8000);p.on('pageerror',e=>errors.push(e.message));return {context,p};}
 const waitText=async(p,selector,exact)=>{await p.waitForFunction(({selector,exact})=>document.querySelector(selector)?.textContent===exact,{selector,exact});};
 const waitLang=(p,value)=>p.waitForFunction(v=>document.documentElement.lang===v,value);
 const openLang=async(p,language)=>{await p.locator('#profile-button').click();await waitText(p,'#modal-title',language==='ru'?'Мой профиль':'My profile');await p.locator('#modal .settings-row').filter({hasText:language==='ru'?'Язык':'Language'}).click();await waitText(p,'#modal-title',language==='ru'?'Язык интерфейса':'Interface language');};
 const login=async(p,k)=>{await p.locator('#key').fill(k);await p.locator('#login-form button').click();};
 try{
  const {p,context}=await makePage(1100,780);await p.goto(origin);
  await waitLang(p,'en');assert.equal(await p.locator('#login-form label').textContent(),'Personal key');
  assert.equal(await p.getByRole('button',{name:'How it works',exact:true}).count(),1);
  await login(p,'invalid-fixture');await waitText(p,'#login-error','Invalid personal key');
  await login(p,owner);await p.locator('#app').waitFor({state:'visible'});await waitLang(p,'ru');await waitText(p,'#contacts-title','Чаты');
  assert.deepEqual(await p.locator('#home-chat-tabs button').allTextContents(),['Чаты']);assert.deepEqual(await p.locator('#home-chat-filters button').allTextContents(),['Все','Непрочитанные']);
  await p.waitForFunction(()=>document.querySelector('#messages').innerText.split('\n').includes('Чаты'));
  assert.match(await p.locator('#messages').innerText(),/декабря/);
  await p.locator('#message').fill('@GPT вопрос');
  assert.deepEqual(await p.locator('.gpt-inline-buttons button').allTextContents(),['Последнее фото PNG/JPEG','Выбрать фото','Без фото','Лично с историей']);
  await p.locator('#message').fill('');
  await openLang(p,'ru');assert.equal(await p.getByRole('button',{name:'Русский',exact:true}).getAttribute('aria-pressed'),'true');
  await p.getByRole('button',{name:'English',exact:true}).click();await waitLang(p,'en');await p.locator('#app').waitFor({state:'visible'});await waitText(p,'#contacts-title','Chats');
  await p.locator('#message').fill('@GPT question');
  assert.deepEqual(await p.locator('.gpt-inline-buttons button').allTextContents(),['Latest PNG/JPEG photo','Choose photo','No photos','Private with history']);
  await p.locator('#message').fill('');
  assert.equal(await p.locator('#message').getAttribute('placeholder'),'Message…');
  assert.equal(await p.locator('#chat-call-video').getAttribute('aria-label'),'Video call');
  assert.equal(await p.locator('#home-search-input').getAttribute('placeholder'),'Search chats');
  await p.waitForFunction(()=>document.querySelector('#messages').innerText.split('\n').includes('Чаты'));
  assert.match(await p.locator('#messages').innerText(),/December/);
  await p.waitForFunction(()=>document.querySelector('#contacts').innerText.split('\n').includes('Настройки'));
  assert.equal(await p.evaluate(()=>localStorage.getItem('svyaz-interface-language')),'en');
  assert.deepEqual(await p.locator('#home-chat-tabs button').allTextContents(),['Chats']);assert.deepEqual(await p.locator('#home-chat-filters button').allTextContents(),['All','Unread']);
  await p.locator('#nav-calls').click();await waitText(p,'#contacts-title','Calls');assert.equal(await p.locator('#home-chat-tabs').isVisible(),false);
  assert.equal(await p.locator('#home-search-input').getAttribute('placeholder'),'Search calls');
  await p.waitForFunction(()=>document.querySelector('#call-history-list').innerText.includes('Missed')&&document.querySelector('#call-history-list').innerText.includes('Outgoing (1:05)'));
  assert.equal(await p.locator('#call-history-missed').textContent(),'Missed');
  await p.locator('#call-history-missed').click();await p.waitForFunction(()=>!document.querySelector('#call-history-list').innerText.includes('Outgoing'));
  await p.locator('#call-history-all').click();
  await p.locator('#new-call').click();await waitText(p,'#modal-title','New call');await p.locator('#close').click();
  await p.locator('#nav-chats').click();
  await p.locator('#settings').click();await waitText(p,'#modal-title','Settings');
  await p.locator('#modal .settings-row').filter({hasText:'Appearance'}).click();await waitText(p,'#modal-title','Appearance');
  await p.locator('#close').click();await waitText(p,'#modal-title','Settings');await p.locator('#close').click();
  await p.locator('#nav-contacts').click();await waitText(p,'#contacts-title','Contacts');await p.locator('#invite').click();await waitText(p,'#modal-title','New invitation');await p.locator('#close').click();await p.locator('#nav-chats').click();
  await p.locator('#profile-button').click();await p.locator('#modal input[aria-label="Your name"]').fill('edited');
  await p.locator('#modal .settings-row').filter({hasText:'Language'}).click();await waitText(p,'#toast','Save profile changes first.');
  await p.locator('#close').click();
  await p.locator('#message').fill('Черновик');
  await openLang(p,'en');await p.getByRole('button',{name:'Русский',exact:true}).click();await waitText(p,'#toast','Send, save or delete drafts first.');
  assert.equal(await p.locator('#message').inputValue(),'Черновик');assert.equal(await p.evaluate(()=>localStorage.getItem('svyaz-interface-language')),'en');
  await p.locator('#close').click();await p.locator('#close').click();await p.locator('#message').fill('');
  await openLang(p,'en');await p.getByRole('button',{name:'Русский',exact:true}).click();await waitLang(p,'ru');await p.locator('#app').waitFor({state:'visible'});await waitText(p,'#contacts-title','Чаты');
  assert.equal(await p.locator('#message').getAttribute('placeholder'),'Сообщение…');
  await p.reload();await p.locator('#app').waitFor({state:'visible'});await waitLang(p,'ru');
  await context.close();
  existing=false;profileName='';
  const fresh=await makePage(390,844);await fresh.p.goto(origin);await waitLang(fresh.p,'en');await login(fresh.p,owner);
  await fresh.p.locator('#setup').waitFor({state:'visible'});await waitText(fresh.p,'#setup h1',"What's your name?");
  await fresh.p.locator('#name').fill('New Owner');await fresh.p.locator('#setup-form button').click();await fresh.p.locator('#app').waitFor({state:'visible'});await waitLang(fresh.p,'en');
  await waitText(fresh.p,'#contacts-title','Chats');await openLang(fresh.p,'en');assert.equal(await fresh.p.getByRole('button',{name:'English',exact:true}).getAttribute('aria-pressed'),'true');
  await fresh.context.close();
  // Groups are enabled ONLY in this loopback fixture. The actual Worker remains unchanged.
  existing=true;groupsEnabled=true;profileName='Владелец';
  const g=await makePage(1100,780);await g.p.goto(origin);await g.p.evaluate(()=>localStorage.setItem('svyaz-interface-language','en'));await g.p.reload();await login(g.p,owner);
  await g.p.locator('#app').waitFor({state:'visible'});await waitLang(g.p,'en');
  await g.p.locator('#home-chat-tabs [data-category=groups]').waitFor();assert.equal(await g.p.locator('#home-chat-tabs [data-category=groups]').textContent(),'Groups');
  await g.p.locator('#home-chat-tabs [data-category=groups]').click();await waitText(g.p,'#contacts-title','Groups');assert.equal(await g.p.locator('#home-chat-filters').isVisible(),false);
  assert.ok((await g.p.locator('#contacts').innerText()).includes('Подключение'));await g.p.getByRole('button',{name:'Manage groups',exact:true}).click();await waitText(g.p,'#modal-title','Groups');
  assert.ok((await g.p.locator('#modal-body').innerText()).includes('Подключение · Joining'));
  await g.p.getByRole('button',{name:'Create group',exact:true}).click();await waitText(g.p,'#modal-title','Groups · create');
  assert.equal(await g.p.locator('#modal input[aria-label="Group name"]').count(),1);
  assert.ok((await g.p.locator('#modal-body').innerText()).includes('Not end-to-end encrypted'));
  await g.p.getByRole('button',{name:'Group list',exact:true}).click();await waitText(g.p,'#modal-title','Groups');
  await g.p.getByRole('button',{name:'Join by invitation',exact:true}).click();await waitText(g.p,'#modal-title','Groups · invitation');
  assert.equal(await g.p.locator('#modal textarea').getAttribute('aria-label'),'Paste invitation link');
  await g.p.getByRole('button',{name:'Group list',exact:true}).click();await waitText(g.p,'#modal-title','Groups');
  await g.p.getByRole('button',{name:'Группы',exact:true}).click();await waitText(g.p,'#modal-title','Groups · chat');
  assert.ok((await g.p.locator('#modal-body').innerText()).includes('Настройки'));
  assert.ok((await g.p.locator('#modal-body').innerText()).includes('Pending delivery'));
  await g.p.locator('#modal textarea[aria-label="Message to group"]').fill('Черновик группы');
  await g.p.locator('#close').click();await openLang(g.p,'en');
  await g.p.getByRole('button',{name:'Русский',exact:true}).click();await waitText(g.p,'#toast','Finish the group action first.');
  await g.p.locator('#close').click();await g.p.locator('#close').click();
  await g.p.locator('#home-chat-tabs [data-category=groups]').click();await g.p.getByRole('button',{name:'Manage groups',exact:true}).click();await g.p.getByRole('button',{name:'Группы',exact:true}).click();await waitText(g.p,'#modal-title','Groups · chat');
  assert.equal(await g.p.locator('#modal textarea').inputValue(),'Черновик группы');
  await g.context.close();assert.deepEqual(errors,[]);assert.equal(requests.filter(r=>r.method==='POST'&&r.path==='/api/profile').length,1);
  assert.ok(!requests.some(r=>['/api/gpt','/api/agent','/api/invite','/api/send','/api/call-history-clear','/api/groups/create','/api/groups/event','/api/groups/accept'].includes(r.path)));
  console.log('PASS: existing RU, new EN, switch both ways + reload, locale errors/forms/labels, literal RU message/contact unchanged, unsaved profile and message drafts protected; calls history/filter, group gate off and loopback-only enabled group UI/draft, desktop and mobile viewport.');
 }finally{await browser.close();server.close();}
}
run().catch(e=>{console.error(e);server.close();process.exitCode=1;});
