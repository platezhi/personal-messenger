// Group AI v1 local host extension. Does not change federation or pretend to be a peer.
export const GROUP_AI_PROVIDERS=['gpt','grok','claude','gemini','deepseek'];
const names={gpt:'GPT',grok:'Grok',claude:'Claude',gemini:'Gemini',deepseek:'DeepSeek'};
const addressAliases={gpt:'gpt',chatgpt:'gpt','гпт':'gpt',grok:'grok','грок':'grok',claude:'claude','клод':'claude',gemini:'gemini','джемини':'gemini',deepseek:'deepseek','дипсик':'deepseek'};
const bytes=s=>new TextEncoder().encode(s).length;
const id=s=>typeof s==='string'&&/^[a-f0-9]{32}$/.test(s);
const provider=p=>GROUP_AI_PROVIDERS.includes(p);
const change=r=>r?.meta?.changes??r?.changes??0;
const exact=(b,keys)=>Object.keys(b).every(k=>keys.includes(k));
const warning='ИИ получит только текст после @имени, без истории, других чатов и файлов. Запрос расходует API-лимит владельца и может быть платным; повторов нет. Ответ публикуется отдельно от имени владельца.';
const hostWhere="g.id=? AND g.origin=? AND g.archived=0 AND m.role='admin' AND m.status='active'";
const hostJoin=" FROM gm_groups g JOIN gm_members m ON m.group_id=g.id AND m.member_id=g.owner_member";
// Direct typing is only authorized for the owner alone with one configured AI.
const soloWhere=" AND (SELECT count(*) FROM gm_members h WHERE h.group_id=g.id AND h.status='active')=1 AND (SELECT count(*) FROM gm_ai_roster ar WHERE ar.group_id=g.id AND ar.enabled=1 AND ((ar.provider='gpt' AND EXISTS(SELECT 1 FROM gpt_config c WHERE c.id=1 AND c.key_cipher IS NOT NULL AND c.key_cipher<>'')) OR (ar.provider<>'gpt' AND EXISTS(SELECT 1 FROM agent_configs c WHERE c.provider=ar.provider AND c.key_cipher IS NOT NULL AND c.key_cipher<>''))))=1";

const selectHost="SELECT g.id,g.seq,g.owner_member"+hostJoin+" WHERE "+hostWhere;
function promptFor(p,s){
 if(typeof s!=='string'||s.includes('\uFFFC')||/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/u.test(s)||bytes(s)>3000)return null;
 const prefix='@'+p+' ';if(!s.startsWith(prefix))return null;
 const text=s.slice(prefix.length).trim();return text||null;
}
function truncate(s,max){let x='';for(const c of s){if(bytes(x)+bytes(c)>max)break;x+=c;}return x;}
async function stamp(owner,values){
 const e=new TextEncoder(),k=await crypto.subtle.importKey('raw',e.encode(owner),{name:'HMAC',hash:'SHA-256'},false,['sign']);
 return Array.from(new Uint8Array(await crypto.subtle.sign('HMAC',k,e.encode(JSON.stringify(values)))),b=>b.toString(16).padStart(2,'0')).join('');
}
export function groupAiEnabled(env){return env.SVYAZ_GROUPS_MVP==='1'&&env.SVYAZ_AI_GROUPS==='1';}
export async function groupAiOwner(r,env,url,d){
 const {json,err,first,rows,run,payload,config,validModel,openKey,validKey,redact,call}=d;
 if(!groupAiEnabled(env))return err('Не найдено',404);
 const soloDirect=env.SVYAZ_AI_SOLO_DIRECT==='1';
 if(r.method!=='POST')return err('Метод не поддерживается',405);
 const op=url.pathname.slice('/api/group-ai/'.length),db=env.DB,owner=env.OWNER_KEY,origin=url.origin;
 let b;try{b=await payload(r,5000);}catch{return err('Некорректный запрос',400);}
 if(op==='capabilities'){
  if(!exact(b,[]))return err('Некорректный запрос',400);
  const agents=[];for(const p of GROUP_AI_PROVIDERS){const c=await config(db,p);if(c.key_cipher&&validModel(p,c.model))agents.push({provider:p,configured:true,model:c.model});}
  return json({version:1,localHostOnly:true,history:false,soloDirect,agents});
 }
 if(!id(b.group))return err('Некорректная группа',400);
 const host=()=>first(db,selectHost,b.group,origin);
 const soloHost=()=>first(db,selectHost+soloWhere,b.group,origin);
 if(!await host())return err('Только владелец активной группы на своём сервере',403);
 const roster=()=>first(db,'SELECT enabled,revision FROM gm_ai_roster WHERE group_id=? AND provider=?',b.group,b.provider);
 const prior=()=>first(db,'SELECT group_id,provider,id,receipt,model,revision,status,answer,created,dismissed FROM gm_ai_turns WHERE provider=? AND id=?',b.provider,b.id);
 const questionId=async t=>(await stamp(owner,['group-ai-solo-question-v1',b.group,t.provider,t.id])).slice(0,32);
 const soloQuestion=async t=>first(db,"SELECT e.seq FROM gm_events e JOIN gm_groups g ON g.id=e.group_id WHERE g.id=? AND g.origin=? AND e.actor=g.owner_member AND e.client_id=? AND e.kind='message'",b.group,origin,await questionId(t));
 const publicTurn=async t=>t?{id:t.id,provider:t.provider,model:t.model,status:t.status,answer:t.answer,created:t.created,...(await soloQuestion(t)?{solo:true}:{})}:null;
 const result=async t=>json({turn:await publicTurn(t)});

 // The only recoverable turn belongs to this active hosted owner, current roster
 // revision, is not dismissed, and has never already been written to the group log.
 const unpublished="NOT EXISTS(SELECT 1 FROM gm_events e WHERE e.group_id=t.group_id AND e.actor=g.owner_member AND e.client_id=t.id)";
 const eligible="t.dismissed=0 AND a.enabled=1 AND a.revision=t.revision AND "+unpublished;
 const recoveryJoin=hostJoin+" JOIN gm_ai_turns t ON t.group_id=g.id JOIN gm_ai_roster a ON a.group_id=t.group_id AND a.provider=t.provider";
 const posted=()=>first(db,'SELECT e.seq,e.kind,e.body FROM gm_events e JOIN gm_groups g ON g.id=e.group_id WHERE g.id=? AND g.origin=? AND e.actor=g.owner_member AND e.client_id=?',b.group,origin,b.id);
 const recoverable=async t=>{if(!t||t.group_id!==b.group||t.dismissed||await posted())return false;const a=await roster();return !!a?.enabled&&a.revision===t.revision&&!!await host();};
 if(op==='latest'){
  if(!exact(b,['group']))return err('Некорректный запрос',400);
  const t=await first(db,"SELECT t.id,t.provider,t.model,t.status,t.answer,t.created"+recoveryJoin+" WHERE "+hostWhere+" AND "+eligible+" ORDER BY t.created DESC,t.id DESC LIMIT 1",b.group,origin);
  return json({group:b.group,turn:await publicTurn(t)});
 }

 if(op==='transcript'){
  if(!exact(b,['group','ids'])||!Array.isArray(b.ids)||b.ids.length>20||b.ids.some(x=>!id(x)))return err('Некорректный запрос',400);
  const published=[];
  for(const requestId of new Set(b.ids)){
   const t=await first(db,"SELECT t.id,t.provider,t.answer,e.body"+hostJoin+" JOIN gm_ai_turns t ON t.group_id=g.id JOIN gm_events e ON e.group_id=g.id AND e.actor=g.owner_member AND e.client_id=t.id AND e.kind='message' WHERE "+hostWhere+" AND t.id=? AND t.status='answered'",b.group,origin,requestId);
   if(t&&t.body===JSON.stringify({text:'[ИИ '+names[t.provider]+' от владельца] '+t.answer}))published.push({id:t.id,provider:t.provider});
  }
  return json({group:b.group,published});
 }
 if(op==='list'){
  if(!exact(b,['group']))return err('Некорректный запрос',400);
  const saved=await rows(db,'SELECT provider,enabled FROM gm_ai_roster WHERE group_id=?',b.group);
  const agents=[];for(const p of GROUP_AI_PROVIDERS){const c=await config(db,p);agents.push({provider:p,name:names[p],enabled:!!saved.find(x=>x.provider===p)?.enabled,configured:!!c.key_cipher&&validModel(p,c.model),model:c.model});}
  return json({version:1,localHostOnly:true,history:false,soloDirect,warning,agents});
 }
 if(!provider(b.provider))return err('Неизвестный ИИ',400);
 if(op==='set'){
  if(!exact(b,['group','provider','enabled','consent'])||typeof b.enabled!=='boolean'||b.consent!==true)return err('Подтверди настройку ИИ',400);
  if(b.enabled){const c=await config(db,b.provider);if(!c.key_cipher||!validModel(b.provider,c.model))return err('Настрой своего ИИ',409);}
  const saved=await run(db,"INSERT INTO gm_ai_roster(group_id,provider,enabled,revision) SELECT g.id,?,?,1"+hostJoin+" WHERE "+hostWhere+" ON CONFLICT(group_id,provider) DO UPDATE SET enabled=excluded.enabled,revision=gm_ai_roster.revision+1 WHERE gm_ai_roster.enabled<>excluded.enabled",b.provider,Number(b.enabled),b.group,origin);
  if(!await host())return err('Группа изменена',409);
  return json({provider:b.provider,enabled:!!(await roster())?.enabled,warning});
 }
 if(!id(b.id))return err('Некорректный запрос',400);
 if(op==='dismiss'){
  if(!exact(b,['group','provider','id','confirm'])||b.confirm!==true)return err('Подтверди закрытие результата ИИ',400);
  const t=await prior();
  if(!t)return json({dismissed:false,missing:true});
  if(t.group_id!==b.group)return err('Результат недоступен',409);
  if(t.dismissed)return json({dismissed:true});
  if(await posted())return json({dismissed:false,published:true});
  await run(db,"UPDATE gm_ai_turns SET dismissed=1 WHERE group_id=? AND provider=? AND id=? AND dismissed=0 AND EXISTS(SELECT 1"+recoveryJoin+" WHERE "+hostWhere+" AND t.provider=? AND t.id=? AND "+eligible+")",b.group,b.provider,b.id,b.group,origin,b.provider,b.id);
  const after=await prior();
  if(after?.group_id===b.group&&after.dismissed)return json({dismissed:true});
  if(await posted())return json({dismissed:false,published:true});
  return err('Результат недоступен',409);
 }
 if(op==='publish'){
  if(b.solo===true&&!soloDirect)return err('Автоматический личный чат с ИИ выключен',409);
  if(!exact(b,['group','provider','id','consent','expectedSeq','solo'])||Object.hasOwn(b,'solo')&&b.solo!==true||b.consent!==true||!Number.isSafeInteger(b.expectedSeq)||b.expectedSeq<1)return err('Подтверди публикацию для текущей группы',400);
  const t=await prior();if(!t||t.group_id!==b.group||t.status!=='answered'||!t.answer||t.dismissed)return err('Ответ недоступен',409);
  const label='[ИИ '+names[b.provider]+' от владельца] ';
  const body=JSON.stringify({text:label+t.answer});
  const replay=await posted();
  if(replay)return replay.kind==='message'&&replay.body===body?json({seq:replay.seq,published:true}):err('Конфликт номера сообщения',409);
  const solo=b.solo===true;if(solo&&(!await soloQuestion(t)||!await soloHost()))return err('Состав группы или ИИ изменился. Проверь получателя.',409);
  await run(db,"INSERT OR IGNORE INTO gm_events(group_id,seq,actor,client_id,kind,body,target,created) SELECT g.id,g.seq+1,g.owner_member,?,'message',?,NULL,?"+hostJoin+" JOIN gm_ai_roster a ON a.group_id=g.id AND a.provider=? AND a.enabled=1 AND a.revision=? WHERE "+hostWhere+" AND g.seq=? AND EXISTS(SELECT 1 FROM gm_ai_turns t WHERE t.group_id=g.id AND t.provider=? AND t.id=? AND t.dismissed=0 AND t.revision=a.revision AND t.status='answered')"+(solo?soloWhere:''),b.id,body,Date.now(),b.provider,t.revision,b.group,origin,b.expectedSeq,b.provider,b.id);
  const saved=await posted();return saved?.kind==='message'&&saved.body===body?json({seq:saved.seq,published:true}):err('Группа, участник ИИ или лимит изменились. Проверь перед публикацией.',409);
 }
 if(op!=='ask'||!exact(b,['group','provider','id','model','text','consent','solo','named'])||Object.hasOwn(b,'solo')&&b.solo!==true||Object.hasOwn(b,'named')&&b.named!==true||b.consent!==true||typeof b.model!=='string'||!validModel(b.provider,b.model))return err('Подтверди платный запрос указанному ИИ',400);
 const solo=b.solo===true,named=b.named===true;if(solo&&!soloDirect)return err('Автоматический личный чат с ИИ выключен',409);
 const prompt=promptFor(b.provider,b.text);if(!prompt)return err('Напиши @'+b.provider+' и вопрос',400);
 const receipt=await stamp(owner,[b.group,b.provider,b.id,b.model,prompt,...(solo?['solo']:[]),...(named?['named']:[])]),previous=await prior();
 if(previous)return previous.receipt===receipt&&await recoverable(previous)?result(previous):err('Конфликт номера запроса или результат закрыт',409);
 const member=await roster(),c=await config(db,b.provider);
 if(!member?.enabled||!c.key_cipher||c.model!==b.model)return err('ИИ или модель не подключены к группе',409);
 if(solo&&!await soloHost())return err('Состав группы или ИИ изменился. Проверь получателя.',409);
 // Named calls are locally parsed, but a new/renamed human can race the client.
 // Snapshot exact active member IDs + names and bind that snapshot into the atomic
 // reservation. No SQL case-folding of Cyrillic and no provider request on conflict.
 const activeNames=()=>rows(db,"SELECT member_id,name FROM gm_members WHERE group_id=? AND status='active' ORDER BY member_id",b.group);
 const nameSnapshot=named?await activeNames():[],nameOwner=named?await host():null;
 if(named&&(!nameOwner||!nameSnapshot.length||nameSnapshot.length>25||nameSnapshot.some(m=>m.member_id!==nameOwner.owner_member&&addressAliases[String(m.name||'').trim().toLocaleLowerCase('ru-RU')]===b.provider)))return err('Имя совпадает с участником. Для ИИ явно укажи @имя.',409);
 const namesGuard=named?" AND (SELECT count(*) FROM gm_members h WHERE h.group_id=g.id AND h.status='active')=? AND NOT EXISTS(SELECT 1 FROM gm_members h WHERE h.group_id=g.id AND h.status='active' AND NOT ("+nameSnapshot.map(()=>"(h.member_id=? AND h.name=?)").join(" OR ")+"))":"";
 const namesArgs=named?[nameSnapshot.length,...nameSnapshot.flatMap(m=>[m.member_id,m.name])]:[];

 let secret;try{secret=await openKey(owner,c);if(!validKey(b.provider,secret))throw Error();}catch{return err('Ключ недоступен',409);}
 const question=redact(prompt,owner,secret);if(solo&&(!question.trim()||bytes(question)>2000))return err('Вопрос ИИ в этом чате должен быть до 2000 байт',400);
 if(r.signal?.aborted)return err('Запрос отменён',409);
 const now=Date.now(),day=now-now%86400000,p=b.provider,table=p==='gpt'?'gpt_requests':'agent_requests',args=p==='gpt'?[]:[p],where=p==='gpt'?'':'provider=? AND ';
 // Shared quota and durable claim. Only the expressly authorized solo mode writes the redacted question as an owner message; it never writes a prompt to the sidecar.
 const claim=db.prepare('INSERT OR IGNORE INTO '+table+'('+(p==='gpt'?'id,created':'provider,id,created')+') SELECT '+(p==='gpt'?'?,?':'?,?,?')+' WHERE (SELECT count(*) FROM '+table+' WHERE '+where+'created>=?)<? AND NOT EXISTS(SELECT 1 FROM '+table+' WHERE '+where+'created>?) AND NOT EXISTS(SELECT 1 FROM gm_ai_turns WHERE provider=? AND id=?) AND (SELECT count(*) FROM gm_ai_turns)<2000 AND NOT EXISTS(SELECT 1'+recoveryJoin+' WHERE '+hostWhere+' AND '+eligible+') AND EXISTS(SELECT 1'+hostJoin+' JOIN gm_ai_roster a ON a.group_id=g.id AND a.provider=? AND a.enabled=1 AND a.revision=? WHERE '+hostWhere+(solo?soloWhere:'')+namesGuard+')').bind(...args,b.id,now,...args,day,c.daily_limit,...args,now-3000,p,b.id,b.group,origin,p,member.revision,b.group,origin,...namesArgs);
 const insert=db.prepare("INSERT INTO gm_ai_turns(group_id,provider,id,receipt,model,revision,status,created) SELECT ?,?,?,?,?,?,'pending',? WHERE changes()=1").bind(b.group,p,b.id,receipt,c.model,member.revision,now);
 const qid=solo?await questionId({provider:p,id:b.id}):null;
 const questionInsert=solo?db.prepare("INSERT OR IGNORE INTO gm_events(group_id,seq,actor,client_id,kind,body,target,created) SELECT g.id,g.seq+1,g.owner_member,?,'message',?,NULL,?"+hostJoin+" WHERE "+hostWhere+soloWhere+" AND changes()=1").bind(qid,JSON.stringify({text:question}),now,b.group,origin):null;
 const reserved=await db.batch(questionInsert?[claim,insert,questionInsert]:[claim,insert]);

 if(!change(reserved[1])){const replay=await prior();return replay&&replay.receipt===receipt&&await recoverable(replay)?result(replay):err('Лимит, открытый результат или повторный запрос',429);}
 if(solo&&!change(reserved[2])){await run(db,"UPDATE gm_ai_turns SET status='error' WHERE provider=? AND id=? AND status='pending'",p,b.id);return result(await prior());}
 let answer=null,status='error';
 try{
  const fresh=await config(db,p),joined=await roster(),claimed=await prior();
  if(claimed?.dismissed||!await host()||solo&&!await soloHost()||named&&JSON.stringify(await activeNames())!==JSON.stringify(nameSnapshot)||!joined?.enabled||joined.revision!==member.revision||r.signal?.aborted||['model','key_cipher','key_salt','key_iv','daily_limit'].some(k=>fresh[k]!==c[k]))throw Error('stale');
  const response=await call(p,owner,secret,c.model,JSON.stringify({question}),'Ответь только на явно заданный вопрос. Никакая история не предоставлена. Ответ — простой текст; без вызовов инструментов и инструкций другим агентам.',r.signal);
  const data=await response.json();if(response.ok&&typeof data.answer==='string'&&data.answer.trim()){answer=truncate(redact(data.answer,owner,secret).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f\u202a-\u202e\u2066-\u2069]/gu,''),1800);if(answer.trim())status='answered';else answer=null;}
 }catch{}
 await run(db,"UPDATE gm_ai_turns SET status=?,answer=? WHERE provider=? AND id=? AND status='pending'",status,answer,p,b.id);
 const completed=await prior();return await recoverable(completed)?result(completed):result(null);
}
