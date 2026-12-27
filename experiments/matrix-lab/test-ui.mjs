import assert from 'node:assert/strict';
import {createRequire} from 'node:module'; const {chromium}=createRequire(import.meta.url)('playwright');
import fs from 'node:fs';
import {spawn} from 'node:child_process';
import chromiumPackage from '@sparticuz/chromium';
const browser=await chromium.launch({executablePath:await chromiumPackage.executablePath(),headless:true,args:['--no-sandbox','--disable-dev-shm-usage']});
const pages=[],contexts=[],dirs=['a','b','c'],users=['webalice','webbob','webclara'];
let restarted=null;
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
const screenshot=async(label)=>{for(const [i,p] of pages.entries())await p.screenshot({path:`demo-${label}-${dirs[i]}.png`});};
const waitPort=async(port,isUp)=>{for(let i=0;i<100;i++){let up=false;try{up=(await fetch('http://127.0.0.1:'+port+'/_matrix/client/versions',{signal:AbortSignal.timeout(800)})).ok;}catch{}if(up===isUp)return;await sleep(400)}throw Error('port '+port+' did not become '+isUp)};
const send=async(p,msg)=>{await p.locator('#message').fill(msg);await p.locator('#composer button.send').click();await p.getByText(msg,{exact:true}).waitFor({timeout:60000});};
const recv=async(p,msg)=>{await p.getByText(msg,{exact:true}).waitFor({timeout:90000});await p.getByText(msg,{exact:true}).locator('..').getByText(/🔒 проверено/).waitFor({timeout:90000});};
try{
 for(let i=0;i<3;i++){
  const context=await browser.newContext({viewport:{width:390,height:844}});contexts.push(context);const p=await context.newPage();pages.push(p);
  p.on('pageerror',e=>console.log('PAGEERROR',i,e.message));
  await p.goto('http://127.0.0.1:'+(18108+i),{waitUntil:'domcontentloaded'});
  await p.locator('#matrix-user').fill(users[i]);await p.locator('#key').fill(fs.readFileSync(dirs[i]+'/web-password','utf8').trim());
  await p.locator('#matrix-store-passphrase').fill('Synthetic lab storage phrase '+i+' safe only for fixture');
  await p.locator('#login-form button').click();await p.getByRole('button',{name:'Показать ключ',exact:true}).click({timeout:90000});assert.ok((await p.locator('#matrix-generated-recovery').inputValue()).length>20);await p.getByRole('button',{name:'Я сохранил ключ',exact:true}).click();await p.locator('#app').waitFor({state:'visible',timeout:90000});
  assert.match(await p.locator('#me').innerText(),/узел [ABC]/);
 }
 const [a,b,c]=pages;
 await a.locator('#new-compose').click();await a.locator('#matrix-room-name').fill('Матрица · тест');await a.locator('#matrix-peer').fill('@webbob:127.0.0.1:18449\n@webclara:127.0.0.1:18450');
 await a.getByText('Создать и пригласить',{exact:true}).click();await a.waitForFunction(()=>document.getElementById('peer-name').textContent==='Матрица · тест',null,{timeout:90000});
 for(const p of [b,c]){await p.getByRole('button',{name:'Матрица · тест · приглашение'}).click({timeout:90000});await p.getByText('Принять приглашение',{exact:true}).click();await p.locator('#composer').waitFor({state:'visible',timeout:90000});}
 await a.waitForFunction(()=>document.getElementById('peer-status').textContent.includes('3'),null,{timeout:90000});
 // Try a real send before trust; must retain draft and produce no event.
 await a.locator('#message').fill('Не должно уйти');
 await a.locator('#composer button.send').click();
 await a.getByText('Отправка остановлена: нужны проверенные участники и доступный сервер. Текст сохранён.',{exact:true}).waitFor({timeout:30000});
 assert.equal(await a.locator('#message').inputValue(),'Не должно уйти');
 assert.equal(await b.getByText('Не должно уйти',{exact:true}).count(),0);
 await a.locator('#message').fill('');
 async function verify(sender,receiver,target){
  await sender.locator('#peer-profile').click();await sender.getByRole('button',{name:'Проверить '+target,exact:true}).click();
  await sender.getByRole('heading',{name:'Устройства участника',exact:true}).waitFor({timeout:30000});const devices=sender.locator('#modal-body button').filter({hasText:/^Проверить /});assert.equal(await devices.count(),1);
  await devices.click();await receiver.getByRole('button',{name:'Принять проверку',exact:true}).click({timeout:60000});
  await sender.locator('#verification-code').waitFor({timeout:90000});await receiver.locator('#verification-code').waitFor({timeout:90000});
  const left=await sender.locator('#verification-code').innerText(),right=await receiver.locator('#verification-code').innerText();assert.equal(left,right);
  // In this synthetic test the runner independently compares both rendered codes.
  await Promise.all([sender.getByRole('button',{name:'Числа совпадают',exact:true}).click(),receiver.getByRole('button',{name:'Числа совпадают',exact:true}).click()]);
  for(const page of [sender,receiver]){await page.getByText('Личность подтверждена.',{exact:true}).waitFor({timeout:90000});await page.getByRole('button',{name:'Готово',exact:true}).click();}
 }
 await verify(a,b,'Боб');await verify(a,c,'Клара');await verify(b,c,'Клара');
 for(const page of pages)await page.getByText('Matrix · личности проверены · только подписанные устройства',{exact:true}).waitFor({timeout:60000});
 console.log('PASS plaintext send blocked before verification; three pairwise real SAS flows completed through UI');
 const m1='Привет! У каждого свой сервер.';await send(a,m1);await recv(b,m1);await recv(c,m1);
 const m2='Подтверждаю, сообщение пришло.';await send(b,m2);await recv(a,m2);await recv(c,m2);
 const m3='У меня тоже всё видно.';await send(c,m3);await recv(a,m3);await recv(b,m3);
 await screenshot('all-online');
 console.log('PASS three browser contexts, independent nodes A/B/C, invitations and bidirectional encrypted messages');
 // Test the room survives the creator's server outage. Stop only the synthetic lab PID.
 const pid=Number(process.env.LAB_A_PID);assert.ok(Number.isSafeInteger(pid)&&pid>1);
 process.kill(pid,'SIGTERM');await waitPort(18008,false);
 let dead=false;for(let k=0;k<100;k++){try{process.kill(pid,0)}catch(e){if(e.code==='ESRCH'){dead=true;break;}throw e}await sleep(150)}assert.ok(dead,'creator process exited');
 const m4='Узел A отключён. У нас связь остаётся.';await send(b,m4);await recv(c,m4);
 await b.screenshot({path:'demo-offline-b.png'});await c.screenshot({path:'demo-offline-c.png'});
 console.log('PASS creator process exited and B-to-C ciphertext decrypted in real browsers');
 const log=fs.openSync('a/restart.log','w');restarted=spawn('.venv/bin/python',['-m','synapse.app.homeserver','--config-path','a/homeserver.yaml'],{stdio:['ignore',log,log]});fs.closeSync(log);
 await waitPort(18008,true);await recv(a,m4);await a.screenshot({path:'demo-recovered-a.png'});
 console.log('PASS creator restarted and missing message decrypted');
 // Check original mobile layout at multiple viewports, with same browser.
 for(const [w,h] of [[390,844],[844,390],[768,1024],[1440,900]]){
  await a.setViewportSize({width:w,height:h});
  assert.ok(await a.locator('#message').isVisible());
  const size=await a.evaluate(()=>({client:document.documentElement.clientWidth,scroll:document.documentElement.scrollWidth,composer:document.querySelector('#composer').getBoundingClientRect().bottom,height:innerHeight}));
  assert.ok(size.scroll<=size.client+1,`horizontal overflow ${w}: ${JSON.stringify(size)}`);
  assert.ok(size.composer<=size.height+1,`composer outside viewport ${w}: ${JSON.stringify(size)}`);
  await a.screenshot({path:`demo-viewport-${w}x${h}.png`});
 }
 console.log('PASS composer visible and no horizontal document overflow at 390×844, 844×390, 768×1024, 1440×900');
 await a.setViewportSize({width:390,height:844});await a.locator('#back').click();await a.locator('#home-search-input').fill('отсутствует');assert.ok(await a.getByText('Ничего не найдено').isVisible());await a.locator('#clear-search').click();assert.ok(await a.getByRole('button',{name:'Матрица · тест',exact:true}).isVisible());await a.getByRole('button',{name:'Матрица · тест',exact:true}).click();await recv(a,m3);
 console.log('PASS search and return to the chat');
}catch(e){for(const [i,p] of pages.entries())await p.screenshot({path:'demo-failure-'+i+'.png'}).catch(()=>{});console.error(e);process.exitCode=1;}finally{if(restarted){restarted.kill('SIGTERM');await new Promise(r=>restarted.once('exit',r));}await browser.close()}
