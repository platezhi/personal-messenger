import assert from 'node:assert/strict';
import {createRequire} from 'node:module'; const {chromium}=createRequire(import.meta.url)('playwright');
import fs from 'node:fs';
import chromiumPackage from '@sparticuz/chromium';
const browser=await chromium.launch({executablePath:await chromiumPackage.executablePath(),headless:true,args:['--no-sandbox','--disable-dev-shm-usage']});
const contextA=await browser.newContext({viewport:{width:390,height:844}}),contextB=await browser.newContext({viewport:{width:390,height:844}});
const pages=[await contextA.newPage(),await contextB.newPage()];
const dirs=['a','b'];const users=['webalice','webbob'];
for(const [i,p] of pages.entries()){p.on('pageerror',e=>console.log('PAGEERROR',i,e.message));p.on('console',m=>{if(m.type()==='error')console.log('BROWSERERROR',i,m.text().slice(0,350))});}
try{
 for(let i=0;i<2;i++){
  await pages[i].goto('http://127.0.0.1:'+(18108+i),{waitUntil:'domcontentloaded'});
  await pages[i].locator('#matrix-user').fill(users[i]);
  await pages[i].locator('#key').fill(fs.readFileSync(dirs[i]+'/web-password','utf8').trim());
  await pages[i].locator('#login-form button').click();
  await pages[i].locator('#app').waitFor({state:'visible',timeout:90000});
 }
 const [a,b]=pages;await a.locator('#new-compose').click();await a.locator('#matrix-room-name').fill('Связь · Matrix');await a.locator('#matrix-peer').fill('@webbob:127.0.0.1:18449');await a.getByText('Создать и пригласить',{exact:true}).click();await a.waitForFunction(()=>document.getElementById('peer-name').textContent==='Связь · Matrix',null,{timeout:45000});
 await b.locator('#contacts button').filter({hasText:'приглашение'}).click({timeout:45000});await b.getByText('Принять приглашение',{exact:true}).click();await b.locator('#composer').waitFor({state:'visible',timeout:45000});
 const marker='Тест браузера '+Date.now();await a.locator('#message').fill(marker);await a.locator('#composer').locator('button.send').click();await b.getByText(marker,{exact:false}).waitFor({timeout:60000});
 const reply='Ответ Matrix '+Date.now();await b.locator('#message').fill(reply);await b.locator('#composer').locator('button.send').click();await a.getByText(reply,{exact:false}).waitFor({timeout:60000});
 assert(await a.locator('#messages').innerText().then(t=>t.includes('шифр')));
 assert(await b.locator('#messages').innerText().then(t=>t.includes('шифр')));
 await a.screenshot({path:'ui-a.png'});await b.screenshot({path:'ui-b.png'});
 console.log('PASS original Svyaz HTML/CSS copied shell, browser IndexedDB Matrix crypto, two separate browsers, federation both directions');
}catch(e){for(let i=0;i<2;i++)await pages[i].screenshot({path:'ui-failure-'+i+'.png'}).catch(()=>{});console.error(e);process.exitCode=1;}finally{await browser.close()}
