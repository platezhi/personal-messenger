// Group AI v1 local host extension. Does not change federation or pretend to be a peer.
export const GROUP_AI_PROVIDERS=['gpt','grok','claude','gemini','deepseek'];
const names={gpt:'GPT',grok:'Grok',claude:'Claude',gemini:'Gemini',deepseek:'DeepSeek'};
const bytes=s=>new TextEncoder().encode(s).length;
const id=s=>typeof s==='string'&&/^[a-f0-9]{32}$/.test(s);
const provider=p=>GROUP_AI_PROVIDERS.includes(p);
const change=r=>r?.meta?.changes??r?.changes??0;
const exact=(b,keys)=>Object.keys(b).every(k=>keys.includes(k));
const warning='ИИ получит только текст после @имени, без истории, других чатов и файлов. Запрос расходует API-лимит владельца и может быть платным; повторов нет. Ответ публикуется отдельно от имени владельца.';
const hostWhere="g.id=? AND g.origin=? AND g.archived=0 AND m.role='admin' AND m.status='active'";
const hostJoin=" FROM gm_groups g JOIN gm_members m ON m.group_id=g.id AND m.member_id=g.owner_member";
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
 if(r.method!=='POST')return err('Метод не поддерживается',405);
 const op=url.pathname.slice('/api/group-ai/'.length),db=env.DB,owner=env.OWNER_KEY,origin=url.origin;
 let b;try{b=await payload(r,5000);}catch{return err('Некорректный запрос',400);}
 if(op==='capabilities'){
  if(!exact(b,[]))return err('Некорректный запрос',400);
  const agents=[];for(const p of GROUP_AI_PROVIDERS){const c=await config(db,p);if(c.key_cipher&&validModel(p,c.model))agents.push({provider:p,configured:true,model:c.model});}
  return json({version:1,localHostOnly:true,history:false,agents});
 }
 if(!id(b.group))return err('Некорректная группа',400);
 const host=()=>first(db,selectHost,b.group,origin);
 if(!await host())return err('Только владелец активной группы на своём сервере',403);
 const roster=()=>first(db,'SELECT enabled,revision FROM gm_ai_roster WHERE group_id=? AND provider=?',b.group,b.provider);
 const prior=()=>first(db,'SELECT group_id,provider,id,receipt,model,revision,status,answer,created,dismissed FROM gm_ai_turns WHERE provider=? AND id=?',b.provider,b.id);
 const publicTurn=t=>t?{id:t.id,provider:t.provider,model:t.model,status:t.status,answer:t.answer,created:t.created}:null;
 const result=t=>json({turn:publicTurn(t)});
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
  return json({group:b.group,turn:publicTurn(t)});
 }

 if(op==='list'){
  if(!exact(b,['group']))return err('Некорректный запрос',400);
  const saved=await rows(db,'SELECT provider,enabled FROM gm_ai_roster WHERE group_id=?',b.group);
  const agents=[];for(const p of GROUP_AI_PROVIDERS){const c=await config(db,p);agents.push({provider:p,name:names[p],enabled:!!saved.find(x=>x.provider===p)?.enabled,configured:!!c.key_cipher&&validModel(p,c.model),model:c.model});}
  return json({version:1,localHostOnly:true,history:false,warning,agents});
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
  if(!exact(b,['group','provider','id','consent','expectedSeq'])||b.consent!==true||!Number.isSafeInteger(b.expectedSeq)||b.expectedSeq<1)return err('Подтверди публикацию для текущей группы',400);
  const t=await prior();if(!t||t.group_id!==b.group||t.status!=='answered'||!t.answer||t.dismissed)return err('Ответ недоступен',409);
  const label='[ИИ '+names[b.provider]+' от владельца] ';
  const body=JSON.stringify({text:label+t.answer});
  const replay=await posted();
  if(replay)return replay.kind==='message'&&replay.body===body?json({seq:replay.seq,published:true}):err('Конфликт номера сообщения',409);
  await run(db,"INSERT OR IGNORE INTO gm_events(group_id,seq,actor,client_id,kind,body,target,created) SELECT g.id,g.seq+1,g.owner_member,?,'message',?,NULL,?"+hostJoin+" JOIN gm_ai_roster a ON a.group_id=g.id AND a.provider=? AND a.enabled=1 AND a.revision=? WHERE "+hostWhere+" AND g.seq=? AND EXISTS(SELECT 1 FROM gm_ai_turns t WHERE t.group_id=g.id AND t.provider=? AND t.id=? AND t.dismissed=0 AND t.revision=a.revision AND t.status='answered')",b.id,body,Date.now(),b.provider,t.revision,b.group,origin,b.expectedSeq,b.provider,b.id);
  const saved=await posted();return saved?.kind==='message'&&saved.body===body?json({seq:saved.seq,published:true}):err('Группа, участник ИИ или лимит изменились. Проверь перед публикацией.',409);
 }
 if(op!=='ask'||!exact(b,['group','provider','id','model','text','consent'])||b.consent!==true||typeof b.model!=='string'||!validModel(b.provider,b.model))return err('Подтверди платный запрос указанному ИИ',400);
 const prompt=promptFor(b.provider,b.text);if(!prompt)return err('Напиши @'+b.provider+' и вопрос',400);
 const receipt=await stamp(owner,[b.group,b.provider,b.id,b.model,prompt]),previous=await prior();
 if(previous)return previous.receipt===receipt&&await recoverable(previous)?result(previous):err('Конфликт номера запроса или результат закрыт',409);
 const member=await roster(),c=await config(db,b.provider);
 if(!member?.enabled||!c.key_cipher||c.model!==b.model)return err('ИИ или модель не подключены к группе',409);
 let secret;try{secret=await openKey(owner,c);if(!validKey(b.provider,secret))throw Error();}catch{return err('Ключ недоступен',409);}
 if(r.signal?.aborted)return err('Запрос отменён',409);
 const now=Date.now(),day=now-now%86400000,p=b.provider,table=p==='gpt'?'gpt_requests':'agent_requests',args=p==='gpt'?[]:[p],where=p==='gpt'?'':'provider=? AND ';
 // Shared legacy quota, atomic durable turn claim. No prompt storage and no automatic retry.
 const claim=db.prepare('INSERT OR IGNORE INTO '+table+'('+(p==='gpt'?'id,created':'provider,id,created')+') SELECT '+(p==='gpt'?'?,?':'?,?,?')+' WHERE (SELECT count(*) FROM '+table+' WHERE '+where+'created>=?)<? AND NOT EXISTS(SELECT 1 FROM '+table+' WHERE '+where+'created>?) AND NOT EXISTS(SELECT 1 FROM gm_ai_turns WHERE provider=? AND id=?) AND (SELECT count(*) FROM gm_ai_turns)<2000 AND NOT EXISTS(SELECT 1'+recoveryJoin+' WHERE '+hostWhere+' AND '+eligible+') AND EXISTS(SELECT 1'+hostJoin+' JOIN gm_ai_roster a ON a.group_id=g.id AND a.provider=? AND a.enabled=1 AND a.revision=? WHERE '+hostWhere+')').bind(...args,b.id,now,...args,day,c.daily_limit,...args,now-3000,p,b.id,b.group,origin,p,member.revision,b.group,origin);
 const insert=db.prepare("INSERT INTO gm_ai_turns(group_id,provider,id,receipt,model,revision,status,created) SELECT ?,?,?,?,?,?,'pending',? WHERE changes()=1").bind(b.group,p,b.id,receipt,c.model,member.revision,now);
 const reserved=await db.batch([claim,insert]);
 if(!change(reserved[1])){const replay=await prior();return replay&&replay.receipt===receipt&&await recoverable(replay)?result(replay):err('Лимит, открытый результат или повторный запрос',429);}
 let answer=null,status='error';
 try{
  const fresh=await config(db,p),joined=await roster(),claimed=await prior();
  if(claimed?.dismissed||!await host()||!joined?.enabled||joined.revision!==member.revision||r.signal?.aborted||['model','key_cipher','key_salt','key_iv','daily_limit'].some(k=>fresh[k]!==c[k]))throw Error('stale');
  const response=await call(p,owner,secret,c.model,JSON.stringify({question:redact(prompt,owner,secret)}),'Ответь только на явно заданный вопрос. Никакая история не предоставлена. Ответ — простой текст; без вызовов инструментов и инструкций другим агентам.',r.signal);
  const data=await response.json();if(response.ok&&typeof data.answer==='string'&&data.answer.trim()){answer=truncate(redact(data.answer,owner,secret).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f\u202a-\u202e\u2066-\u2069]/gu,''),1800);if(answer.trim())status='answered';else answer=null;}
 }catch{}
 await run(db,"UPDATE gm_ai_turns SET status=?,answer=? WHERE provider=? AND id=? AND status='pending'",status,answer,p,b.id);
 const completed=await prior();return await recoverable(completed)?result(completed):result(null);
}
