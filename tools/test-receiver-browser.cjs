// Optional Chromium smoke: a loopback HTTP server forwards API calls to the actual Worker
// with an isolated SQLite D1 adapter. No real account, deployment, or outbound traffic.
const {chromium}=require('playwright'),{createServer}=require('node:http'),{DatabaseSync}=require('node:sqlite'),{createHash,createHmac}=require('node:crypto'),{readFileSync,readdirSync}=require('node:fs'),{join}=require('node:path'),assert=require('node:assert/strict');
const root=join(__dirname,'../public'),dir=join(__dirname,'../migrations'),owner='synthetic-owner-key-for-local-browser-only';
const schema=readdirSync(dir).filter(f=>f.endsWith('.sql')).sort().map(f=>readFileSync(join(dir,f),'utf8')).join('\n');
const sql=new DatabaseSync(':memory:');sql.exec(schema);sql.prepare('INSERT INTO settings(id,name,origin) VALUES(1,?,?)').run('Synthetic Owner','https://receiver.browser-fixture.workers.dev');
sql.prepare('INSERT INTO contacts(id,peer,secret,name,created) VALUES(?,?,?,?,?)').run('a'.repeat(32),'https://personal.browser-fixture.workers.dev','b'.repeat(64),'Personal fixture',Date.now());sql.prepare('INSERT INTO messages(contact,id,direction,body,created,delivered) VALUES(?,?,?,?,?,?)').run('a'.repeat(32),'c'.repeat(32),'in','Personal text',Date.now(),1);
const db={prepare(q){const s=sql.prepare(q);return {bind(...a){return {first:async()=>s.get(...a),all:async()=>({results:s.all(...a)}),run:async()=>s.run(...a)};}}}};
const env={OWNER_KEY:owner,ENABLE_API_RECEIVER:'0',DB:db,ASSETS:{fetch:async r=>{const f=new URL(r.url).pathname.slice(1);return new Response(readFileSync(join(root,f)),{headers:{'Content-Type':'application/json'}});}}};
const types={'.html':'text/html; charset=utf-8','.js':'application/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.json':'application/json','.webmanifest':'application/manifest+json','.png':'image/png'};
const headers={'Cache-Control':'no-store','Content-Security-Policy':"default-src 'self'; script-src 'self'; style-src 'self'; font-src 'self' data:; img-src 'self' data: blob:; media-src 'self' blob:; connect-src 'self'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'"};
const nativeFetch=globalThis.fetch;
async function run(){
 const worker=(await import('../src/worker.js')).default;
 const requests=[];let origin='';
 const server=createServer(async(req,res)=>{
  try{const url=new URL(req.url,origin),path=url.pathname;
   if(path.startsWith('/api/')||path.startsWith('/ingress/')){
    requests.push({path,method:req.method});let chunks=[];if(req.method==='POST')for await(const b of req)chunks.push(b);
    const request=new Request(url,{method:req.method,headers:req.headers,body:req.method==='POST'?Buffer.concat(chunks):undefined});
    const response=await worker.fetch(request,env,{waitUntil(){}});res.writeHead(response.status,Object.fromEntries(response.headers));res.end(Buffer.from(await response.arrayBuffer()));return;
   }
   const file=path==='/'?'index.html':path.slice(1);if(!/^[a-zA-Z0-9_.-]+$/.test(file)){res.writeHead(404);res.end();return;}
   if(path==='/sw.js'){res.writeHead(200,{...headers,'Content-Type':'application/javascript'});res.end('');return;}
   const body=readFileSync(join(root,file));res.writeHead(200,{...headers,'Content-Type':types[file.slice(file.lastIndexOf('.'))]||'application/octet-stream'});res.end(body);
  }catch{res.writeHead(404);res.end();}
 });
 await new Promise(r=>server.listen(0,'127.0.0.1',r));origin='http://127.0.0.1:'+server.address().port;
 // Actual Worker update checks receive only synthetic metadata; every other outbound request is blocked.
 globalThis.fetch=async(url,opt)=>{const x=String(url);if(x=== 'https://raw.githubusercontent.com/platezhi/personal-messenger/main/public/release.json')return Response.json({version:'1.9.30',notes:[]});throw Error('No outbound network');};
 const browser=await chromium.launch({executablePath:process.env.SVYAZ_CHROMIUM||undefined,headless:true,args:['--no-sandbox','--disable-dev-shm-usage']});
 try{
  const context=await browser.newContext({viewport:{width:390,height:844},serviceWorkers:'block'});
  await context.route('**/*',route=>route.request().url().startsWith(origin+'/')?route.continue():route.abort());
  const p=await context.newPage(),errors=[];p.setDefaultTimeout(8000);p.on('pageerror',e=>errors.push(e.message));
  const title=t=>p.waitForFunction(t=>document.querySelector('#modal-title')?.textContent===t,t);
  const button=t=>p.getByRole('button',{name:t,exact:true});const closeAll=async()=>{for(let i=0;i<8&&await p.locator('#modal').evaluate(e=>e.open);i++)await p.locator('#close').click();assert.equal(await p.locator('#modal').evaluate(e=>e.open),false);};
  await p.goto(origin);await p.locator('#key').fill(owner);await p.locator('#login-form button').click();await p.locator('#app').waitFor({state:'visible'});
  await p.locator('#settings').click();await title('Настройки');assert.equal(await p.locator('#modal .settings-row').filter({hasText:'API-приёмник'}).count(),0);await p.locator('#close').click();
  env.ENABLE_API_RECEIVER='1';await p.reload();await p.locator('#app').waitFor({state:'visible'});await p.locator('#settings').click();await p.locator('#modal .settings-row').filter({hasText:'API-приёмник'}).click();await title('API-приёмник');
  await button('Источники API').click();await title('Источники API');await button('Добавить источник').click();await title('Новый источник API');
  await p.locator('#modal input[aria-label="Название источника"]').fill('Чаты');
  await p.locator('#modal textarea[aria-label="Блокируемые фразы"]').fill('BLOCKED');
  await p.locator('#modal select[aria-label="Категория источника"]').selectOption('device');await p.locator('#modal select[aria-label="Режим источника"]').selectOption('priority');await p.locator('#modal textarea[aria-label="Срочные фразы"]').fill('Протечка');
  await button('Создать источник').click();await title('Ключ источника');
  const field=p.locator('#modal input[aria-label="Ключ подписи источника"]');assert.equal(await field.getAttribute('type'),'password');
  const secret=await field.inputValue(),url=await p.locator('#modal input[aria-label="Адрес входящих событий"]').inputValue(),path=new URL(url).pathname;
  assert.match(secret,/^[a-f0-9]{64}$/);assert.ok(!url.includes(secret));await button('Показать ключ').click();assert.equal(await field.getAttribute('type'),'text');
  await button('Готово').click();await title('Источники API');assert.equal(await p.locator('#modal input[aria-label="Ключ подписи источника"]').count(),0);
  assert.ok(!(await p.evaluate(()=>JSON.stringify(localStorage))).includes(secret));assert.equal(await p.locator('#home-chat-tabs [data-category=receiver]').count(),0);
  const send=async(id,text,key=secret)=>{const raw=JSON.stringify({v:1,kind:'message',title:'Fixture',text}),time=String(Math.floor(Date.now()/1000)),digest=createHash('sha256').update(raw).digest('hex'),signature=createHmac('sha256',Buffer.from(key,'hex')).update(['svyaz-api-receiver-v1','POST',origin,path,time,id,digest].join('\n')).digest('hex');
   return nativeFetch(origin+path,{method:'POST',headers:{'Content-Type':'application/json','X-Svyaz-Time':time,'X-Svyaz-Event':id,'X-Svyaz-Signature':signature},body:raw});
  };
  const first='1'.repeat(32),literal='<img src=x onerror=alert(1)>';
  assert.equal((await send(first,literal)).status,202);assert.equal((await send('2'.repeat(32),'BLOCKED phrase')).status,202);
  await button('Лента API').click();await title('API-приёмник');await p.locator('.receiver-event-body').waitFor();
  assert.equal(await p.locator('.receiver-event-body').textContent(),literal);
  assert.equal(await p.locator('.receiver-event-body img').count(),0);
  assert.equal(await p.locator('.receiver-event-body').count(),1);
  assert.equal((await send('6'.repeat(32),'Батарея 15%')).status,202);assert.equal((await send('7'.repeat(32),'Протечка')).status,202);
  await p.locator('#modal select[aria-label="Важность"]').selectOption('urgent');await p.waitForFunction(()=>document.querySelector('.receiver-event-body')?.textContent==='Протечка');
  await button('Отметить показанные прочитанными').click();await p.waitForFunction(()=>document.querySelector('.receiver-event-status')?.textContent==='Срочное');
  await button('Сводка за 24 часа').click();await title('Сводка за 24 часа');await p.waitForFunction(()=>document.querySelector('#modal-body').innerText.includes('События: 3'));
  await closeAll();
  const filter=p.locator('#home-chat-tabs [data-category=receiver]');
  await filter.waitFor();assert.equal(await filter.textContent(),'Источники');assert.equal(await p.locator('#home-chat-tabs [data-category=ai]').count(),0);
  await filter.click();await p.locator('#home-chat-filters [data-receiver-category=device]').click();assert.deepEqual(await p.locator('#home-chat-filters button').allTextContents(),['Все','Устройства']);assert.equal(await p.locator('#contacts .receiver-source-row').count(),1);assert.equal(await p.locator('#contacts').getByText('Personal fixture',{exact:true}).count(),0);
  await p.locator('#home-chat-tabs [data-category=personal]').click();await p.locator('#contacts').getByText('Personal fixture',{exact:true}).waitFor();
  // Switch via real profile UI; source name equals a known UI label, but must stay literally Russian.
  await p.locator('#profile-button').click();await title('Мой профиль');
  await p.locator('#modal .settings-row').filter({hasText:'Язык'}).click();await title('Язык интерфейса');await button('English').click();
  await p.waitForFunction(()=>document.documentElement.lang==='en');await p.locator('#app').waitFor({state:'visible'});
  await p.locator('#home-chat-tabs [data-category=receiver]').waitFor();
  assert.equal(await p.locator('#home-chat-tabs [data-category=receiver]').textContent(),'Sources');await p.locator('#home-chat-tabs [data-category=receiver]').click();
  await p.locator('#home-chat-filters [data-receiver-category=device]').waitFor();assert.equal(await p.locator('#home-chat-filters [data-receiver-category=device]').textContent(),'Devices');
  assert.equal(await p.locator('#contacts .receiver-source-row strong').textContent(),'Чаты');
  assert.equal((await send('5'.repeat(32),'Сообщение')).status,202);
  await p.locator('#contacts .receiver-source-row').click();await title('API receiver');
  await p.locator('.receiver-event-body').first().waitFor();
  const bodies=await p.locator('.receiver-event-body').allTextContents();assert.ok(bodies.includes('Сообщение')&&bodies.includes(literal));
  assert.ok(!bodies.includes('Message'));
  p.once('dialog',d=>d.accept());await button('Clear inbox').click();await p.getByText('No events in this inbox',{exact:true}).waitFor();
  assert.equal((await send(first,literal)).status,200);
  await button('API sources').click();await title('API sources');await p.locator('#modal .settings-row').filter({hasText:'Чаты'}).click();await title('Source settings');
  await p.locator('#modal input[aria-label="Source name"]').fill('');await button('Save').click();await p.waitForFunction(()=>document.querySelector('#toast').textContent==='Invalid receiver request');await p.locator('#modal input[aria-label="Source name"]').fill('Чаты');
  p.once('dialog',d=>d.accept());await button('Issue new key').click();await title('Source key');const next=await p.locator('#modal input[aria-label="Source signing key"]').inputValue();
  assert.notEqual(next,secret);assert.equal((await send('3'.repeat(32),'old key')).status,403);assert.equal((await send('3'.repeat(32),'new key',next)).status,202);
  await button('Done').click();await title('API sources');await closeAll();
  // Synthetic AI gate on: use the existing bar, not a duplicate.
  env.SVYAZ_AI_DIALOGS='1';await p.reload();await p.locator('#app').waitFor({state:'visible'});
  await p.locator('#home-chat-tabs [data-category=ai]').waitFor();await p.locator('#home-chat-tabs [data-category=receiver]').waitFor();
  assert.equal(await p.locator('#home-chat-tabs').count(),1);assert.deepEqual(await p.locator('#home-chat-tabs button').allTextContents(),['Chats','AI','Sources']);
  await p.setViewportSize({width:320,height:700});assert.ok(await p.locator('#home-chat-tabs').evaluate(e=>{const r=e.getBoundingClientRect(),search=document.querySelector('#home-search').getBoundingClientRect();return r.y>=search.bottom&&r.left>=0&&r.right<=innerWidth&&r.width>0&&e.scrollWidth<=e.clientWidth+1;}));await p.setViewportSize({width:390,height:844});
  await p.locator('#home-chat-tabs [data-category=ai]').click();assert.equal(await p.locator('#contacts .receiver-source-row').count(),0);
  await p.locator('#home-chat-tabs [data-category=personal]').click();
  await p.locator('#settings').click();await p.locator('#modal .settings-row').filter({hasText:'API receiver'}).click();await title('API receiver');await button('API sources').click();await title('API sources');
  await p.locator('#modal .settings-row').filter({hasText:'Чаты'}).click();await title('Source settings');
  p.once('dialog',d=>d.accept());await button('Revoke source').click();await title('API sources');assert.equal((await send('4'.repeat(32),'revoked',next)).status,403);await closeAll();assert.equal(await p.locator('#home-chat-tabs [data-category=receiver]').count(),0);assert.equal(await p.locator('#home-chat-tabs [data-category=ai]').count(),1);
  assert.equal(sql.prepare('SELECT count(*) n FROM messages').get().n,1);assert.equal(sql.prepare('SELECT body FROM messages').get().body,'Personal text');assert.ok(!requests.some(r=>['/api/gpt','/api/agent','/api/send','/api/push-subscribe'].includes(r.path)));assert.deepEqual(errors,[]);
  console.log('PASS Chromium mobile: gated settings, actual local owner APIs, create/show-once key, signed ingress, literal markup, filtered event, explicit clear/replay, rotate and revoke, English/Russian labels, raw Russian source name/body preserved, local error translation, separate authenticated sources tab integrated with Chats/AI and actual unread filter, unchanged personal message, no AI/push.');
  await context.close();
 }finally{globalThis.fetch=nativeFetch;await browser.close();server.close();sql.close();}
}
run().catch(e=>{console.error(e);process.exitCode=1;});
