// Optional inbound-only inbox. No outbound fetch, personal contact, AI, push or federation dependency.
// Telegram has a separately gated adapter; its authenticated events reuse this atomic storage path.
const encoder=new TextEncoder(), decoder=new TextDecoder('utf-8',{fatal:true,ignoreBOM:true});
export const RECEIVER_LIMITS=Object.freeze({maxSources:10,bodyBytes:16*1024,sourceHour:60,sourceDay:200,totalDay:500,totalRows:2000,retentionMs:7*86400000,skewSeconds:300});
export const receiverEnabled=env=>env.ENABLE_API_RECEIVER==='1';
const hex=b=>Array.from(new Uint8Array(b),v=>v.toString(16).padStart(2,'0')).join('');
const unhex=s=>Uint8Array.from(s.match(/../g),v=>parseInt(v,16));
const randomHex=n=>hex(crypto.getRandomValues(new Uint8Array(n)));
const idOk=x=>typeof x==='string'&&/^[a-f0-9]{32}$/.test(x);
const keyOk=x=>typeof x==='string'&&x.length>=24&&x.length<=512&&x!=='REPLACE_WITH_YOUR_OWN_RANDOM_KEY';
const first=(db,q,...args)=>db.prepare(q).bind(...args).first();
const rows=async(db,q,...args)=>(await db.prepare(q).bind(...args).all()).results;
const run=(db,q,...args)=>db.prepare(q).bind(...args).run();
const changes=r=>r?.meta?.changes??r?.changes??0;
const err=(json,status,code,message)=>json({error:message,code},status);
const missing=json=>err(json,404,'receiver_not_found','Приёмник недоступен');
const denied=json=>err(json,403,'receiver_denied','Источник или подпись не подтверждены');
const bad=json=>err(json,400,'receiver_invalid','Некорректный запрос приёмника');
const unavailable=json=>err(json,503,'receiver_unavailable','Приёмник временно недоступен');
const object=x=>x&&typeof x==='object'&&!Array.isArray(x);
const exact=(x,required,optional=[])=>object(x)&&required.every(k=>Object.hasOwn(x,k))&&Object.keys(x).every(k=>required.includes(k)||optional.includes(k));
const allowedKind=x=>x==='both'||x==='message'||x==='notification';
const categoryOk=x=>['device','service','subscription'].includes(x);
const modeOk=x=>['quiet','priority','digest','muted'].includes(x);
const priorityOk=x=>x==='normal'||x==='urgent';
const cleanText=(x,max,empty=false)=>typeof x==='string'&&x.length<=max&&(empty||x.trim().length>0)&&!/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(x);
const fold=s=>s.normalize('NFKC').toLowerCase();
function filters(value){
 if(!Array.isArray(value)||value.length>10||!value.every(x=>cleanText(x,40)&&x.trim().length>0))return null;
 const normalized=[...new Set(value.map(x=>fold(x.trim())))];return normalized.every(x=>cleanText(x,40))?normalized:null;
}
function sourceFilters(row){try{return filters(JSON.parse(row.blocked_terms));}catch{return null;}}
function sourcePriorityTerms(row){try{return filters(JSON.parse(row.priority_terms));}catch{return null;}}
function validEvent(value){
 if(!exact(value,['v','kind','text'],['title'])||value.v!==1||!['message','notification'].includes(value.kind)||!cleanText(value.text,2000))return null;
 if(Object.hasOwn(value,'title')&&!cleanText(value.title,120,true))return null;
 return {kind:value.kind,title:value.title??'',body:value.text};
}
class ReceiverBodyError extends Error{constructor(status){super('receiver body');this.status=status;}}
export async function boundedBody(req){
 const type=req.headers.get('content-type')||'';
 if(!/^application\/json(?:\s*;\s*charset\s*=\s*utf-8)?$/i.test(type.trim())||(req.headers.has('content-encoding')&&req.headers.get('content-encoding')!=='identity'))throw new ReceiverBodyError(415);
 const length=req.headers.get('content-length');
 if(length!==null&&(!/^\d{1,10}$/.test(length)||Number(length)>RECEIVER_LIMITS.bodyBytes))throw new ReceiverBodyError(413);
 const reader=req.body?.getReader();if(!reader)throw new ReceiverBodyError(400);
 let size=0,parts=[],timer,expired=false;
 const deadline=new Promise((_,reject)=>{timer=setTimeout(()=>{expired=true;void reader.cancel().catch(()=>{});reject(new ReceiverBodyError(408));},5000);});
 try{
  for(;;){const {done,value}=await Promise.race([reader.read(),deadline]);if(expired)throw new ReceiverBodyError(408);if(done)break;
   size+=value.byteLength;if(size>RECEIVER_LIMITS.bodyBytes){void reader.cancel().catch(()=>{});throw new ReceiverBodyError(413);}parts.push(value);
  }
  if(!size||(length!==null&&Number(length)!==size))throw new ReceiverBodyError(400);
  const out=new Uint8Array(size);let offset=0;for(const part of parts){out.set(part,offset);offset+=part.byteLength;}return out;
 }finally{clearTimeout(timer);try{reader.releaseLock();}catch{}}
}
export function bodyError(json,e){
 if(e instanceof ReceiverBodyError){
  const status=e.status;return err(json,status,'receiver_body',status===413?'Событие больше 16 КиБ':status===415?'Нужен JSON UTF-8 без сжатия':status===408?'Время чтения запроса истекло':'Некорректный JSON');
 }
 return bad(json);
}
const parse=bytes=>JSON.parse(decoder.decode(bytes));
// JSON.parse alone silently accepts duplicate object keys. Ingress has a flat schema,
// so explicitly check the top-level lexical keys (also after JSON escape decoding).
function parseEvent(bytes){
 const text=decoder.decode(bytes),parsed=JSON.parse(text),event=validEvent(parsed);
 if(!event)return null;
 let i=0;const seen=new Set(),space=()=>{while(i<text.length&&/[ \r\n\t]/.test(text[i]))i++;};
 function stringToken(){
  if(text[i]!=='"')return null;const start=i++;
  for(;i<text.length;i++){if(text[i]==='\\'){i++;continue;}if(text[i]==='"'){i++;return text.slice(start,i);}}
  return null;
 }
 space();if(text[i++]!=='{')return null;space();
 for(;;){
  const token=stringToken();if(token===null)return null;const key=JSON.parse(token);
  if(seen.has(key))return null;seen.add(key);space();if(text[i++]!==':')return null;space();
  if(text[i]==='"'){if(stringToken()===null)return null;}else{while(i<text.length&&text[i]!==','&&text[i]!=='}')i++;}
  space();if(text[i]==='}'){i++;break;}if(text[i++]!==',')return null;space();
 }
 space();return i===text.length&&seen.size===Object.keys(parsed).length?event:null;
}

// Per-source domain separated secret. The random generation stays on the server, never returned.
// OWNER_KEY must be high-entropy, as it is for the personal server itself. No plaintext secret in D1.
async function sourceSecret(owner,source,generation){
 const root=await crypto.subtle.importKey('raw',encoder.encode(owner),{name:'HMAC',hash:'SHA-256'},false,['sign']);
 return new Uint8Array(await crypto.subtle.sign('HMAC',root,encoder.encode('svyaz-api-receiver-key-v1\n'+source+'\n'+generation)));
}
// Key receipt hashes separately from transport signatures; clearing a short known message
// does not leave an unkeyed plaintext fingerprint in D1. Stable across source rotations.
async function receiptDigest(owner,source,digest){
 const root=await crypto.subtle.importKey('raw',encoder.encode(owner),{name:'HMAC',hash:'SHA-256'},false,['sign']);
 return hex(await crypto.subtle.sign('HMAC',root,encoder.encode('svyaz-api-receiver-receipt-v1\n'+source+'\n'+digest)));
}
async function signatureValid(owner,row,origin,path,time,eventId,digest,signature){
 const secret=await sourceSecret(owner,row.id,row.generation);
 const key=await crypto.subtle.importKey('raw',secret,{name:'HMAC',hash:'SHA-256'},false,['verify']);
 const canonical='svyaz-api-receiver-v1\nPOST\n'+origin+'\n'+path+'\n'+time+'\n'+eventId+'\n'+digest;
 return crypto.subtle.verify('HMAC',key,unhex(signature),encoder.encode(canonical));
}
const timestampOk=(time,now)=>/^\d{10}$/.test(time)&&Math.abs(Number(time)-Math.floor(now/1000))<=RECEIVER_LIMITS.skewSeconds;
export async function pruneReceiverEvents(db,now=Date.now()){
 return run(db,'DELETE FROM receiver_events WHERE received_at<?',now-RECEIVER_LIMITS.retentionMs);
}
function rowPublic(r){
 return {id:r.id,name:r.name,active:!!r.active,allowedKind:r.allowed_kind,blockedTerms:sourceFilters(r)||[],category:r.category,deliveryMode:r.delivery_mode,priorityTerms:sourcePriorityTerms(r)||[],filteredCount:Number(r.filtered_count)||0,unreadCount:Number(r.unread_count)||0,urgentCount:Number(r.urgent_count)||0,lastReceived:Number(r.last_received)||0,created:r.created,changed:r.changed};
}
async function currentReceipt(db,source,eventId,generation){
 return first(db,'SELECT e.digest,e.outcome FROM receiver_events e JOIN receiver_sources s ON s.id=e.source_id WHERE e.source_id=? AND e.event_id=? AND s.active=1 AND s.generation=?',source,eventId,generation);
}
function receipt(json,r,digest){
 return r.digest===digest?json({ok:true,duplicate:true}):err(json,409,'receiver_event_conflict','Повтор с другим содержимым');
}
export async function receiverIngress(req,env,url,json){
 if(!receiverEnabled(env))return missing(json);
 const m=url.pathname.match(/^\/ingress\/v1\/([a-f0-9]{32})$/);
 if(!m||url.search)return missing(json);
 if(req.method!=='POST')return err(json,405,'receiver_method','Только POST');
 if(!keyOk(env.OWNER_KEY))return unavailable(json);
 const source=m[1],time=req.headers.get('x-svyaz-time')||'',eventId=req.headers.get('x-svyaz-event')||'',sign=req.headers.get('x-svyaz-signature')||'';
 // A dedicated, enabled Telegram source cannot mix in generic HMAC events.
 if(env.ENABLE_TELEGRAM_RECEIVER==='1'&&env.TELEGRAM_RECEIVER_SOURCE_ID===source)return denied(json);
 if(!timestampOk(time,Date.now())||!idOk(eventId)||!/^[a-f0-9]{64}$/.test(sign))return denied(json);
 const db=env.DB;
 try{
  const row=await first(db,'SELECT * FROM receiver_sources WHERE id=? AND active=1',source);if(!row)return denied(json);
  let raw;try{raw=await boundedBody(req);}catch(e){return bodyError(json,e);}
  const digest=hex(await crypto.subtle.digest('SHA-256',raw));
  if(!timestampOk(time,Date.now())||!await signatureValid(env.OWNER_KEY,row,url.origin,url.pathname,time,eventId,digest,sign))return denied(json);
  let event;try{event=parseEvent(raw);}catch{}if(!event)return bad(json);
  const storedDigest=await receiptDigest(env.OWNER_KEY,source,digest);
  return (await storeVerifiedEvent(db,row,event,eventId,storedDigest,json)).response;
 }catch{return unavailable(json);}
}
// A verified transport only invokes this after authenticating a current receiver source.
// This preserves the existing quotas, generation/revision check, filters, tombstones and read semantics.
async function storeVerifiedEvent(db,row,event,eventId,storedDigest,json,senderKey=null){
 const source=row.id;
 const result=(response,accepted=false)=>({response,accepted,source:accepted?{id:source,generation:row.generation,revision:row.revision}:null});
 const old=await currentReceipt(db,source,eventId,row.generation);if(old)return result(receipt(json,old,storedDigest));
 const blocked=sourceFilters(row),terms=sourcePriorityTerms(row);if(!blocked||!terms||!allowedKind(row.allowed_kind)||!categoryOk(row.category)||!modeOk(row.delivery_mode))return result(unavailable(json));
 const searchable=fold(event.title+'\n'+event.body);
 const filtered=(row.allowed_kind!=='both'&&row.allowed_kind!==event.kind)||blocked.some(term=>searchable.includes(term));
 const priority=!filtered&&terms.some(term=>searchable.includes(term))?'urgent':'normal';
 const now=Date.now();await pruneReceiverEvents(db,now);
 const telegram=senderKey!==null;
 // The extra opaque sender column is exclusively for the internal Telegram adapter. The
 // regular HMAC writer uses its original schema even when the new migration is absent.
 const inserted=await run(db,`INSERT OR IGNORE INTO receiver_events
  (source_id,event_id,digest,kind,title,body,outcome,visible,received_at,priority${telegram?',telegram_sender_key':''})
  SELECT id,?,?,?,?,?,?,?,?,?${telegram?',?':''} FROM receiver_sources
  WHERE id=? AND active=1 AND generation=? AND revision=?
  AND (SELECT count(*) FROM receiver_events WHERE source_id=? AND received_at>=?)<?
  AND (SELECT count(*) FROM receiver_events WHERE source_id=? AND received_at>=?)<?
  AND (SELECT count(*) FROM receiver_events WHERE received_at>=?)<?
  AND (SELECT count(*) FROM receiver_events)<?`,
  eventId,storedDigest,event.kind,filtered?null:event.title,filtered?null:event.body,filtered?'filtered':'accepted',filtered?0:1,now,priority,
  ...(telegram?[filtered?null:senderKey]:[]),
  source,row.generation,row.revision,source,now-3600000,RECEIVER_LIMITS.sourceHour,source,now-86400000,RECEIVER_LIMITS.sourceDay,now-86400000,RECEIVER_LIMITS.totalDay,RECEIVER_LIMITS.totalRows);
 if(changes(inserted))return result(json({ok:true,duplicate:false},202),!filtered);
 const replay=await currentReceipt(db,source,eventId,row.generation);if(replay)return result(receipt(json,replay,storedDigest));
 const current=await first(db,'SELECT generation,revision,active FROM receiver_sources WHERE id=?',source);
 if(!current?.active||current.generation!==row.generation)return result(denied(json));
 if(current.revision!==row.revision)return result(err(json,409,'receiver_source_changed','Настройки источника изменились. Повтори это событие.'));
 return result(err(json,429,'receiver_limit','Лимит событий приёмника'));
}
// Internal adapter entry only. No HTTP route accepts these parameters or arbitrary metadata.
export async function receiverTelegramStore(env,source,eventId,digest,event,senderKey,json){
 const failed=response=>({response,accepted:false,source:null});
 if(!receiverEnabled(env)||env.ENABLE_TELEGRAM_RECEIVER!=='1'||env.TELEGRAM_RECEIVER_SOURCE_ID!==source)return failed(missing(json));
 if(!keyOk(env.OWNER_KEY))return failed(unavailable(json));
 if(!idOk(source)||!idOk(eventId)||typeof digest!=='string'||!/^[a-f0-9]{64}$/.test(digest)||typeof senderKey!=='string'||!/^[a-f0-9]{64}$/.test(senderKey))return failed(bad(json));
 const parsed=validEvent({v:1,kind:'message',title:event?.title,text:event?.body});if(!parsed)return failed(bad(json));
 try{
  const db=env.DB,row=await first(db,'SELECT * FROM receiver_sources WHERE id=? AND active=1',source);if(!row)return failed(denied(json));
  return await storeVerifiedEvent(db,row,parsed,eventId,await receiptDigest(env.OWNER_KEY,source,digest),json,senderKey);
 }catch{return failed(unavailable(json));}
}
export async function receiverOwner(req,env,url,json){
 if(!receiverEnabled(env))return missing(json);
 const db=env.DB,op=url.pathname.slice('/api/receiver/'.length);
 try{
  if(req.method==='GET'&&op==='sources'&&!url.search){
   const cutoff=Date.now()-RECEIVER_LIMITS.retentionMs;
   const sources=await rows(db,`SELECT s.*,
    (SELECT count(*) FROM receiver_events e WHERE e.source_id=s.id AND e.outcome='filtered' AND e.received_at>=?) AS filtered_count,
    (SELECT MAX(e.received_at) FROM receiver_events e WHERE e.source_id=s.id AND e.visible=1 AND e.received_at>=?) AS last_received,
    (SELECT count(*) FROM receiver_events e WHERE e.source_id=s.id AND e.visible=1 AND e.read_at IS NULL AND e.received_at>=?) AS unread_count,
    (SELECT count(*) FROM receiver_events e WHERE e.source_id=s.id AND e.visible=1 AND e.read_at IS NULL AND e.priority='urgent' AND e.received_at>=?) AS urgent_count
    FROM receiver_sources s ORDER BY s.created DESC,s.id`,cutoff,cutoff,cutoff,cutoff);return json({sources:sources.map(s=>({...rowPublic(s),...(env.ENABLE_TELEGRAM_RECEIVER==='1'&&env.TELEGRAM_RECEIVER_SOURCE_ID===s.id?{telegram:true}:{})})),limits:RECEIVER_LIMITS});
  }
  if(req.method==='GET'&&op==='feed'){
   const q=url.searchParams,source=q.get('source'),category=q.get('category'),kind=q.get('kind'),priority=q.get('priority'),unread=q.get('unread'),mode=q.get('mode');
   const keys=['source','category','kind','priority','unread','mode'];
   if([...q.keys()].some(k=>!keys.includes(k)||q.getAll(k).length!==1)||(source!==null&&!idOk(source))||(category!==null&&!categoryOk(category))||(kind!==null&&!['message','notification'].includes(kind))||(priority!==null&&!priorityOk(priority))||(unread!==null&&unread!=='1')||(mode!==null&&!modeOk(mode)))return bad(json);
   const clauses=['e.visible=1','e.received_at>=?'],args=[Date.now()-RECEIVER_LIMITS.retentionMs];
   for(const [value,clause] of [[source,'e.source_id=?'],[category,'s.category=?'],[kind,'e.kind=?'],[priority,'e.priority=?'],[mode,'s.delivery_mode=?']])if(value!==null){clauses.push(clause);args.push(value);}
   if(unread==='1')clauses.push('e.read_at IS NULL');
   const query=extra=>`SELECT e.source_id,e.event_id,e.kind,e.title,e.body,e.received_at,e.priority,e.read_at,
    s.name AS source_name,s.category,s.delivery_mode AS delivery_mode${extra}
    FROM receiver_events e JOIN receiver_sources s ON s.id=e.source_id
    WHERE ${clauses.join(' AND ')}
    ORDER BY e.received_at DESC,e.source_id,e.event_id LIMIT 100`;
   let events,telegramAvatars;
   // Feature OFF never touches Telegram schema. If an enabled adapter's migration is missing,
   // ordinary API data stays available; only adapter metadata is omitted.
   const telegramSource=env.ENABLE_TELEGRAM_RECEIVER==='1'&&idOk(env.TELEGRAM_RECEIVER_SOURCE_ID)?env.TELEGRAM_RECEIVER_SOURCE_ID:null;
   if(telegramSource){
    try{
     events=await rows(db,query(',CASE WHEN e.source_id=? THEN e.telegram_sender_key ELSE NULL END AS telegram_sender_key'),telegramSource,...args);
     const senderKeys=[...new Set(events.map(e=>e.telegram_sender_key).filter(x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x)))].slice(0,20);
     for(const e of events)if(!senderKeys.includes(e.telegram_sender_key))delete e.telegram_sender_key;
     if(env.ENABLE_TELEGRAM_AVATARS==='1'&&senderKeys.length){
      const avatars=await rows(db,`SELECT sender_key,data_url FROM receiver_telegram_avatars WHERE source_id=? AND expires_at>? AND sender_key IN (${senderKeys.map(()=>'?').join(',')})`,telegramSource,Date.now(),...senderKeys);
      telegramAvatars={};
      for(const a of avatars)if(senderKeys.includes(a.sender_key)&&typeof a.data_url==='string'&&a.data_url.length<=18000&&/^data:image\/jpeg;base64,\/9j\/[A-Za-z0-9+/]*={0,2}$/.test(a.data_url))telegramAvatars[a.sender_key]=a.data_url;
     }
    }catch{events=undefined;telegramAvatars=undefined;}
   }
   if(!events)events=await rows(db,query(''),...args);
   return json({events,...(telegramAvatars?{telegramAvatars}:{})});
  }
  if(req.method==='GET'&&op==='summary'&&!url.search){
   const since=Date.now()-86400000;
   const summary=await rows(db,`SELECT s.id AS source_id,s.name AS source_name,s.category,s.delivery_mode,
    count(*) AS count,sum(CASE WHEN e.read_at IS NULL THEN 1 ELSE 0 END) AS unread_count,
    sum(CASE WHEN e.priority='urgent' THEN 1 ELSE 0 END) AS urgent_count
    FROM receiver_events e JOIN receiver_sources s ON s.id=e.source_id
    WHERE e.visible=1 AND e.received_at>=? GROUP BY s.id,s.name,s.category,s.delivery_mode
    ORDER BY s.name,s.id`,since);
   return json({since,summary});
  }
  if(req.method!=='POST'||url.search)return missing(json);
  let b;try{b=parse(await boundedBody(req));}catch(e){return bodyError(json,e);}
  if(op==='create'||op==='configure'){
   const wantCreate=op==='create';
   if(!exact(b,wantCreate?['name','allowedKind','blockedTerms']:['id','name','allowedKind','blockedTerms'],['category','deliveryMode','priorityTerms'])||(!wantCreate&&!idOk(b.id))||!cleanText(b.name,80)||!allowedKind(b.allowedKind))return bad(json);
   const blocked=filters(b.blockedTerms),terms=Object.hasOwn(b,'priorityTerms')?filters(b.priorityTerms):null;
   if(!blocked||(Object.hasOwn(b,'priorityTerms')&&!terms)||(Object.hasOwn(b,'category')&&!categoryOk(b.category))||(Object.hasOwn(b,'deliveryMode')&&!modeOk(b.deliveryMode)))return bad(json);
   const name=b.name.trim(),now=Date.now();
   if(wantCreate){
    const id=randomHex(16),generation=randomHex(32);
    const result=await run(db,`INSERT INTO receiver_sources(id,name,generation,active,allowed_kind,blocked_terms,created,changed,category,delivery_mode,priority_terms)
     SELECT ?,?,?,1,?,?,?,?,?,?,? WHERE (SELECT count(*) FROM receiver_sources)<?`,id,name,generation,b.allowedKind,JSON.stringify(blocked),now,now,b.category??'service',b.deliveryMode??'quiet',JSON.stringify(terms??[]),RECEIVER_LIMITS.maxSources);
    if(!changes(result))return err(json,409,'receiver_source_limit','Не более 10 источников');
    return json({id,secret:hex(await sourceSecret(env.OWNER_KEY,id,generation)),path:'/ingress/v1/'+id},201);
   }
   const result=await run(db,'UPDATE receiver_sources SET name=?,allowed_kind=?,blocked_terms=?,category=COALESCE(?,category),delivery_mode=COALESCE(?,delivery_mode),priority_terms=COALESCE(?,priority_terms),revision=revision+1,changed=? WHERE id=?',name,b.allowedKind,JSON.stringify(blocked),b.category??null,b.deliveryMode??null,terms!==null?JSON.stringify(terms):null,now,b.id);
   return changes(result)?json({ok:true}):missing(json);
  }
  if(op==='rotate'||op==='revoke'||op==='delete'){
   if(!exact(b,['id','confirm'])||!idOk(b.id)||b.confirm!==true)return bad(json);
   const now=Date.now(),generation=randomHex(32);
   if(op==='rotate'){
    const result=await run(db,'UPDATE receiver_sources SET generation=?,revision=revision+1,active=1,changed=? WHERE id=?',generation,now,b.id);
    return changes(result)?json({id:b.id,secret:hex(await sourceSecret(env.OWNER_KEY,b.id,generation)),path:'/ingress/v1/'+b.id}):missing(json);
   }
   if(op==='revoke'){
    const result=await run(db,'UPDATE receiver_sources SET generation=?,revision=revision+1,active=0,changed=? WHERE id=?',generation,now,b.id);
    return changes(result)?json({ok:true}):missing(json);
   }
   // Source id is never reused; removing a revoked source may delete its tombstones safely.
   const result=await run(db,'DELETE FROM receiver_sources WHERE id=? AND active=0',b.id);
   return changes(result)?json({ok:true}):err(json,409,'receiver_revoke_first','Сначала отзови источник');
  }
  if(op==='mark-read'){
   if(!exact(b,['id','eventIds'])||!idOk(b.id)||!Array.isArray(b.eventIds)||!b.eventIds.length||b.eventIds.length>80||!b.eventIds.every(idOk)||new Set(b.eventIds).size!==b.eventIds.length)return bad(json);
   // Explicitly shown IDs only. Simultaneous incoming events are not marked by an unbounded timestamp.
   const updated=await run(db,'UPDATE receiver_events SET read_at=? WHERE source_id=? AND visible=1 AND read_at IS NULL AND event_id IN ('+b.eventIds.map(()=>'?').join(',')+')',Date.now(),b.id,...b.eventIds);
   return json({ok:true,marked:changes(updated)});
  }
  if(op==='clear'){
   if(!exact(b,['confirm'],['id'])||b.confirm!==true||(Object.hasOwn(b,'id')&&!idOk(b.id)))return bad(json);
   const result=await run(db,"UPDATE receiver_events SET title=NULL,body=NULL,visible=0,priority='normal',read_at=NULL WHERE visible=1"+(b.id?' AND source_id=?':''),...(b.id?[b.id]:[]));
   return json({ok:true,cleared:changes(result)});
  }
  return missing(json);
 }catch{return unavailable(json);}
}
