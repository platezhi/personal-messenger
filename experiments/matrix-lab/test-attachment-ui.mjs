import assert from 'node:assert/strict';
import {createRequire} from 'node:module';const {chromium}=createRequire(import.meta.url)('playwright');
import chromiumPackage from '@sparticuz/chromium';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {randomUUID,randomBytes,createHash} from 'node:crypto';
const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'svyaz-attachment-ui-'));
const contexts=[],profiles=['a','b','new-b','new-a'];
const users=['webalice','webbob','webbob','webalice'],ports=[18518,18519,18519,18518];
const passwords=['a','b','b','a'].map(n=>fs.readFileSync(n+'/web-password','utf8').trim());
const phrases=profiles.map(()=>randomUUID()+'-synthetic-local-only');
const recoveryKeys=[],sessionTokens=[];
let phase='start';
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
async function launch(i){
 const ctx=await chromium.launchPersistentContext(path.join(tmp,profiles[i]),{executablePath:process.env.CHROMIUM||await chromiumPackage.executablePath(),headless:true,args:['--no-sandbox','--disable-dev-shm-usage'],viewport:{width:390,height:844},acceptDownloads:true});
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
async function openRoom(p){await p.getByRole('button',{name:'Вложения · тест',exact:true}).click({timeout:90000});}
const digest=b=>createHash('sha256').update(b).digest('hex');
const jpeg=fs.readFileSync('synthetic.jpg'),bin=randomBytes(1024*1024);
const uploadRequests=[],sendRequests=[];
const out=process.env.SCREENSHOTS||path.join(tmp,'screenshots');fs.mkdirSync(out,{recursive:true});
function originMedia(){return fs.readdirSync('a/media/local_content',{recursive:true,withFileTypes:true}).filter(x=>x.isFile()).map(x=>fs.readFileSync(path.join(x.parentPath,x.name)))}
const isUpload=r=>r.method()==='POST'&&/\/_matrix\/media\/v3\/upload(?:\?|$)/.test(r.url());
const isDownload=url=>url.includes('/_matrix/client/v1/media/download/');
function track(p){p.on('request',r=>{if(isUpload(r))uploadRequests.push(r);if(r.method()==='PUT'&&r.url().includes('/send/'))sendRequests.push(r)});}
async function choose(p,name,mime,data){
 await p.locator('#attach-media').click();
 await p.locator('#matrix-attachment-file').setInputFiles({name,mimeType:mime,buffer:data});
}
const status=(p,pattern)=>p.locator('#matrix-attachment-status').filter({hasText:pattern}).waitFor({timeout:60000});
const close=p=>p.locator('#close').click();
async function fileCard(p,name){
 const card=p.locator('.lab-attachment-card').filter({hasText:name});await card.waitFor({timeout:90000});return card
}
async function accepted(p){
 await p.locator('#matrix-attachment-confirm').click();
 await status(p,/Сервер принял зашифрованное сообщение/);
}
async function save(p,card,expected){
 const d=p.waitForEvent('download');await card.getByRole('button',{name:'Сохранить файл',exact:true}).click();
 const download=await d;const file=await download.path();assert.equal(digest(fs.readFileSync(file)),digest(expected));await download.delete();
}
async function geometry(p,w,h){
 await p.setViewportSize({width:w,height:h});
 assert.equal(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
 const b=await p.locator('#attach-media').boundingBox();assert.ok(b&&b.width>=44&&b.height>=44&&b.x>=0&&b.x+b.width<=w+1&&b.y+b.height<=h+1,'attach geometry');
}
try{
 phase='actual first login';
 let a=await launch(0),b=await launch(1);track(a);
 const [idA,idB]=await Promise.all([login(a,0,'first'),login(b,1,'first')]);assert(idA&&idB);
 phase='room invite, blocked before trust';
 await a.locator('#new-compose').click();await a.locator('#matrix-room-name').fill('Вложения · тест');await a.locator('#matrix-peer').fill('@webbob:127.0.0.1:18949');await a.getByText('Создать и пригласить',{exact:true}).click();
 await b.getByRole('button',{name:'Вложения · тест · приглашение'}).click({timeout:90000});await b.getByText('Принять приглашение',{exact:true}).click();
 await a.waitForFunction(()=>document.getElementById('peer-status').textContent.includes('2'),null,{timeout:90000});
 await choose(a,'synthetic-unverified.jpg','image/jpeg',jpeg);await a.locator('#matrix-attachment-confirm').click();await status(a,/получатель не проверен/);assert.equal(uploadRequests.length,0);await close(a);
 console.log('PASS unverified recipient blocked before any real media upload');
 phase='actual SAS, limit and explicit choice';
 await verify(a,b,'Боб');
 await choose(a,'synthetic-too-big.bin','application/octet-stream',Buffer.alloc(2*1024*1024+1));await status(a,/не больше 2 МиБ/);assert(await a.locator('#matrix-attachment-confirm').isDisabled());assert.equal(uploadRequests.length,0);await close(a);
 await choose(a,'synthetic-cancel.bin','application/octet-stream',bin);assert.equal(uploadRequests.length,0);await a.locator('#matrix-attachment-cancel').click();await status(a,/Остановлено/);assert.equal(uploadRequests.length,0);await close(a);
 console.log('PASS 2 MiB bound, explicit confirmation required, cancel before upload sends zero requests');
 phase='actual JPEG encrypted send';
 await choose(a,'synthetic-photo.jpg','image/jpeg',jpeg);await status(a,/Подтвердите/);assert.equal(uploadRequests.length,0);await a.screenshot({path:path.join(out,'390x844-confirm-encrypted.png')});
 await accepted(a);assert.equal(uploadRequests.length,1);const wireImage=uploadRequests[0];const media1=originMedia();assert.equal(media1.length,1);assert.equal(media1[0].length,jpeg.length);assert.notEqual(digest(media1[0]),digest(jpeg));assert(!wireImage.url().includes('filename='));assert(sendRequests.some(r=>r.url().includes('/send/m.room.encrypted/')));assert(!sendRequests.some(r=>r.url().includes('/send/m.room.message/')));
 await close(a);const image=await fileCard(b,'synthetic-photo.jpg');
 await image.getByRole('button',{name:'Открыть зашифрованный файл',exact:true}).click({timeout:90000});
 await image.getByText(/Файл расшифрован, целостность проверена/).waitFor({timeout:90000});assert.equal(await image.locator('img').evaluate(e=>e.naturalWidth),48);assert.equal(await image.locator('img').evaluate(e=>e.naturalHeight),32);
 await b.screenshot({path:path.join(out,'390x844-jpeg-preview.png')});await save(b,image,jpeg);
 console.log('PASS actual browser A→B encrypted JPEG, origin media disk ciphertext only, verified safe preview and explicit saved bytes exact');
 phase='binary and corrupted download';
 await choose(a,'synthetic-data.bin','application/octet-stream',bin);await accepted(a);assert.equal(uploadRequests.length,2);const media2=originMedia().find(x=>x.length===bin.length);assert(media2);assert.notEqual(digest(media2),digest(bin));await close(a);
 const binary=await fileCard(b,'synthetic-data.bin');
 let corrupted=false;
 const tamper=async route=>{const response=await route.fetch();const bytes=await response.body();bytes[0]^=1;corrupted=true;await route.fulfill({response,body:bytes})};
 await b.route('**/_matrix/client/v1/media/download/**',tamper);
 await binary.getByRole('button',{name:'Открыть зашифрованный файл',exact:true}).click({timeout:90000});await binary.getByText(/Сохранение заблокировано/).waitFor({timeout:60000});assert(corrupted);assert.equal(await binary.getByRole('button',{name:'Сохранить файл',exact:true}).count(),0);
 await b.unroute('**/_matrix/client/v1/media/download/**',tamper);
 await binary.getByRole('button',{name:'Открыть зашифрованный файл',exact:true}).click();await binary.getByText(/Файл расшифрован, целостность проверена/).waitFor({timeout:90000});assert.equal(await binary.locator('img').count(),0);await save(b,binary,bin);
 console.log('PASS actual browser 1 MiB binary, tampered authenticated media rejected/no save, retry real ciphertext saved byte-exact');
 phase='cancel in-flight upload';
 let intercepted=false;const stall=async route=>{intercepted=true;await sleep(2500);await route.abort().catch(()=>{})};
 await a.route('**/_matrix/media/v3/upload**',stall);
 await choose(a,'synthetic-aborted.bin','application/octet-stream',bin);await a.locator('#matrix-attachment-confirm').click();await a.waitForFunction(()=>document.querySelector('#matrix-attachment-status').textContent.includes('Загрузка шифротекста'),null,{timeout:60000});
 await a.locator('#matrix-attachment-cancel').click();await status(a,/Остановлено/);await sleep(3000);assert(intercepted);assert.equal(await b.getByText('synthetic-aborted.bin',{exact:true}).count(),0);await a.unroute('**/_matrix/media/v3/upload**',stall);await close(a);
 console.log('PASS cancel during intercepted pending upload: no confirmed event in receiver chat, no automatic retry');
 phase='layout screenshots before reload';
 await geometry(b,390,844);await b.screenshot({path:path.join(out,'390x844-attachments.png')});
 // At desktop use original shell layout, not an artificial replacement.
 await geometry(b,1440,900);await b.screenshot({path:path.join(out,'1440x900-attachments.png')});
 await geometry(b,844,390);await b.screenshot({path:path.join(out,'844x390-attachments.png')});
 console.log('PASS mobile portrait, landscape and desktop composer bounds; actual rendered screenshots');
 phase='process restart existing device';
 await contexts[1].close();contexts[1]=null;b=await launch(1);
 assert.equal(await b.locator('#matrix-session-mode').inputValue(),'unlock');assert.equal(await login(b,1,'unlock'),idB);await openRoom(b);
 const restored=await fileCard(b,'synthetic-photo.jpg');
 assert.equal(await restored.locator('img').count(),0);assert.equal(await restored.getByRole('button',{name:'Сохранить файл',exact:true}).count(),0);
 // Cached prior room key may show GREY if recovered; existing exact device should remain verified.
 await restored.getByRole('button',{name:'Открыть зашифрованный файл',exact:true}).click({timeout:90000});await restored.getByText(/Файл расшифрован, целостность проверена/).waitFor({timeout:90000});await save(b,restored,jpeg);
 console.log('PASS actual browser process restart, same device unlock, old encrypted attachment reopened explicitly and byte-exact saved');
}catch(e){console.log('FAIL',phase,e.name,String(e.message).split('\n')[0].replace(/(Bearer\s+)[^\s]+/g,'$1[omitted]').slice(0,160));process.exitCode=1}
finally{for(const c of contexts)if(c)await c.close().catch(()=>{});fs.rmSync(tmp,{recursive:true,force:true})}
