import {test} from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync,readdirSync} from 'node:fs';
import {createHash,createHmac} from 'node:crypto';
import worker from '../src/worker.js';
import {pruneReceiverEvents} from '../src/receiver.js';
const dir=new URL('../migrations/',import.meta.url),allFiles=readdirSync(dir).filter(x=>x.endsWith('.sql')).sort();
const origin='https://receiver.synthetic.workers.dev',owner='synthetic-owner-secret-only-'.repeat(2),webhook='synthetic-webhook-token-only-'.repeat(2);
const botToken='123456789:synthetic_bot_token_only_not_live',chatId=12345678901,secondId=22345678902;
const now=()=>Math.floor(Date.now()/1000);
const avatarBase=Buffer.from('/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAYEBQYFBAYGBQYHBwYIChAKCgkJChQODwwQFxQYGBcUFhYaHSUfGhsjHBYWICwgIyYnKSopGR8tMC0oMCUoKSj/2wBDAQcHBwoIChMKChMoGhYaKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCj/wAARCAAgACADASIAAhEBAxEB/8QAHwAAAQUBAQEBAQEAAAAAAAAAAAECAwQFBgcICQoL/8QAtRAAAgEDAwIEAwUFBAQAAAF9AQIDAAQRBRIhMUEGE1FhByJxFDKBkaEII0KxwRVS0fAkM2JyggkKFhcYGRolJicoKSo0NTY3ODk6Q0RFRkdISUpTVFVWV1hZWmNkZWZnaGlqc3R1dnd4eXqDhIWGh4iJipKTlJWWl5iZmqKjpKWmp6ipqrKztLW2t7i5usLDxMXGx8jJytLT1NXW19jZ2uHi4+Tl5ufo6erx8vP09fb3+Pn6/8QAHwEAAwEBAQEBAQEBAQAAAAAAAAECAwQFBgcICQoL/8QAtREAAgECBAQDBAcFBAQAAQJ3AAECAxEEBSExBhJBUQdhcRMiMoEIFEKRobHBCSMzUvAVYnLRChYkNOEl8RcYGRomJygpKjU2Nzg5OkNERUZHSElKU1RVVldYWVpjZGVmZ2hpanN0dXZ3eHl6goOEhYaHiImKkpOUlZaXmJmaoqOkpaanqKmqsrO0tba3uLm6wsPExcbHyMnK0tPU1dbX2Nna4uPk5ebn6Onq8vP09fb3+Pn6/9oADAMBAAIRAxEAPwDo6KKK+rPjAooooAKKKKACiiigD//Z','base64');
const secretExif=Buffer.from('Exif\0\0synthetic-private-metadata');
const avatar=Buffer.concat([avatarBase.slice(0,2),Buffer.from([0xff,0xe1,0,secretExif.length+2]),secretExif,avatarBase.slice(2)]);
const pic={file_id:'fixture_photo_id',file_unique_id:'fixture_unique',width:32,height:32,file_size:avatar.length};
function setup({migration=true,enabled=true,avatars=true}={}){
 const local=new DatabaseSync(':memory:');local.exec(allFiles.filter(x=>migration||x!=='0041_telegram_receiver.sql').map(x=>readFileSync(new URL(x,dir),'utf8')).join('\n'));
 let hook=null;
 const db={prepare(q){const stmt=local.prepare(q);return {bind(...args){return {first:async()=>stmt.get(...args),all:async()=>({results:stmt.all(...args)}),run:async()=>{if(hook){const f=hook;if(f(q,local))hook=null;}return stmt.run(...args);}};}}}};
 return {local,env:{OWNER_KEY:owner,ENABLE_API_RECEIVER:'1',ENABLE_TELEGRAM_RECEIVER:enabled?'1':'0',ENABLE_TELEGRAM_AVATARS:avatars?'1':'0',TELEGRAM_RECEIVER_WORKER_ORIGIN:origin,TELEGRAM_RECEIVER_WEBHOOK_SECRET:webhook,TELEGRAM_RECEIVER_CHAT_IDS:chatId+','+secondId,TELEGRAM_RECEIVER_NOT_BEFORE:String(now()-300),TELEGRAM_BOT_TOKEN:botToken,DB:db,ASSETS:{fetch(){throw Error('Unexpected assets');}}},hook:f=>hook=f,close:()=>local.close()};
}
const ownerCall=(n,path,b,auth=owner)=>worker.fetch(new Request(origin+'/api/receiver/'+path,{method:b===undefined?'GET':'POST',headers:{Authorization:'Bearer '+auth,'Content-Type':'application/json'},body:b===undefined?undefined:JSON.stringify(b)}),n.env);
async function source(n,opts={}){
 const r=await ownerCall(n,'create',{name:'Telegram fixture',allowedKind:'message',blockedTerms:[],...opts});assert.equal(r.status,201,await r.clone().text());const d=await r.json();n.env.TELEGRAM_RECEIVER_SOURCE_ID=d.id;return d;
}
function update(i=1,opts={}){
 const id=opts.user??chatId;return {update_id:i,message:{message_id:i,date:opts.date??now(),from:{id,is_bot:false,first_name:'Fixture',last_name:'Sender',...opts.from},chat:{id:opts.chat??id,type:opts.type??'private'},text:opts.text??'Private synthetic message',...opts.message},...opts.update};
}
function ingress(n,u=update(),{secret=webhook,type='application/json',path='/ingress/telegram/v1',method='POST',ctx,raw}={}){
 const init={method,headers:{'content-type':type,'x-telegram-bot-api-secret-token':secret}};
 if(method==='POST')Object.assign(init,{body:raw??JSON.stringify(u)});
 return worker.fetch(new Request(origin+path,init),n.env,ctx);
}
const count=n=>n.local.prepare('SELECT count(*) n FROM receiver_events').get().n;
const avatarCount=n=>n.local.prepare('SELECT count(*) n FROM receiver_telegram_avatars').get().n;
const getFeed=async n=>{const r=await ownerCall(n,'feed');assert.equal(r.status,200,await r.clone().text());return r.json();};
async function mocked(reply,action){
 const saved=globalThis.fetch,calls=[];
 globalThis.fetch=async(url,init)=>{calls.push({url:String(url),init});return reply(String(url),init,calls.length);};
 try{await action(calls);}finally{globalThis.fetch=saved;}
}
function validReply(url){
 if(url.endsWith('/getUserProfilePhotos'))return Response.json({ok:true,result:{total_count:1,photos:[[pic]]}});
 if(url.endsWith('/getFile'))return Response.json({ok:true,result:{file_id:pic.file_id,file_unique_id:pic.file_unique_id,file_path:'photos/file_fixture.jpg',file_size:avatar.length}});
 if(url.endsWith('/photos/file_fixture.jpg'))return new Response(avatar,{headers:{'Content-Type':'image/jpeg','Content-Length':String(avatar.length)}});
 throw Error('unexpected mocked URL');
}
test('OFF without migration, wrong secret, missing config, bounded strict JSON; no outbound calls',async()=>{
 const n=setup({migration:false,enabled:false});try{await mocked(()=>{throw Error('network forbidden');},async calls=>{
  await source(n);
  assert.equal((await ingress(n)).status,404);n.env.ENABLE_TELEGRAM_RECEIVER='1';
  assert.equal((await ingress(n,update(),{secret:'x'.repeat(32)})).status,403);
  const correct=n.env.TELEGRAM_RECEIVER_CHAT_IDS;n.env.TELEGRAM_RECEIVER_CHAT_IDS='@all';assert.equal((await ingress(n)).status,503);n.env.TELEGRAM_RECEIVER_CHAT_IDS=correct;
  const saved=n.env.TELEGRAM_RECEIVER_NOT_BEFORE;delete n.env.TELEGRAM_RECEIVER_NOT_BEFORE;assert.equal((await ingress(n)).status,503);n.env.TELEGRAM_RECEIVER_NOT_BEFORE=saved;
  assert.equal((await ingress(n,update(),{path:'/ingress/telegram/v1?bad=1'})).status,404);
  assert.equal((await ingress(n,update(),{method:'GET'})).status,405);
  assert.equal((await ingress(n,update(),{type:'text/plain'})).status,415);
  assert.equal((await ingress(n,update(),{raw:'x'.repeat(17000)})).status,413);
  assert.equal((await ingress(n,update(),{raw:'{"update_id":1,"message":{"chat":{"id":1,"\\u0069d":2}}}'})).status,400);
  assert.equal((await ingress(n)).status,503);assert.equal(count(n),0);assert.equal(calls.length,0);
  assert.deepEqual((await getFeed(n)).events,[]); // missing adapter schema does not break generic owner's feed
 });}finally{n.close();}
});
test('only pinned private actual human sender and fresh direct new update; no broad/group/forward/old reads',async()=>{
 const n=setup();try{await mocked(()=>{throw Error('network forbidden');},async calls=>{
  await source(n);
  const deniedUpdates=[update(1,{type:'group'}),update(2,{type:'channel'}),update(3,{user:chatId+1}),update(4,{chat:secondId}),update(5,{from:{is_bot:true}}),update(6,{message:{forward_origin:{type:'user'}}}),update(7,{message:{sender_chat:{id:1}}}),update(8,{message:{business_connection_id:'fixture'}}),update(9,{date:now()-1000}),update(10,{date:now()+1000}),update(11,{text:'\u0000'}),{update_id:12,edited_message:update(12).message},{update_id:13,channel_post:update(13).message}];
  for(const u of deniedUpdates){const r=await ingress(n,u);assert.equal(r.status,200);assert.equal((await r.json()).ignored,true);}
  assert.equal(count(n),0);assert.equal(avatarCount(n),0);assert.equal(calls.length,0);
 });}finally{n.close();}
});
test('accepted text, atomic idempotency and conflict, owner-only opaque sender metadata, avatar OFF',async()=>{
 const n=setup({avatars:false});try{await mocked(()=>{throw Error('network forbidden');},async calls=>{
  const src=await source(n),u=update(1);
  const results=await Promise.all(Array.from({length:8},()=>ingress(n,u)));assert.ok(results.every(r=>r.status===200));assert.equal(count(n),1);
  assert.equal((await ingress(n,update(1,{text:'changed'}))).status,409);
  assert.equal((await ingress(n,update(2,{text:'x'.repeat(2100)}))).status,200);
  const feed=await getFeed(n);assert.equal(feed.events.length,2);assert.equal(feed.events[0].body.length,2000);assert.ok(feed.events[0].body.endsWith('…'));
  const first=feed.events.find(e=>e.body===u.message.text);assert.equal(first?.title,'Fixture Sender');assert.equal(first?.source_id,src.id);assert.match(first.telegram_sender_key,/^[a-f0-9]{64}$/);
  assert.ok(feed.events.every(e=>e.telegram_sender_key===first.telegram_sender_key));assert.equal(Object.hasOwn(feed,'telegramAvatars'),false);
  assert.ok(!JSON.stringify(feed).includes(String(chatId)));assert.ok(!JSON.stringify(feed).includes(botToken));
  assert.equal((await ownerCall(n,'feed',undefined,'wrong')).status,401);assert.equal(avatarCount(n),0);assert.equal(calls.length,0);
 });}finally{n.close();}
});
test('owner receiver filters/quotas/revoke and reserved source restriction; no profile lookup for discarded updates',async()=>{
 const n=setup({avatars:true});try{await mocked(()=>{throw Error('network forbidden');},async calls=>{
  const src=await source(n,{blockedTerms:['block']});
  assert.equal((await ingress(n,update(1,{text:'block this message'}))).status,200);
  const hidden=n.local.prepare('SELECT title,body,visible,telegram_sender_key FROM receiver_events').get();assert.deepEqual({...hidden},{title:null,body:null,visible:0,telegram_sender_key:null});
  for(let i=2;i<=60;i++)assert.equal((await ingress(n,update(i,{text:'block another'}))).status,200);
  assert.equal((await ingress(n,update(61))).status,429);assert.equal(count(n),60);assert.equal(calls.length,0);
  const body=JSON.stringify({v:1,kind:'message',text:'not Telegram'}),time=String(now()),id='a'.repeat(32),digest=createHash('sha256').update(body).digest('hex');
  const sig=createHmac('sha256',Buffer.from(src.secret,'hex')).update(['svyaz-api-receiver-v1','POST',origin,src.path,time,id,digest].join('\n')).digest('hex');
  const hmac=await worker.fetch(new Request(origin+src.path,{method:'POST',headers:{'Content-Type':'application/json','X-Svyaz-Time':time,'X-Svyaz-Event':id,'X-Svyaz-Signature':sig},body}),n.env);
  assert.equal(hmac.status,403);
  assert.equal((await ownerCall(n,'revoke',{id:src.id,confirm:true})).status,200);
  assert.equal((await ingress(n,update(62))).status,403);assert.equal(count(n),60);assert.equal(avatarCount(n),0);assert.equal(calls.length,0);
 });}finally{n.close();}
});
test('official exact profile methods and bounded local JPEG, EXIF stripped, cache, no raw ID/token/remote URL, no duplicate lookup',async()=>{
 const n=setup(),jobs=[],ctx={waitUntil:p=>jobs.push(p)};try{await mocked(validReply,async calls=>{
  await source(n);assert.equal((await ingress(n,update(1),{ctx})).status,200);assert.equal(count(n),1);await Promise.all(jobs.splice(0));
  assert.equal(calls.length,3);assert.deepEqual(calls.map(c=>c.url),['https://api.telegram.org/bot'+botToken+'/getUserProfilePhotos','https://api.telegram.org/bot'+botToken+'/getFile','https://api.telegram.org/file/bot'+botToken+'/photos/file_fixture.jpg']);
  assert.deepEqual(JSON.parse(calls[0].init.body),{user_id:chatId,limit:1});assert.deepEqual(JSON.parse(calls[1].init.body),{file_id:pic.file_id});assert.ok(calls.every(c=>c.init.redirect==='error'&&c.init.cache==='no-store'&&c.init.signal));assert.equal(avatarCount(n),1);
  assert.equal((await ingress(n,update(1))).status,200);assert.equal((await ingress(n,update(2))).status,200);assert.equal(calls.length,3);
  const feed=await getFeed(n),key=feed.events[0].telegram_sender_key,img=feed.telegramAvatars[key];assert.match(img,/^data:image\/jpeg;base64,\/9j\//);
  assert.ok(!Buffer.from(img.split(',')[1],'base64').includes(secretExif));assert.equal(Object.keys(feed.telegramAvatars).length,1);
  for(const forbidden of [String(chatId),botToken,'https://api.telegram.org','fixture_photo_id','photos/file_fixture.jpg'])assert.ok(!JSON.stringify(feed).includes(forbidden));
  assert.equal((await ownerCall(n,'feed',undefined,'bad')).status,401);
  n.env.ENABLE_TELEGRAM_AVATARS='0';const off=await getFeed(n);assert.equal(Object.hasOwn(off,'telegramAvatars'),false);assert.equal((await ingress(n,update(3))).status,200);assert.equal(calls.length,3);
 });}finally{n.close();}
});
test('profile failures/non-photo unsafe file path, wrong content type, malicious raster/limits -> text accepted and local fallback; negative cache',async()=>{
 const invalids=['missing','path','redirect','mime','badjpeg','mimeSize','fileSize','dim','truncated'];
 for(const kind of invalids){
  const n=setup();try{await mocked((url,init,i)=>{
   if(i===1){if(kind==='missing')return Response.json({ok:true,result:{total_count:0,photos:[]}});if(kind==='dim')return Response.json({ok:true,result:{photos:[[{...pic,width:99999}]]}});return validReply(url);}
   if(i===2){
    if(kind==='path')return Response.json({ok:true,result:{file_id:pic.file_id,file_path:'https://evil.invalid/secret.jpg'}});
    if(kind==='fileSize')return Response.json({ok:true,result:{file_id:pic.file_id,file_path:'photos/file_fixture.jpg',file_size:99999}});
    return validReply(url);
   }
   if(kind==='redirect')return new Response('',{status:302,headers:{Location:'https://evil.invalid/'}});
   if(kind==='mime')return new Response(avatar,{headers:{'Content-Type':'image/svg+xml'}});
   if(kind==='badjpeg')return new Response(Buffer.alloc(avatar.length,0),{headers:{'Content-Type':'image/jpeg'}});
   if(kind==='mimeSize')return new Response(avatar,{headers:{'Content-Type':'image/jpeg','Content-Length':'999999'}});
   if(kind==='truncated')return new Response(avatar.slice(0,-2),{headers:{'Content-Type':'image/jpeg'}});
   return validReply(url);
  },async calls=>{
   await source(n);assert.equal((await ingress(n,update(1))).status,200);assert.equal(count(n),1);
   const feed=await getFeed(n),key=feed.events[0].telegram_sender_key;assert.equal(feed.telegramAvatars?.[key],undefined,kind);
   const before=calls.length;assert.equal((await ingress(n,update(2))).status,200);assert.equal(calls.length,before,kind);
   assert.ok(calls.every(x=>new URL(x.url).hostname==='api.telegram.org'));
  });}finally{n.close();}
 }
});
test('clear/prune removes avatar and sender linkage while visible history retains thumbnail only within cache TTL',async()=>{
 const n=setup();try{await mocked(validReply,async calls=>{
  const sourceInfo=await source(n);await ingress(n,update(1));await ingress(n,update(2));
  n.local.prepare('UPDATE receiver_telegram_avatars SET expires_at=0').run();assert.deepEqual((await getFeed(n)).telegramAvatars,{});
  const clear=await ownerCall(n,'clear',{confirm:true,id:sourceInfo.id});assert.equal(clear.status,200);assert.equal(avatarCount(n),0);
  assert.equal(n.local.prepare('SELECT count(*) n FROM receiver_events WHERE telegram_sender_key IS NOT NULL').get().n,0);
  assert.equal((await ingress(n,update(1))).status,200);assert.equal(calls.length,3);assert.deepEqual((await getFeed(n)).events,[]);
  await ingress(n,update(3));assert.equal(avatarCount(n),1);await pruneReceiverEvents(n.env.DB,Date.now()+8*86400000);assert.equal(count(n),0);assert.equal(avatarCount(n),0);
 });}finally{n.close();}
});
test('clearing while asynchronous avatar lookup in flight prevents save; concurrent new messages share one claim',async()=>{
 const n=setup(),jobs=[],ctx={waitUntil:p=>jobs.push(p)};let release;const wait=new Promise(ok=>release=ok);
 try{await mocked(async(url,init,i)=>{if(i===1)await wait;return validReply(url);},async calls=>{
  const s=await source(n);const replies=await Promise.all([1,2,3,4].map(i=>ingress(n,update(i),{ctx})));assert.ok(replies.every(r=>r.status===200));
  assert.equal(count(n),4);assert.equal(calls.length,1);
  assert.equal((await ownerCall(n,'clear',{confirm:true,id:s.id})).status,200);release();await Promise.all(jobs);
  assert.equal(avatarCount(n),0);assert.equal((await getFeed(n)).events.length,0);assert.equal(calls.length,1); // no getFile/download after clear
 });}finally{release();n.close();}
});
test('Telegram UI uses same-origin data only, fallback on image failure, ordinary receiver headings unchanged',()=>{
 const app=readFileSync(new URL('../public/app.js',import.meta.url),'utf8'),start=app.indexOf('function receiverTelegramHeading('),end=app.indexOf('async function showReceiverFeed',start);assert.ok(start>0&&end>start);
 const calls=[];
 const node=(tag,_text,_class)=>({tag,children:[],setAttribute(){},append(...x){this.children.push(...x);},querySelector(s){return s==='img'?this.image:null;}});
 const valid=x=>typeof x==='string'&&/^data:image\/jpeg;base64,\/9j\//.test(x);
 const paint=(el,data,fallback)=>{calls.push({data,fallback});el.image=data?{}:null;el.text=fallback;};
 const render=new Function('node','avatarDataValid','avatarImage',app.slice(start,end)+'\nreturn receiverTelegramHeading;')(node,valid,paint);
 const original={text:'ordinary'},key='a'.repeat(64),good='data:image/jpeg;base64,/9j/AA==';
 assert.equal(render({},null,original),original);assert.equal(calls.length,0);
 const forced=render({telegram_sender_key:key,title:'Sender'},{[key]:'https://evil.invalid/secret.jpg'},original);assert.equal(calls.at(-1).data,null);assert.equal(forced.children[0].text,'S');
 const target=render({telegram_sender_key:key,title:'Sender'},{[key]:good},original);assert.equal(calls.at(-1).data,good);target.children[0].image.onerror();assert.equal(calls.at(-1).data,null);
 assert.match(app.slice(end,app.indexOf('async function showReceiverSummary',end)),/receiverTelegramHeading\(event,feed\.telegramAvatars,heading\)/);
});
test('owner source catalog only marks the dedicated source; OFF and UI do not expose Telegram credentials or IDs',async()=>{
 const n=setup({avatars:false});try{
  const first=await source(n),second=await source(n,{name:'Other source'});n.env.TELEGRAM_RECEIVER_SOURCE_ID=first.id;
  let r=await ownerCall(n,'sources');assert.equal(r.status,200);let data=await r.json();
  assert.equal(data.sources.find(s=>s.id===first.id)?.telegram,true);assert.equal(data.sources.find(s=>s.id===second.id)?.telegram,undefined);
  for(const secret of [webhook,botToken,String(chatId),String(secondId)])assert.ok(!JSON.stringify(data).includes(secret));
  n.env.ENABLE_TELEGRAM_RECEIVER='0';data=await (await ownerCall(n,'sources')).json();assert.ok(data.sources.every(s=>s.telegram===undefined));
  const app=readFileSync(new URL('../public/app.js',import.meta.url),'utf8');assert.match(app,/source\.telegram===true/);assert.match(app,/location\.origin\+'\/ingress\/telegram\/v1'/);
  assert.doesNotMatch(app,/TELEGRAM_BOT_TOKEN|TELEGRAM_RECEIVER_WEBHOOK_SECRET|TELEGRAM_RECEIVER_CHAT_IDS/);
 }finally{n.close();}
});
