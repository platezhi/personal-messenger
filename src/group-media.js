// Gated host-only storage for group recordings. No public media URL or AI.
const PART=262144,MAX=2097152,AUDIO=1048576,REQ=2800000;
const hex=s=>typeof s==='string'&&/^[a-f0-9]{64}$/.test(s),ident=s=>typeof s==='string'&&/^[a-f0-9]{32}$/.test(s);
const exact=(b,keys)=>Object.keys(b).every(k=>keys.includes(k))&&keys.every(k=>Object.hasOwn(b,k));
const b64=a=>{let s='';for(let i=0;i<a.length;i+=16384)s+=String.fromCharCode(...a.subarray(i,i+16384));return btoa(s);};
const from64=(s,max)=>{if(typeof s!=='string'||s.length>Math.ceil(max/3)*4||!/^[A-Za-z0-9+/]+={0,2}$/.test(s))return null;try{const v=atob(s);if(v.length>max||btoa(v)!==s)return null;return Uint8Array.from(v,c=>c.charCodeAt(0));}catch{return null;}};
const hash=async a=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',a)),v=>v.toString(16).padStart(2,'0')).join('');
const MIME=new Set(['audio/mp4','audio/webm','audio/ogg','video/mp4','video/webm']);
const label=m=>m.startsWith('video/')?'[Видеокружок]':'[Голосовое сообщение]',sizeLimit=m=>m.startsWith('video/')?MAX:AUDIO;
export function groupRecordingDescriptor(body){const a=body?.recording;if(!a||!exact(a,['v','mime','size','digest'])||a.v!==1||!MIME.has(a.mime)||!Number.isSafeInteger(a.size)||a.size<1||a.size>sizeLimit(a.mime)||!hex(a.digest)||body.text!==label(a.mime))return null;return {text:label(a.mime),recording:{v:1,mime:a.mime,size:a.size,digest:a.digest}};}
const ascii=(a,p,n)=>String.fromCharCode(...a.subarray(p,p+n));
function mp4(a,video){
 const d=new DataView(a.buffer,a.byteOffset,a.byteLength),tracks=new Set();let ftyp=false,moov=false,mdat=false,nb=0;
 const images=new Set(['heic','heix','hevc','hevx','heim','heis','hevm','hevs','mif1','msf1','avif','avis']);
 function boxes(start,end,depth,path){if(depth>4)return false;for(let p=start;p<end;){if(++nb>2048||end-p<8)return false;
  let n=d.getUint32(p),h=8;const type=ascii(a,p+4,4);if(n===1){if(end-p<16||d.getUint32(p+8)!==0)return false;n=d.getUint32(p+12);h=16;}else if(n===0)n=end-p;
  if(n<h||n>end-p)return false;const v=p+h,finish=p+n;
  if(depth===0&&type==='ftyp'){if(ftyp||p!==0||n<16||v+8>finish||images.has(ascii(a,v,4)))return false;for(let i=v+8;i+4<=finish;i+=4)if(images.has(ascii(a,i,4)))return false;ftyp=true;}
  if(depth===0&&type==='mdat'&&n>h)mdat=true;
  if(depth===0&&type==='moov'){moov=true;if(!boxes(v,finish,depth+1,'moov'))return false;}
  if((path==='moov'&&type==='trak')||(path==='trak'&&type==='mdia')){if(!boxes(v,finish,depth+1,type))return false;}
  if(path==='mdia'&&type==='hdlr'){if(n<h+12)return false;tracks.add(ascii(a,v+8,4));}p=finish;
 }return true;}
 return boxes(0,a.length,0,'')&&ftyp&&moov&&mdat&&(video?tracks.has('vide'):tracks.has('soun')&&!tracks.has('vide'));
}
function webm(a,video){
 let count=0;const tracks=new Set();let doc=false,cluster=false;
 function vint(p,end,isId){if(p>=end)return null;let len=1,mask=128;while(len<=8&&(a[p]&mask)===0){mask>>=1;len++;}if(len>8||isId&&len>4||p+len>end)return null;let n=isId?a[p]:a[p]&(~mask&255),unknown=!isId&&n===mask-1;for(let j=1;j<len;j++){n=n*256+a[p+j];unknown=unknown&&a[p+j]===255;}return {len,n,unknown};}
 function scan(start,end,parent){for(let p=start;p<end;){if(++count>1024)return false;const i=vint(p,end,true);if(!i)return false;p+=i.len;const s=vint(p,end,false);if(!s)return false;p+=s.len;const name=i.n;if(!s.unknown&&(!Number.isSafeInteger(s.n)||s.n>end-p))return false;const finish=s.unknown?end:p+s.n;if(s.unknown&&![0x18538067,0x1f43b675].includes(name))return false;
  if(parent===0&&name===0x1a45dfa3){if(!scan(p,finish,name))return false;}
  else if(parent===0x1a45dfa3&&name===0x4282&&s.n===4&&ascii(a,p,4)==='webm')doc=true;
  else if(parent===0&&name===0x18538067){if(!scan(p,finish,name))return false;}
  else if(parent===0x18538067&&name===0x1654ae6b){if(!scan(p,finish,name))return false;}
  else if(parent===0x1654ae6b&&name===0xae){if(!scan(p,finish,name))return false;}
  else if(parent===0xae&&name===0x83&&s.n===1)tracks.add(a[p]);
  else if(parent===0x18538067&&name===0x1f43b675&&finish>p)cluster=true;
  p=finish;
 }return true;}
 return a.length>12&&a[0]===26&&a[1]===69&&a[2]===223&&a[3]===163&&scan(0,a.length,0)&&doc&&cluster&&(video?tracks.has(1):tracks.has(2)&&!tracks.has(1));
}
function ogg(a){let p=0,pages=0,serial=null,opus=false;while(p<a.length){if(++pages>4096||a.length-p<27||ascii(a,p,4)!=='OggS'||a[p+4]!==0)return false;const seg=a[p+26];if(p+27+seg>a.length)return false;let len=0;for(let i=0;i<seg;i++)len+=a[p+27+i];const v=p+27+seg;if(v+len>a.length)return false;const sid=ascii(a,p+14,4);if(serial===null){serial=sid;opus=(a[p+5]&2)!==0&&len>=19&&ascii(a,v,8)==='OpusHead';}else if(serial!==sid)return false;p=v+len;}return opus&&pages>=2;}
export function validGroupRecording(m,a){if(!MIME.has(m)||!(a instanceof Uint8Array)||!a.length||a.length>sizeLimit(m))return false;try{return m.endsWith('/mp4')?mp4(a,m.startsWith('video/')):m.endsWith('/webm')?webm(a,m.startsWith('video/')):ogg(a);}catch{return false;}}
export async function groupMediaReady(env,first){return env.SVYAZ_GROUPS_MVP==='1'&&env.SVYAZ_GROUP_MEDIA==='1'&&Number((await first(env.DB,"SELECT count(*) n FROM sqlite_master WHERE type='table' AND name IN('gm_recordings','gm_recording_parts')"))?.n)===2;}
const active="g.id=? AND g.origin=? AND m.member_id=? AND m.origin=? AND m.token_hash IS ? AND m.status='active'",join=" FROM gm_groups g JOIN gm_members m ON m.group_id=g.id";
export async function groupMediaEndpoint(r,env,url,d,federated=false){
 const {json,err,first,rows,payload,batch,token,validSecret,safePeer,bearer,secretHash,budget,hostAuth}=d,db=env.DB,origin=url.origin,op=url.pathname.split('/').at(-1);
 if(!await groupMediaReady(env,first))return err('Записи в группах недоступны',404);
 if(r.method!=='POST'||!['capability','send','get'].includes(op))return err('Не найдено',404);
 // Authenticate the remote member before reading a potentially large POST.
 let remoteAuth=null;
 if(federated){const raw=bearer(r),group=r.headers.get('x-svyaz-group'),member=r.headers.get('x-svyaz-member'),from=r.headers.get('x-svyaz-origin');if(!validSecret(raw)||r.headers.get('authorization')!=='Bearer '+raw||!ident(group)||!ident(member)||safePeer(from)!==from||from===origin)return err('Нет доступа к группе',403);const credential=await secretHash(raw),auth=await hostAuth(db,group,member,from,credential,origin);if(auth?.status!=='active')return err('Нет доступа к группе',403);const limited=await budget(db,origin,{group,member,from},credential,auth,false);if(limited)return limited;remoteAuth={group,member,from,credential};}
 let b;try{b=await payload(r,op==='send'?REQ:4096);}catch{return err('Некорректная запись',400);}
 if(!ident(b.group))return err('Некорректная группа',400);
 const fields=op==='capability'?['group']:op==='get'?['group','seq']:['group','id','mime','digest','data','consent'];if(!exact(b,federated?[...fields,'member','from']:fields))return err('Некорректная запись',400);
 if(op==='get'&&(!Number.isSafeInteger(b.seq)||b.seq<1||b.seq>2026))return err('Некорректная запись',400);
 let raw=null,member,from=origin,host=origin,authArgs,local=null,localExpected=null;
 if(federated){
  if(b.group!==remoteAuth.group||b.member!==remoteAuth.member||b.from!==remoteAuth.from)return err('Нет доступа к группе',403);
  member=b.member;from=b.from;authArgs=[b.group,origin,member,from,remoteAuth.credential];
 }else{
  const g=await first(db,'SELECT id,owner_member FROM gm_groups WHERE id=? AND origin=?',b.group,origin);
  if(g){member=g.owner_member;authArgs=[b.group,origin,member,origin,null];}
  else{
   local=await first(db,"SELECT group_id,host_origin,local_origin,member_id,secret,joined_seq,cursor,clear_seq FROM gm_local WHERE group_id=? AND local_origin=? AND status='active'",b.group,origin);
   if(!local||!validSecret(local.secret)||safePeer(local.host_origin)!==local.host_origin||local.host_origin===origin)return err('Нет доступа к группе',403);
   host=local.host_origin;member=local.member_id;raw=local.secret;
   if(op==='get'){if(b.seq<local.joined_seq||b.seq<=local.clear_seq||b.seq>local.cursor)return err('Запись недоступна',404);const e=await first(db,"SELECT body FROM gm_local_events WHERE group_id=? AND seq=? AND kind='message'",b.group,b.seq);try{localExpected=groupRecordingDescriptor(JSON.parse(e?.body||'null'))?.recording;}catch{}if(!localExpected)return err('Запись недоступна',404);}
  }
 }
 let data=null;
 if(op==='send'&&(b.consent!==true||!ident(b.id)||!MIME.has(b.mime)||!hex(b.digest)||(data=from64(b.data,sizeLimit(b.mime)))===null||!validGroupRecording(b.mime,data)||await hash(data)!==b.digest))return err('Неверный формат или размер записи',400);
 if(local){
  let response;try{response=await fetch(host+'/federation/group-media/'+op,{method:'POST',headers:{'content-type':'application/json',authorization:'Bearer '+raw,'x-svyaz-group':b.group,'x-svyaz-member':member,'x-svyaz-origin':origin},body:JSON.stringify({...b,member,from:origin}),redirect:'error',signal:AbortSignal.timeout(30000)});}catch{return err('Сервер группы недоступен. Повтори вручную.',503);}
  if(!response.ok){try{await response.body?.cancel();}catch{}return err(response.status===404?'Хост группы должен обновиться':'Сервер группы отклонил запрос',response.status===404?404:response.status===403?403:response.status===429?429:409);}
  let result;try{result=await payload(new Request(origin,{method:'POST',headers:{'content-type':'application/json'},body:response.body,duplex:'half'}),op==='get'?REQ:4096);}catch{return err('Некорректный ответ хоста',502);}
  if(!await first(db,"SELECT 1 FROM gm_local WHERE group_id=? AND local_origin=? AND member_id=? AND secret=? AND status='active'"+(op==='get'?' AND joined_seq<=? AND clear_seq<? AND cursor>=?':''),b.group,origin,member,raw,...(op==='get'?[b.seq,b.seq,b.seq]:[])))return err('Нет доступа к группе',403);
  if(op==='capability')return result.version===1?json({version:1}):err('Записи в группах недоступны',404);
  if(op==='send')return Number.isSafeInteger(result.seq)&&result.seq>0&&result.seq<=2026?json({seq:result.seq}):err('Отправка не подтверждена',502);
  const bytes=MIME.has(result.mime)?from64(result.data,sizeLimit(result.mime)):null;
  if(!bytes||result.mime!==localExpected.mime||result.digest!==localExpected.digest||bytes.length!==localExpected.size||!hex(result.digest)||!validGroupRecording(result.mime,bytes)||await hash(bytes)!==result.digest||result.seq!==b.seq)return err('Запись повреждена',502);
  return json({seq:b.seq,mime:result.mime,digest:result.digest,data:result.data});
 }
 if(!await first(db,'SELECT 1'+join+' WHERE '+active,...authArgs))return err('Нет доступа к группе',403);
 if(op==='capability')return json({version:1});
 if(op==='get'){
  const scope=federated?' AND a.seq>=m.joined_seq AND a.seq<=m.offered_seq':' AND a.seq>g.clear_seq';
  const parts=await rows(db,'SELECT a.seq,a.mime,a.size,a.digest,p.part,p.data'+join+' JOIN gm_recordings a ON a.group_id=g.id JOIN gm_events e ON e.group_id=a.group_id AND e.seq=a.seq AND e.actor=a.actor AND e.client_id=a.client_id JOIN gm_recording_parts p ON p.group_id=a.group_id AND p.actor=a.actor AND p.client_id=a.client_id WHERE '+active+scope+' AND a.seq=? ORDER BY p.part',...authArgs,b.seq);
  if(!parts.length)return err('Запись недоступна',404);
  const meta=parts[0];if(!MIME.has(meta.mime)||meta.size<1||meta.size>sizeLimit(meta.mime)||parts.length!==Math.ceil(meta.size/PART))return err('Запись повреждена',409);
  const out=new Uint8Array(meta.size);for(let i=0;i<parts.length;i++){const p=parts[i],v=new Uint8Array(p.data);if(p.part!==i||v.length!==Math.min(PART,meta.size-i*PART))return err('Запись повреждена',409);out.set(v,i*PART);}
  if(!validGroupRecording(meta.mime,out)||await hash(out)!==meta.digest)return err('Запись повреждена',409);return json({seq:b.seq,mime:meta.mime,digest:meta.digest,data:b64(out)});
 }
 const generation=token(16),now=Date.now(),message=JSON.stringify({text:label(b.mime),recording:{v:1,mime:b.mime,size:data.length,digest:b.digest}}),id=b.id;
 // Single atomic write: no partial staged uploads, exact-ID replay only.
 const specs=[['INSERT OR IGNORE INTO gm_recordings(group_id,actor,client_id,generation,mime,size,digest,created) SELECT g.id,m.member_id,?,?,?,?,?,?'+join+' WHERE '+active+' AND g.archived=0 AND g.seq<2000 AND (SELECT count(*) FROM gm_recordings)<256 AND (SELECT COALESCE(sum(size),0) FROM gm_recordings)+?<=67108864 AND (SELECT COALESCE(sum(size),0) FROM gm_recordings WHERE group_id=g.id)+?<=16777216 AND NOT EXISTS(SELECT 1 FROM gm_events WHERE group_id=g.id AND actor=m.member_id AND client_id=?)',id,generation,b.mime,data.length,b.digest,now,...authArgs,data.length,data.length,id]];
 for(let i=0;i<Math.ceil(data.length/PART);i++)specs.push(['INSERT INTO gm_recording_parts(group_id,actor,client_id,part,data) SELECT group_id,actor,client_id,?,? FROM gm_recordings WHERE group_id=? AND actor=? AND client_id=? AND generation=?',i,data.slice(i*PART,(i+1)*PART).buffer,b.group,member,id,generation]);
 specs.push(["INSERT OR IGNORE INTO gm_events(group_id,seq,actor,client_id,kind,body,target,created) SELECT g.id,g.seq+1,m.member_id,?,'message',?,NULL,?"+join+' JOIN gm_recordings a ON a.group_id=g.id AND a.actor=m.member_id WHERE '+active+' AND a.client_id=? AND a.generation=?',id,message,now,...authArgs,id,generation],
 ["UPDATE gm_recordings SET seq=(SELECT e.seq FROM gm_events e WHERE e.group_id=gm_recordings.group_id AND e.actor=gm_recordings.actor AND e.client_id=gm_recordings.client_id AND e.kind='message' AND e.body=?) WHERE group_id=? AND actor=? AND client_id=? AND generation=?",message,b.group,member,id,generation],
 ['DELETE FROM gm_recordings WHERE group_id=? AND actor=? AND client_id=? AND generation=? AND seq IS NULL',b.group,member,id,generation]);await batch(db,specs);
 const done=await first(db,'SELECT a.seq,a.mime,a.size,a.digest'+join+' JOIN gm_recordings a ON a.group_id=g.id AND a.actor=m.member_id WHERE '+active+' AND a.client_id=? AND a.seq IS NOT NULL',...authArgs,id);
 return done&&done.mime===b.mime&&done.size===data.length&&done.digest===b.digest?json({seq:done.seq}):err('Лимит записей, группа архивирована или конфликт номера записи',409);
}
