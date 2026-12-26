// Owner-configured, inbound-only Bot API receiver. Never an ordinary chat, federation peer or AI source.
import {receiverEnabled,boundedBody,bodyError,receiverTelegramStore} from './receiver.js';
const PATH='/ingress/telegram/v1',API='https://api.telegram.org';
const encoder=new TextEncoder(),decoder=new TextDecoder('utf-8',{fatal:true,ignoreBOM:true});
const idOk=x=>typeof x==='string'&&/^[a-f0-9]{32}$/.test(x);
const keyOk=x=>typeof x==='string'&&x.length>=24&&x.length<=512&&x!=='REPLACE_WITH_YOUR_OWN_RANDOM_KEY';
const secretOk=x=>typeof x==='string'&&/^[A-Za-z0-9_-]{32,256}$/.test(x);
const tokenOk=x=>typeof x==='string'&&/^[1-9]\d{5,15}:[A-Za-z0-9_-]{20,100}$/.test(x);
const senderIdOk=x=>Number.isSafeInteger(x)&&x>0;
const object=x=>x&&typeof x==='object'&&!Array.isArray(x);
const workerOrigin=x=>{try{const u=new URL(x);return typeof x==='string'&&u.protocol==='https:'&&u.hostname.endsWith('.workers.dev')&&u.hostname.split('.').length>=4&&!u.username&&!u.password&&!u.port&&x===u.origin?x:null;}catch{return null;}};
const err=(json,status)=>json({error:'Telegram-приёмник недоступен'},status);
const ignored=json=>json({ok:true,ignored:true});
const hex=bytes=>Array.from(new Uint8Array(bytes),x=>x.toString(16).padStart(2,'0')).join('');
const sha=async x=>hex(await crypto.subtle.digest('SHA-256',encoder.encode(x)));
async function opaque(owner,purpose,source,id){
 const root=await crypto.subtle.importKey('raw',encoder.encode(owner),{name:'HMAC',hash:'SHA-256'},false,['sign']);
 return hex(await crypto.subtle.sign('HMAC',root,encoder.encode('svyaz-telegram-'+purpose+'-v1\n'+source+'\n'+id)));
}
async function sameSecret(actual,expected){
 if(!secretOk(actual)||!secretOk(expected))return false;
 const [a,b]=await Promise.all([crypto.subtle.digest('SHA-256',encoder.encode(actual)),crypto.subtle.digest('SHA-256',encoder.encode(expected))]);
 const x=new Uint8Array(a),y=new Uint8Array(b);let diff=0;for(let i=0;i<x.length;i++)diff|=x[i]^y[i];return diff===0;
}
function config(env,url,now){
 if(!receiverEnabled(env)||env.ENABLE_TELEGRAM_RECEIVER!=='1'||workerOrigin(env.TELEGRAM_RECEIVER_WORKER_ORIGIN)!==url.origin||!idOk(env.TELEGRAM_RECEIVER_SOURCE_ID)||!secretOk(env.TELEGRAM_RECEIVER_WEBHOOK_SECRET)||!keyOk(env.OWNER_KEY))return null;
 const raw=env.TELEGRAM_RECEIVER_CHAT_IDS;
 if(typeof raw!=='string'||raw.length>100)return null;
 const ids=raw.split(',');if(!ids.length||ids.length>5||new Set(ids).size!==ids.length||ids.some(x=>!/^[1-9]\d{0,15}$/.test(x)||!senderIdOk(Number(x))))return null;
 const since=env.TELEGRAM_RECEIVER_NOT_BEFORE;
 if(typeof since!=='string'||!/^\d{10}$/.test(since)||Number(since)>now+300)return null;
 return {source:env.TELEGRAM_RECEIVER_SOURCE_ID,secret:env.TELEGRAM_RECEIVER_WEBHOOK_SECRET,chatIds:new Set(ids),since:Number(since),avatars:env.ENABLE_TELEGRAM_AVATARS==='1'&&tokenOk(env.TELEGRAM_BOT_TOKEN)};
}
// JSON.parse accepts duplicate keys. Walk bounded lexical objects/arrays first, reject decoded duplicates,
// malformed escape tokens, excessive depth/token count; parse only once that succeeds.
function strictJSON(bytes){
 const text=decoder.decode(bytes);let i=0,count=0;
 const ws=()=>{while(i<text.length&&/[ \t\r\n]/.test(text[i]))i++;};
 function string(){
  const start=i;if(text[i++]!=='"')throw Error('string');
  for(;i<text.length;i++){
   if(text[i]==='\\'){i++;continue;}
   if(text[i]==='"'){i++;return JSON.parse(text.slice(start,i));}
  }
  throw Error('string');
 }
 function value(depth){
  if(depth>24||++count>4000)throw Error('bounds');ws();
  if(text[i]==='"'){string();return;}
  if(text[i]==='{'){
   i++;ws();const keys=new Set();if(text[i]==='}'){i++;return;}
   for(;;){ws();const key=string();if(keys.has(key))throw Error('duplicate');keys.add(key);ws();if(text[i++]!==':')throw Error('colon');value(depth+1);ws();
    if(text[i]==='}'){i++;return;}if(text[i++]!==',')throw Error('comma');}
  }
  if(text[i]==='['){
   i++;ws();if(text[i]===']'){i++;return;}
   for(;;){value(depth+1);ws();if(text[i]===']'){i++;return;}if(text[i++]!==',')throw Error('array');}
  }
  const m=/^(?:true|false|null|-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?)/.exec(text.slice(i));
  if(!m)throw Error('literal');i+=m[0].length;
 }
 value(0);ws();if(i!==text.length)throw Error('trailing');return JSON.parse(text);
}
function shortened(s,max,suffix=''){
 if(s.length<=max)return s;let cut=s.slice(0,max-suffix.length);if(/[\uD800-\uDBFF]$/.test(cut))cut=cut.slice(0,-1);return cut+suffix;
}
function displayName(user){
 const name=[user.first_name,user.last_name].filter(x=>typeof x==='string').map(x=>x.replace(/[\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/g,' ').trim()).filter(Boolean).join(' ');
 return shortened(name||'Telegram',120,'…');
}
function inbound(update,c,now){
 if(!object(update)||!Number.isSafeInteger(update.update_id)||update.update_id<0)return null;
 if(Object.keys(update).length!==2||!Object.hasOwn(update,'message'))return null;
 const m=update.message,u=m?.from,chat=m?.chat;
 if(!object(m)||!object(u)||!object(chat)||chat.type!=='private'||!senderIdOk(u.id)||u.is_bot!==false||chat.id!==u.id||!c.chatIds.has(String(chat.id)))return null;
 if(['forward_origin','forward_from','forward_from_chat','forward_date','forward_sender_name','sender_chat','business_connection_id','sender_business_bot','is_automatic_forward'].some(k=>Object.hasOwn(m,k)))return null;
 if(!Number.isSafeInteger(m.message_id)||m.message_id<=0||!Number.isSafeInteger(m.date)||m.date<c.since||m.date<now-86400||m.date>now+300)return null;
 // Import only text or a caption; never the media, forwarded author or other Telegram metadata.
 const raw=typeof m.text==='string'?m.text:typeof m.caption==='string'?m.caption:null;
 if(!raw||!raw.trim()||/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(raw))return null;
 return {updateId:update.update_id,userId:u.id,messageId:m.message_id,date:m.date,title:displayName(u),body:shortened(raw,2000,'…'),fullText:raw};
}
// Telegram image blobs are intentionally smaller than ordinary Telegram files and match the existing
// local JPEG avatar format. Accept only bounded baseline JPEG, remove APPn/COM (including EXIF).
const MAX_PHOTO_BYTES=13000,MAX_API_BYTES=32*1024,MAX_EDGE=512,CACHE_MAX=20,NEGATIVE_MS=6*3600000,PHOTO_MS=24*3600000;
function cleanJpeg(bytes,width,height){
 if(!(bytes instanceof Uint8Array)||bytes.length<30||bytes.length>MAX_PHOTO_BYTES||bytes[0]!==0xff||bytes[1]!==0xd8)return null;
 let i=2,frame=false,components=0,dqt=false,dht=false;const pieces=[bytes.slice(0,2)];
 while(i<bytes.length-2){
  const start=i;if(bytes[i++]!==0xff)return null;while(bytes[i]===0xff)i++;
  const marker=bytes[i++];if(marker===undefined||marker===0||marker===0xd9||i+2>bytes.length)return null;
  const len=(bytes[i]<<8)|bytes[i+1],end=i+len;if(len<2||end>bytes.length)return null;
  if(marker===0xc0){
   if(frame||len<11||bytes[i+2]!==8)return null;
   const h=(bytes[i+3]<<8)|bytes[i+4],w=(bytes[i+5]<<8)|bytes[i+6],n=bytes[i+7];
   if((n!==1&&n!==3)||len!==8+3*n||w!==width||h!==height||w<16||h<16||w>MAX_EDGE||h>MAX_EDGE)return null;frame=true;components=n;
  }else if(marker===0xdb){
   let p=i+2;while(p<end){const table=bytes[p++];if((table>>4)>1||(table&15)>3)return null;p+=(table>>4)?128:64;}if(p!==end||len<67)return null;dqt=true;
  }else if(marker===0xc4){
   let p=i+2;while(p<end){if(p+17>end)return null;const table=bytes[p++];if((table>>4)>1||(table&15)>3)return null;let symbols=0;for(let j=0;j<16;j++)symbols+=bytes[p++];if(!symbols||symbols>256||p+symbols>end)return null;p+=symbols;}if(p!==end||len<20)return null;dht=true;
  }
  else if(marker===0xdd){if(len!==4)return null;}
  else if(marker===0xda){
   if(!frame||!dqt||!dht||len!==6+2*components||bytes[i+2]!==components||bytes[end-3]!==0||bytes[end-2]!==63||bytes[end-1]!==0)return null;
   let pos=end,scanBytes=0;
   while(pos<bytes.length){
    if(bytes[pos++]!==0xff){scanBytes++;continue;}
    while(bytes[pos]===0xff)pos++;
    const v=bytes[pos++];if(v===0x00){scanBytes++;continue;}if(v>=0xd0&&v<=0xd7)continue;
    if(v!==0xd9||pos!==bytes.length||!scanBytes)return null;
    pieces.push(bytes.slice(start,pos));const total=pieces.reduce((n,x)=>n+x.length,0);const out=new Uint8Array(total);let offset=0;
    for(const p of pieces){out.set(p,offset);offset+=p.length;}return out;
   }
   return null;
  }else if(!((marker>=0xe0&&marker<=0xef)||marker===0xfe))return null;
  // APP and comment markers are stripped, not returned as opaque metadata.
  if(!((marker>=0xe0&&marker<=0xef)||marker===0xfe))pieces.push(bytes.slice(start,end));
  i=end;
 }
 return null;
}
async function boundedResponse(r,limit){
 if(!r.ok||!r.body){if(r.body)try{await r.body.cancel();}catch{}return null;}
 const length=r.headers.get('content-length');if(length!==null&&(!/^\d{1,10}$/.test(length)||Number(length)>limit)){await r.body.cancel().catch(()=>{});return null;}
 const reader=r.body.getReader();let size=0;const parts=[];let timer;
 const timeout=new Promise((_,reject)=>{timer=setTimeout(()=>{void reader.cancel().catch(()=>{});reject(Error('timeout'));},4500);});
 try{
  while(true){const {done,value}=await Promise.race([reader.read(),timeout]);if(done)break;size+=value.byteLength;if(size>limit){void reader.cancel().catch(()=>{});return null;}parts.push(value);}
  if(!size||length!==null&&Number(length)!==size)return null;
  const all=new Uint8Array(size);let at=0;for(const part of parts){all.set(part,at);at+=part.length;}return all;
 }finally{clearTimeout(timer);try{reader.releaseLock();}catch{}}
}
async function telegramMethod(token,method,body){
 if(!tokenOk(token)||!['getUserProfilePhotos','getFile'].includes(method))return null;
 const res=await fetch(API+'/bot'+token+'/'+method,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body),redirect:'error',cache:'no-store',signal:AbortSignal.timeout(4500)});
 if(!/^application\/json(?:;|$)/i.test(res.headers.get('content-type')||'')){if(res.body)await res.body.cancel().catch(()=>{});return null;}
 const bytes=await boundedResponse(res,MAX_API_BYTES);if(!bytes)return null;
 const result=strictJSON(bytes);return result?.ok===true?result.result:null;
}
const photoSizeOk=size=>object(size)&&typeof size.file_id==='string'&&/^[A-Za-z0-9_-]{1,256}$/.test(size.file_id)&&Number.isSafeInteger(size.width)&&Number.isSafeInteger(size.height)&&size.width>=16&&size.height>=16&&size.width<=MAX_EDGE&&size.height<=MAX_EDGE&&(size.file_size===undefined||Number.isSafeInteger(size.file_size)&&size.file_size>0&&size.file_size<=MAX_PHOTO_BYTES);
function asData(bytes){let s='';for(const b of bytes)s+=String.fromCharCode(b);const data='data:image/jpeg;base64,'+btoa(s);return data.length<=18000?data:null;}
async function profileAvatar(token,userId,stillAuthorized){
 if(!await stillAuthorized())return null;
 const photos=await telegramMethod(token,'getUserProfilePhotos',{user_id:userId,limit:1});
 if(!object(photos)||!Array.isArray(photos.photos)||photos.photos.length!==1||!Array.isArray(photos.photos[0])||photos.photos[0].length>4)return null;
 const chosen=photos.photos[0].filter(photoSizeOk).sort((a,b)=>a.width*a.height-b.width*b.height)[0];if(!chosen||!await stillAuthorized())return null;
 const file=await telegramMethod(token,'getFile',{file_id:chosen.file_id});
 if(!object(file)||file.file_id!==chosen.file_id||typeof file.file_path!=='string'||!/^photos\/[A-Za-z0-9_-]{1,120}\.jpe?g$/.test(file.file_path)||(file.file_size!==undefined&&(!Number.isSafeInteger(file.file_size)||file.file_size<=0||file.file_size>MAX_PHOTO_BYTES)))return null;
 if(!await stillAuthorized())return null;
 // Construct the only allowed file URL from validated relative path. A redirect cannot leak token.
 const r=await fetch(API+'/file/bot'+token+'/'+file.file_path,{method:'GET',redirect:'error',cache:'no-store',signal:AbortSignal.timeout(4500)});
 if(!/^(?:image\/jpeg|application\/octet-stream)(?:;|$)/i.test(r.headers.get('content-type')||'')){if(r.body)await r.body.cancel().catch(()=>{});return null;}
 const raw=await boundedResponse(r,MAX_PHOTO_BYTES);if(!raw)return null;
 if(file.file_size!==undefined&&file.file_size!==raw.length)return null;
 const jpeg=cleanJpeg(raw,chosen.width,chosen.height);return jpeg?asData(jpeg):null;
}
const run=(db,q,...args)=>db.prepare(q).bind(...args).run();
const changes=r=>r?.meta?.changes??r?.changes??0;
async function cacheAvatar(env,source,eventId,senderKey,userId){
 try{
  // The D1 claim is atomic; a failed fetch is negatively cached. Only an already saved still-visible
  // event with current source generation/revision can permit a fetch. No raw Telegram ID is stored.
  const now=Date.now(),db=env.DB,token=env.TELEGRAM_BOT_TOKEN;if(!tokenOk(token)||env.ENABLE_TELEGRAM_AVATARS!=='1'||env.ENABLE_TELEGRAM_RECEIVER!=='1')return;
  const claim=await run(db,
   "INSERT INTO receiver_telegram_avatars(source_id,sender_key,claimed_at,next_fetch_at,expires_at,data_url) "+
   "SELECT ?,?,?,?,0,NULL WHERE EXISTS(SELECT 1 FROM receiver_events e JOIN receiver_sources s ON s.id=e.source_id WHERE e.source_id=? AND e.event_id=? AND e.visible=1 AND e.telegram_sender_key=? AND s.active=1 AND s.generation=? AND s.revision=?) "+
   "AND ((SELECT count(*) FROM receiver_telegram_avatars)<? OR EXISTS(SELECT 1 FROM receiver_telegram_avatars WHERE source_id=? AND sender_key=?)) "+
   "ON CONFLICT(source_id,sender_key) DO UPDATE SET claimed_at=excluded.claimed_at,next_fetch_at=excluded.next_fetch_at,expires_at=0,data_url=NULL WHERE receiver_telegram_avatars.next_fetch_at<=excluded.claimed_at",
   source.id,senderKey,now,now+NEGATIVE_MS,source.id,eventId,senderKey,source.generation,source.revision,CACHE_MAX,source.id,senderKey);
  if(!changes(claim))return;
  const stillAuthorized=async()=>!!await db.prepare(
   "SELECT 1 ok FROM receiver_telegram_avatars a JOIN receiver_events e ON e.source_id=a.source_id AND e.telegram_sender_key=a.sender_key JOIN receiver_sources s ON s.id=a.source_id WHERE a.source_id=? AND a.sender_key=? AND a.claimed_at=? AND e.event_id=? AND e.visible=1 AND s.active=1 AND s.generation=? AND s.revision=?"
  ).bind(source.id,senderKey,now,eventId,source.generation,source.revision).first();
  let data=null;try{data=await profileAvatar(token,userId,stillAuthorized);}catch{}
  const expiry=data?Date.now()+PHOTO_MS:0,next=data?expiry:now+NEGATIVE_MS;
  await run(db,
   "UPDATE receiver_telegram_avatars SET data_url=?,expires_at=?,next_fetch_at=? WHERE source_id=? AND sender_key=? AND claimed_at=? "+
   "AND EXISTS(SELECT 1 FROM receiver_events e JOIN receiver_sources s ON s.id=e.source_id WHERE e.source_id=? AND e.event_id=? AND e.visible=1 AND e.telegram_sender_key=? AND s.active=1 AND s.generation=? AND s.revision=?)",
   data,expiry,next,source.id,senderKey,now,source.id,eventId,senderKey,source.generation,source.revision);
 }catch{} // Telegram/API errors and secrets are never logged or surfaced to the client.
}
export async function telegramReceiverIngress(req,env,url,json,ctx){
 if(!receiverEnabled(env)||env.ENABLE_TELEGRAM_RECEIVER!=='1'||url.pathname!==PATH||url.search)return err(json,404);
 if(req.method!=='POST')return err(json,405);
 try{
  const now=Math.floor(Date.now()/1000),c=config(env,url,now);if(!c)return err(json,503);
  if(!await sameSecret(req.headers.get('x-telegram-bot-api-secret-token')||'',c.secret))return err(json,403);
  let raw;try{raw=await boundedBody(req);}catch(e){return bodyError(json,e);}
  let update;try{update=strictJSON(raw);}catch{return err(json,400);}
  const message=inbound(update,c,now);if(!message)return ignored(json); // drain unauthorized and unsupported updates without storing/looking up anything
  const senderKey=await opaque(env.OWNER_KEY,'sender',c.source,message.userId),eventId=(await opaque(env.OWNER_KEY,'update',c.source,message.updateId)).slice(0,32);
  const digest=await sha(JSON.stringify([message.updateId,message.userId,message.messageId,message.date,message.title,message.fullText]));
  const stored=await receiverTelegramStore(env,c.source,eventId,digest,message,senderKey,json);
  if(stored.accepted&&c.avatars){
   const task=cacheAvatar(env,stored.source,eventId,senderKey,message.userId);
   if(ctx?.waitUntil){try{ctx.waitUntil(task);}catch{}}else await task;
  }
  // Telegram wants acknowledgement of successful update receipt, not the receiver's 202 semantics.
  return stored.response.ok?json({ok:true}):stored.response;
 }catch{return err(json,503);}
}
