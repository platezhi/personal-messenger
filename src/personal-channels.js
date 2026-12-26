// Personal, owner-local channel storage. Called only after the Worker's owner
// Bearer check. This module has no provider, scheduling, federation or fetch path.
const channelsEnabled=env=>env.SVYAZ_AI_CHANNELS==='1';
const ID=/^[a-f0-9]{32}$/;
const providers=new Set(['gpt','grok','claude','gemini','deepseek']);
const limits={channels:30,channelPosts:200,posts:1000,title:60,topic:500,text:4000,page:40,request:18000};
const id=x=>typeof x==='string'&&ID.test(x);
const exact=(value,keys)=>Object.keys(value).sort().join(',')===keys;
const encoder=new TextEncoder();
function safeText(value,max,oneLine=false){
 if(typeof value!=='string')return null;
 const text=value.trim(),bytes=encoder.encode(text);
 if(!text||text!==new TextDecoder().decode(bytes)||text.length>max||bytes.byteLength>max*4||/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/u.test(text)||(oneLine&&/[\r\n\t]/u.test(text))||text.includes('SVYAZ_E2EE1:'))return null;
 return text;
}
const channelProjection='c.id,c.title,c.topic,c.provider,c.created,COALESCE(max(p.created),c.created) AS updated,count(p.id) AS posts';
const postProjection="id,channel,text,created,'owner' AS source";
const photoLimit=524288,photoRequest=720000;
function channelPhotoBytes(s){
 if(typeof s!=='string'||s.length>Math.ceil(photoLimit/3)*4||!/^[A-Za-z0-9+/]+={0,2}$/.test(s))return null;
 try{
  const raw=atob(s);if(raw.length>photoLimit||btoa(raw)!==s)return null;
  const a=Uint8Array.from(raw,c=>c.charCodeAt(0)),d=new DataView(a.buffer);if(a.length<32||a[0]!==255||a[1]!==216||a.at(-2)!==255||a.at(-1)!==217)return null;
  let dimensions=false,quant=false,huffman=false;
  for(let pos=2;pos+4<=a.length;){if(a[pos++]!==255)return null;while(a[pos]===255)pos++;const marker=a[pos++];if(pos+2>a.length)return null;const len=d.getUint16(pos);if(len<2||pos+len>a.length-2)return null;
   if(marker===192){if(dimensions||len<8||a[pos+2]!==8)return null;const h=d.getUint16(pos+3),w=d.getUint16(pos+5);if(w<1||h<1||w>1280||h>1280||a[pos+7]!==3||len!==17)return null;dimensions=true;}
   else if(marker===219)quant=true;else if(marker===196)huffman=true;
   else if(marker===218){if(!dimensions||!quant||!huffman||len!==12||a[pos+2]!==3)return null;let data=false;for(let i=pos+len;i<a.length-2;i++){if(a[i]===255){const next=a[++i];if(next!==0&&!(next>=208&&next<=215))return null;}else data=true;}return data?a:null;}
   else if(![224,221].includes(marker))return null; // canvas baseline RGB JPEG, no EXIF/other metadata
   pos+=len;
  }
 }catch{}return null;
}
export async function channelsOwner(r,env,url,{json,err,first,rows,run,payload,baseHeaders,bytes,mediaHash,gmAvatar}){
 const unavailable=()=>err('Личные каналы пока недоступны',404);
 if(!channelsEnabled(env))return unavailable();
 const db=env.DB,path=url.pathname,method=r.method;
 if(!((method==='GET'&&(path==='/api/channels/list'||path==='/api/channels/posts'||path==='/api/channels/photo'))||(method==='POST'&&(path==='/api/channels/create'||path==='/api/channels/post'||path==='/api/channels/avatar'||path==='/api/channels/photo-post'))))return err('Неизвестный запрос',404);
 // Only the exact absent schema may be set up on explicit valid Create.
 // Partial migration fails closed; never touch an existing object's structure.
 const schemaState=async()=>{
  const shape=await first(db,"SELECT count(*) AS objects,count(CASE WHEN type='table' AND name IN ('personal_channels','personal_channel_posts') THEN 1 END) AS tables,count(CASE WHEN type='index' AND name='personal_channel_posts_order' AND tbl_name='personal_channel_posts' THEN 1 END) AS indexes FROM sqlite_master WHERE name IN ('personal_channels','personal_channel_posts','personal_channel_posts_order')");
  return shape?.objects===3&&shape?.tables===2&&shape?.indexes===1?'ready':shape?.objects===0?'absent':'partial';
 };
 const schema=await schemaState();
 if(schema==='partial')return unavailable();
 const avatarSupported=schema==='ready'&&!!await first(db,"SELECT name FROM sqlite_master WHERE type='table' AND name='personal_channel_avatars'");
 const avatarSelect=avatarSupported?',a.avatar AS avatar':'',avatarJoin=avatarSupported?' LEFT JOIN personal_channel_avatars a ON a.channel=c.id':'';
 const avatarMeta=avatarSupported?{avatarSupported:true}:{};
 const photoSupported=schema==='ready'&&(await first(db,"SELECT count(*) n FROM sqlite_master WHERE (type='table' AND name='personal_channel_post_photos') OR (type='trigger' AND name='personal_channel_photo_quota' AND tbl_name='personal_channel_post_photos')"))?.n===2;
 const photoProjection=photoSupported?',EXISTS(SELECT 1 FROM personal_channel_post_photos a WHERE a.post=personal_channel_posts.id) AS photo':'';
 const photoMeta=photoSupported?{photoSupported:true}:{};
 const list=()=>rows(db,'SELECT '+channelProjection+avatarSelect+' FROM personal_channels c LEFT JOIN personal_channel_posts p ON p.channel=c.id'+avatarJoin+' GROUP BY c.id ORDER BY updated DESC,c.id DESC LIMIT '+limits.channels);
 const channel=channelId=>first(db,'SELECT '+channelProjection+avatarSelect+' FROM personal_channels c LEFT JOIN personal_channel_posts p ON p.channel=c.id'+avatarJoin+' WHERE c.id=? GROUP BY c.id',channelId);
 const post=postId=>first(db,'SELECT '+postProjection+photoProjection+' FROM personal_channel_posts WHERE id=?',postId);
 const query=url.searchParams;
 if(method==='GET'&&path==='/api/channels/list'){
  if([...query].length)return err('Неверный запрос');
  if(schema==='absent')return json({version:1,channels:[],manualOnly:true,setupRequired:true});
  return json({version:1,channels:await list(),manualOnly:true,...avatarMeta});
 }
 if(method==='GET'&&path==='/api/channels/photo'){
  if(!photoSupported)return unavailable();
  if([...query.keys()].some(k=>k!=='channel'&&k!=='id')||query.getAll('channel').length!==1||query.getAll('id').length!==1||!id(query.get('id'))||!id(query.get('channel')))return err('Неверный запрос');
  const saved=await first(db,'SELECT a.data,a.size FROM personal_channel_post_photos a JOIN personal_channel_posts p ON p.id=a.post WHERE p.id=? AND p.channel=?',query.get('id'),query.get('channel'));
  if(!saved)return err('Фото не найдено',404);
  return new Response(bytes(saved.data),{headers:{...baseHeaders,'Content-Type':'image/jpeg','Content-Length':String(saved.size)}});
 }
 if(method==='GET'){
  if(schema!=='ready')return unavailable();
  if([...query.keys()].some(k=>k!=='channel'&&k!=='before')||query.getAll('channel').length!==1||query.getAll('before').length>1)return err('Неверный запрос');
  const channelId=query.get('channel'),before=query.get('before');
  if(!id(channelId)||(before!==null&&!id(before)))return err('Неверный канал или курсор');
  const info=await channel(channelId);
  if(!info)return err('Канал не найден',404);
  let page;
  if(before!==null){
   const cursor=await first(db,'SELECT id,created FROM personal_channel_posts WHERE channel=? AND id=?',channelId,before);
   if(!cursor)return err('Неверный курсор');
   page=await rows(db,'SELECT '+postProjection+photoProjection+' FROM personal_channel_posts WHERE channel=? AND (created<? OR (created=? AND id<?)) ORDER BY created DESC,id DESC LIMIT '+(limits.page+1),channelId,cursor.created,cursor.created,cursor.id);
  }else page=await rows(db,'SELECT '+postProjection+photoProjection+' FROM personal_channel_posts WHERE channel=? ORDER BY created DESC,id DESC LIMIT '+(limits.page+1),channelId);
  const more=page.length>limits.page;page=page.slice(0,limits.page).reverse();
  return json({channel:info,posts:page,more,nextBefore:more?page[0].id:null,...avatarMeta,...photoMeta});
 }
 if([...query].length)return err('Неверный запрос');
 const requestLimit=path==='/api/channels/photo-post'?photoRequest:limits.request;
 const length=r.headers.get('content-length');
 if(length!==null&&(!/^\d{1,12}$/.test(length)||Number(length)>requestLimit))return err('Слишком большой запрос',413);
 let b;try{b=await payload(r,requestLimit);}catch(e){return e?.message==='Слишком большой запрос'?err('Слишком большой запрос',413):err('Неверный запрос');}
 if(path==='/api/channels/photo-post'){
  if(!photoSupported)return unavailable();
  if(!exact(b,'channel,consent,id,jpeg,text')||b.consent!==true||!id(b.channel)||!id(b.id))return err('Неверное действие публикации');
  const text=safeText(b.text,limits.text),photo=channelPhotoBytes(b.jpeg);
  if(!text||!photo)return err('Неверный формат или размер фото');
  if(!await first(db,'SELECT id FROM personal_channels WHERE id=?',b.channel))return err('Канал не найден',404);
  const digest=await mediaHash(photo),match=async()=>{const p=await post(b.id);if(!p)return null;const a=await first(db,'SELECT digest FROM personal_channel_post_photos WHERE post=?',b.id);return p.channel===b.channel&&p.text===text&&a?.digest===digest?json({post:p}):err('Этот идентификатор уже используется',409);};
  const prior=await match();if(prior)return prior;
  try{
   await db.batch([
    db.prepare('INSERT INTO personal_channel_posts(id,channel,text,created) VALUES(?,?,?,CASE WHEN EXISTS(SELECT 1 FROM personal_channels WHERE id=?) AND (SELECT count(*) FROM personal_channel_posts WHERE channel=?)<? AND (SELECT count(*) FROM personal_channel_posts)<? THEN ? ELSE NULL END)').bind(b.id,b.channel,text,b.channel,b.channel,limits.channelPosts,limits.posts,Date.now()),
    db.prepare('INSERT INTO personal_channel_post_photos(post,size,digest,data) VALUES(?,?,?,?)').bind(b.id,photo.length,digest,photo.buffer)
   ]);
  }catch{const retry=await match();return retry||err('Достигнут лимит публикаций или фото',409);}
  return await match()||err('Запись не подтверждена. Повтори вручную.',409);
 }
 if(path==='/api/channels/avatar'){
  if(!avatarSupported)return unavailable();
  if(!exact(b,'avatar,channel,consent')||b.consent!==true||!id(b.channel)||!gmAvatar(b.avatar))return err('Неверный формат или размер фото');
  if(!await first(db,'SELECT id FROM personal_channels WHERE id=?',b.channel))return err('Канал не найден',404);
  if(b.avatar===null)await run(db,'DELETE FROM personal_channel_avatars WHERE channel=?',b.channel);
  else await run(db,'INSERT INTO personal_channel_avatars(channel,avatar,updated) VALUES(?,?,?) ON CONFLICT(channel) DO UPDATE SET avatar=excluded.avatar,updated=excluded.updated WHERE personal_channel_avatars.avatar<>excluded.avatar',b.channel,b.avatar,Date.now());
  const stored=(await first(db,'SELECT avatar FROM personal_channel_avatars WHERE channel=?',b.channel))?.avatar??null;
  if(stored!==b.avatar)return err('Фото канала не подтверждено. Повтори вручную.',409);
  return json({channel:b.channel,avatar:stored});
 }
 if(path==='/api/channels/create'){
  if(!exact(b,'action,consent,id,provider,title,topic')||b.action!=='create-channel'||b.consent!==true||!id(b.id)||!providers.has(b.provider))return err('Неверное действие создания канала');
  const title=safeText(b.title,limits.title,true),topic=safeText(b.topic,limits.topic);
  if(!title||!topic)return err('Укажи название и тему канала');
  if(schema==='absent'){
   // Same fixed additive DDL as migration 0032. No interpolation or other tables.
   const createSchema=["CREATE TABLE IF NOT EXISTS personal_channels(\n id TEXT PRIMARY KEY NOT NULL CHECK(length(id)=32 AND id NOT GLOB '*[^0-9a-f]*'),\n title TEXT NOT NULL CHECK(length(title) BETWEEN 1 AND 60 AND length(CAST(title AS BLOB))<=240),\n topic TEXT NOT NULL CHECK(length(topic) BETWEEN 1 AND 500 AND length(CAST(topic AS BLOB))<=2000),\n provider TEXT NOT NULL CHECK(provider IN('gpt','grok','claude','gemini','deepseek')),\n created INTEGER NOT NULL CHECK(created>0)\n)","CREATE TABLE IF NOT EXISTS personal_channel_posts(\n id TEXT PRIMARY KEY NOT NULL CHECK(length(id)=32 AND id NOT GLOB '*[^0-9a-f]*'),\n channel TEXT NOT NULL REFERENCES personal_channels(id) ON DELETE CASCADE,\n text TEXT NOT NULL CHECK(length(text) BETWEEN 1 AND 4000 AND length(CAST(text AS BLOB))<=16000),\n created INTEGER NOT NULL CHECK(created>0)\n)","CREATE INDEX IF NOT EXISTS personal_channel_posts_order ON personal_channel_posts(channel,created,id)"];
   try{await db.batch(createSchema.map(sql=>db.prepare(sql)));if(await schemaState()!=='ready')return unavailable();}
   catch{return err('Не удалось подготовить личные каналы',503);}
  }
  // Single SQL statement: concurrent clients cannot race past the cap.
  await run(db,'INSERT INTO personal_channels(id,title,topic,provider,created) SELECT ?,?,?,?,? WHERE (SELECT count(*) FROM personal_channels)<? ON CONFLICT(id) DO NOTHING',b.id,title,topic,b.provider,Date.now(),limits.channels);
  const saved=await channel(b.id);
  if(!saved)return err('Достигнут лимит личных каналов',409);
  if(saved.title!==title||saved.topic!==topic||saved.provider!==b.provider)return err('Этот идентификатор уже используется',409);
  return json({channel:saved});
 }
 if(schema!=='ready')return unavailable();
 if(!exact(b,'channel,consent,id,text')||b.consent!==true||!id(b.id)||!id(b.channel))return err('Неверное действие публикации');
 const text=safeText(b.text,limits.text);
 if(!text)return err('Введите текст публикации до 4000 символов');
 if(!await first(db,'SELECT id FROM personal_channels WHERE id=?',b.channel))return err('Канал не найден',404);
 // Both counters tested within the serialized INSERT; never overwrite a post
 // or expose another channel's content when a request id is reused.
 await run(db,'INSERT INTO personal_channel_posts(id,channel,text,created) SELECT ?,?,?,? WHERE EXISTS(SELECT 1 FROM personal_channels WHERE id=?) AND (SELECT count(*) FROM personal_channel_posts WHERE channel=?)<? AND (SELECT count(*) FROM personal_channel_posts)<? ON CONFLICT(id) DO NOTHING',b.id,b.channel,text,Date.now(),b.channel,b.channel,limits.channelPosts,limits.posts);
 const saved=await post(b.id);
 if(!saved)return err('Достигнут лимит публикаций',409);
 if(saved.channel!==b.channel||saved.text!==text||saved.photo===1)return err('Этот идентификатор уже используется',409);
 return json({post:saved});
}
