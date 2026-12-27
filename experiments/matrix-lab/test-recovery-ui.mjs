import assert from 'node:assert/strict';
import {createRequire} from 'node:module';const {chromium}=createRequire(import.meta.url)('playwright');
import chromiumPackage from '@sparticuz/chromium';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {randomUUID} from 'node:crypto';
const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'svyaz-recovery-ui-'));
const contexts=[],profiles=['a','b','new-b','new-a'];
const users=['webalice','webbob','webbob','webalice'],ports=[18308,18309,18309,18308];
const passwords=['a','b','b','a'].map(n=>fs.readFileSync(n+'/web-password','utf8').trim());
const phrases=profiles.map(()=>randomUUID()+'-synthetic-local-only');
const recoveryKeys=[],sessionTokens=[];
let phase='start';
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
async function launch(i){
 const ctx=await chromium.launchPersistentContext(path.join(tmp,profiles[i]),{executablePath:await chromiumPackage.executablePath(),headless:true,args:['--no-sandbox','--disable-dev-shm-usage'],viewport:{width:390,height:844}});
 contexts[i]=ctx;const page=ctx.pages()[0]||await ctx.newPage();
 await page.goto('http://127.0.0.1:'+ports[i],{waitUntil:'domcontentloaded'});await page.locator('#matrix-session-mode').waitFor();
 await page.locator('#matrix-user').fill(users[i]);return page;
}
async function fill(p,i,mode,phrase=phrases[i],key=''){
 await p.locator('#matrix-session-mode').selectOption(mode);
 await p.locator('#key').fill(passwords[i]);await p.locator('#matrix-store-passphrase').fill(phrase);
 if(mode==='recover')await p.locator('#matrix-recovery-key').fill(key);
}
async function login(p,i,mode,key=''){
 await fill(p,i,mode,phrases[i],key);
 const response=p.waitForResponse(r=>r.url().endsWith('/_matrix/client/v3/login')&&r.request().method()==='POST');
 await p.locator('#login-form button').click();
 const res=await response;assert.equal(res.status(),200,'Matrix login response');const d=await res.json();sessionTokens[i]=d.access_token;
 if(mode==='first'){
  await p.getByRole('button',{name:'Показать ключ',exact:true}).click({timeout:90000});
  const k=await p.locator('#matrix-generated-recovery').inputValue();assert.ok(k.length>25);recoveryKeys[i]=k;
  await p.getByRole('button',{name:'Я сохранил ключ',exact:true}).click();assert.equal(await p.locator('#matrix-generated-recovery').count(),0);
 }
 await p.locator('#app').waitFor({state:'visible',timeout:90000});
 return d.device_id;
}
async function record(p,i){
 const entries=await p.evaluate(()=>({local:Object.entries(localStorage),session:Object.entries(sessionStorage)}));
 const text=JSON.stringify(entries);
 for(const secret of [...passwords,...phrases,...recoveryKeys,...sessionTokens].filter(Boolean))assert(!text.includes(secret),'secret persisted in web storage');
 const devices=entries.local.filter(([k])=>k.startsWith('svyaz-matrix-lab-device-v1:'));assert.equal(devices.length,1);
 const r=JSON.parse(devices[0][1]);assert.deepEqual(Object.keys(r).sort(),['deviceId','fingerprint','master','userId','v']);return r;
}
async function verify(sender,receiver,target){
 await sender.locator('#peer-profile').click();await sender.getByRole('button',{name:'Проверить '+target,exact:true}).click();
 await sender.getByRole('heading',{name:'Устройства участника',exact:true}).waitFor();
 const devices=sender.locator('#modal-body button').filter({hasText:/^Проверить /});assert.equal(await devices.count(),1);await devices.click();
 await receiver.getByRole('button',{name:'Принять проверку',exact:true}).click({timeout:60000});
 await sender.locator('#verification-code').waitFor({timeout:90000});await receiver.locator('#verification-code').waitFor({timeout:90000});
 assert.equal(await sender.locator('#verification-code').innerText(),await receiver.locator('#verification-code').innerText());
 await Promise.all([sender.getByRole('button',{name:'Числа совпадают',exact:true}).click(),receiver.getByRole('button',{name:'Числа совпадают',exact:true}).click()]);
 for(const p of [sender,receiver]){await p.getByText('Личность подтверждена.',{exact:true}).waitFor({timeout:90000});await p.getByRole('button',{name:'Готово',exact:true}).click();}
}
async function send(p,text){await p.locator('#message').fill(text);await p.locator('#composer button.send').click();await p.getByText(text,{exact:true}).waitFor({timeout:90000});}
async function recv(p,text,verified=true){const bubble=p.getByText(text,{exact:true});await bubble.waitFor({timeout:90000});await bubble.locator('..').getByText(verified?/🔒 проверено/:/доверие не подтверждено/).waitFor({timeout:90000});}
async function openRoom(p){await p.getByRole('button',{name:'Восстановление · тест',exact:true}).click({timeout:90000});}
try{
 phase='first login';
 let a=await launch(0),b=await launch(1);
 const [idA,idB]=await Promise.all([login(a,0,'first'),login(b,1,'first')]);
 const [ra,rb]=await Promise.all([record(a,0),record(b,1)]);assert.equal(ra.deviceId,idA);assert.equal(rb.deviceId,idB);
 console.log('PASS real UI first login, explicit user-held recovery display/save; only public device metadata in web storage');
 phase='room and verified message';
 await a.locator('#new-compose').click();await a.locator('#matrix-room-name').fill('Восстановление · тест');await a.locator('#matrix-peer').fill('@webbob:127.0.0.1:18649');await a.getByText('Создать и пригласить',{exact:true}).click();
 await b.getByRole('button',{name:'Восстановление · тест · приглашение'}).click({timeout:90000});await b.getByText('Принять приглашение',{exact:true}).click();
 await a.waitForFunction(()=>document.getElementById('peer-status').textContent.includes('2'),null,{timeout:90000});await verify(a,b,'Боб');
 const old='Старое зашифрованное сообщение '+randomUUID();await send(a,old);await recv(b,old);
 // Await actual encrypted room-key backup; token is synthetic and only in
 // harness memory, never displayed or saved.
 let backed=false;for(let i=0;i<120;i++){
  const res=await fetch('http://127.0.0.1:18209/_matrix/client/v3/room_keys/version',{headers:{Authorization:'Bearer '+sessionTokens[1]}});
  if(res.ok&&(await res.json()).count>=1){backed=true;break;}await sleep(500);
 }assert(backed);console.log('PASS old verified E2EE event + actual encrypted room-key backup');
 phase='reopen persistent browser wrong and correct local passphrase';
 await contexts[1].close();contexts[1]=null;b=await launch(1);
 assert.equal(await b.locator('#matrix-session-mode').inputValue(),'unlock');
 let loginRequests=0;b.on('request',r=>{if(r.url().endsWith('/_matrix/client/v3/login')&&r.method()==='POST')loginRequests++;});
 await fill(b,1,'unlock',randomUUID()+'-incorrect-phrase');await b.locator('#login-form button').click();
 await b.getByText('Неверная фраза локального хранилища. Вход заблокирован.',{exact:true}).waitFor({timeout:90000});
 assert.equal(loginRequests,0);assert(await b.locator('#app').isHidden());
 assert.equal(await login(b,1,'unlock'),idB);assert.deepEqual(await record(b,1),rb);await openRoom(b);await recv(b,old);
 console.log('PASS browser process restart, wrong store phrase rejected before login, correct unlock same device/master/fingerprint and old verified event');
 phase='concurrent tab lock';
 const second=await contexts[1].newPage();await second.goto('http://127.0.0.1:18309',{waitUntil:'domcontentloaded'});await second.locator('#matrix-user').fill('webbob');
 await fill(second,1,'unlock');await second.locator('#login-form button').click();
 await second.getByText('Этот аккаунт уже открыт в другой вкладке. Заблокируйте её сначала.',{exact:true}).waitFor({timeout:30000});await second.close();
 console.log('PASS second tab cannot open same account crypto-store concurrently');
 phase='explicit lock';
 await b.locator('#back').click();await b.locator('#profile-button').click();await b.getByRole('button',{name:'Заблокировать сеанс',exact:true}).click();
 assert(await b.locator('#app').isHidden());assert.equal(await b.getByText(old,{exact:true}).count(),0);
 assert.equal(await b.locator('#matrix-session-mode').inputValue(),'unlock');
 assert.equal(await b.locator('#key').inputValue(),'');assert.equal(await b.locator('#matrix-store-passphrase').inputValue(),'');
 console.log('PASS explicit lock clears displayed history and returns to credential entry');
 // Keep old Bob offline during backup recovery; avoid a redundant password
 // login beyond the real Synapse default burst. Test first-mode protection
 // on Alice's separate synthetic account and server, not by relaxing limits.
 await contexts[1].close();contexts[1]=null;
 phase='existing identity first mode refusal';
 const attempt=await launch(3);let attemptedResets=0;attempt.on('request',r=>{if(r.url().includes('/keys/device_signing/upload')&&r.method()==='POST')attemptedResets++;});
 await fill(attempt,3,'first');await attempt.locator('#login-form button').click();
 await attempt.getByText('У аккаунта уже есть ключи. Выберите восстановление, не создавайте новую личность.',{exact:true}).waitFor({timeout:90000});
 assert.equal(attemptedResets,0);assert(await attempt.locator('#app').isHidden());
 await contexts[3].close();contexts[3]=null;
 phase='new device wrong key';
 const fresh=await launch(2);let resets=0;fresh.on('request',r=>{if(r.url().includes('/keys/device_signing/upload')&&r.method()==='POST')resets++;});
 // A real but unrelated recovery key from fixture Alice: valid syntax,
 // wrong cryptographic key for Bob's SSSS.
 await fill(fresh,2,'recover',phrases[2],recoveryKeys[0]);await fresh.locator('#login-form button').click();
 await fresh.getByText('Неверный ключ восстановления. Вход заблокирован.',{exact:true}).waitFor({timeout:90000});
 assert.equal(resets,0);assert(await fresh.locator('#app').isHidden());
 console.log('PASS existing identity cannot be reset by first mode or wrong valid-format recovery key');
 phase='correct recovery';
 // Keep Synapse's real default authentication limits enabled. Bob uses
 // exactly five legitimate fixture logins including the final revoke check.
 const newId=await login(fresh,2,'recover',recoveryKeys[1]);assert.notEqual(newId,idB);
 const rr=await record(fresh,2);assert.equal(rr.master,rb.master);assert.notEqual(rr.fingerprint,rb.fingerprint);assert.equal(resets,0);
 await openRoom(fresh);await recv(fresh,old,false);
 const reply='Новое устройство ответило '+randomUUID();await send(fresh,reply);await recv(a,reply);
 const latest='Новый ответ на восстановленное устройство '+randomUUID();await send(a,latest);await recv(fresh,latest);
 console.log('PASS correct recovery adds new cross-signed device under same identity, old history decrypts with GREY not checked, new messages verified');
 phase='revoked exact old browser store cannot re-login and upload cached keys';
 const endpoint='http://127.0.0.1:18209/_matrix/client/v3/devices/'+encodeURIComponent(idB);
 const revoke=await fetch(endpoint,{method:'DELETE',headers:{Authorization:'Bearer '+sessionTokens[2],'Content-Type':'application/json'},body:JSON.stringify({auth:{type:'m.login.password',identifier:{type:'m.id.user',user:rr.userId},password:passwords[2]}})});
 assert.equal(revoke.status,200);
 b=await launch(1);let oldUploads=0;
 b.on('request',r=>{if(/\/keys\/(?:upload|device_signing\/upload)/.test(r.url())&&r.method()==='POST')oldUploads++;});
 await fill(b,1,'unlock');await b.locator('#login-form button').click();
 await b.getByText('Устройство отозвано или его ключ не подтверждён сервером. Вход заблокирован.',{exact:true}).waitFor({timeout:90000});
 assert(await b.locator('#app').isHidden());assert.equal(oldUploads,0);assert.deepEqual(await record(b,1),rb);
 console.log('PASS revoked saved browser device blocked before crypto key upload even with correct password and local passphrase');
}catch(e){console.log('FAIL',phase,e.name,String(e.message).split('\n')[0].replace(/(Bearer\s+)[^\s]+/g,'$1[omitted]').slice(0,150));process.exitCode=1;}
finally{for(const c of contexts)if(c)await c.close().catch(()=>{});fs.rmSync(tmp,{recursive:true,force:true});}
