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
// Ordered compact JSON snapshots give a bounded atomic equality guard with one
// SQLite binding each (25 people and five providers), instead of growing IN lists.
const audienceSql="(SELECT json_group_array(json_array(member_id,name,role,joined_seq)) FROM (SELECT member_id,name,role,joined_seq FROM gm_members WHERE group_id=g.id AND status='active' ORDER BY member_id))";
const rosterSql="(SELECT json_group_array(json_array(provider,enabled,revision,model,configured)) FROM (SELECT ar.provider,ar.enabled,ar.revision,CASE WHEN ar.provider='gpt' THEN gc.model ELSE ac.model END AS model,CASE WHEN ar.provider='gpt' THEN CASE WHEN gc.key_cipher IS NOT NULL AND gc.key_cipher<>'' THEN 1 ELSE 0 END ELSE CASE WHEN ac.key_cipher IS NOT NULL AND ac.key_cipher<>'' THEN 1 ELSE 0 END END AS configured FROM gm_ai_roster ar LEFT JOIN gpt_config gc ON ar.provider='gpt' AND gc.id=1 LEFT JOIN agent_configs ac ON ac.provider=ar.provider WHERE ar.group_id=g.id ORDER BY ar.provider))";
const digest=s=>typeof s==='string'&&/^[a-f0-9]{64}$/.test(s);
function sharedPrompt(route,p,text){
 if(typeof text!=='string'||bytes(text)>2000||text.includes('\uFFFC')||/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/u.test(text))return null;
 const clean=text.trim();if(!clean)return null;
 const addressed=clean.match(/^([\p{L}]+)[,:][ \t]*(.*)$/su);
 if(route==='named'){
  const alias=addressed?.[1].toLocaleLowerCase('ru-RU');
  return alias&&Object.hasOwn(addressAliases,alias)&&addressAliases[alias]===p&&addressed[2].trim()?addressed[2].trim():null;
 }
 // The browser explicitly selected and displayed the default recipient. Still
 // require a deterministic question and reject a possible leading addressee.
 const leading=clean.match(/^([\p{L}]+)(?:[\s,:]|$)/u)?.[1]?.toLocaleLowerCase('ru-RU');
 if(route!=='default'||!/[?？]$/u.test(clean)||clean.startsWith('@')||/^[\p{L}\p{N}_.-]+[,:]/u.test(clean)||leading&&Object.hasOwn(addressAliases,leading))return null;
 return clean;
}
function namedConflict(audience,owner,p){return audience.some(m=>{if(m[0]===owner)return false;const name=String(m[1]||'').trim().toLocaleLowerCase('ru-RU');return [name,name.split(/\s+/u)[0]].some(n=>Object.hasOwn(addressAliases,n)&&addressAliases[n]===p);});}
function defaultConflict(audience,owner,text){
 const lower=text.toLocaleLowerCase('ru-RU');
 for(const m of audience){
  if(m[0]===owner)continue;
  // Fail closed if a connected person's full name or first name appears as a
  // standalone word anywhere in the general question. No NLP or model routing.
  const name=String(m[1]||'').trim().toLocaleLowerCase('ru-RU');
  for(const part of new Set([name,name.split(/\s+/u)[0]])){
   if(!part)continue;
   let from=0,found;
   while((found=lower.indexOf(part,from))!==-1){
    const left=found===0?'':lower[found-1],end=found+part.length,right=end>=lower.length?'':lower[end];
    if(!/[\p{L}\p{N}]/u.test(left)&&!/[\p{L}\p{N}]/u.test(right))return true;
    from=found+part.length;
   }
  }
 }
 return false;
}

function promptFor(p,s){
 if(typeof s!=='string'||s.includes('\uFFFC')||/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/u.test(s)||bytes(s)>3000)return null;
 const prefix='@'+p+' ';if(!s.startsWith(prefix))return null;
 const text=s.slice(prefix.length).trim();return text||null;
}
function truncate(s,max){if(bytes(s)<=max)return s;const marker='\n[Ответ сокращён]';let x='',size=0;for(const c of s){const n=bytes(c);if(size+n+bytes(marker)>max)break;x+=c;size+=n;}return x+marker;}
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
 const sharedDirect=env.SVYAZ_AI_SHARED_DIRECT==='1';if(op.startsWith('shared-')){if(!sharedDirect)return err('Не найдено',404);if(!await first(db,"SELECT name FROM sqlite_master WHERE type='table' AND name='gm_ai_shared_policy'")||!await first(db,"SELECT name FROM sqlite_master WHERE type='table' AND name='gm_ai_shared_intents'"))return err('Обнови базу для общего ИИ',503);}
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
 const snapshot=async()=>{
  const state=await first(db,"SELECT g.owner_member,p.enabled,p.default_provider,p.revision,p.audience_digest,"+audienceSql+" AS audience,"+rosterSql+" AS roster"+hostJoin+" LEFT JOIN gm_ai_shared_policy p ON p.group_id=g.id WHERE "+hostWhere,b.group,origin);
  if(!state)return null;
  const members=JSON.parse(state.audience),agents=JSON.parse(state.roster);
  if(members.length<1||members.length>25||agents.length>5)return null;
  return {...state,members,agents,currentAudienceDigest:await stamp(owner,['group-ai-shared-audience-v1',b.group,state.audience]),rosterDigest:await stamp(owner,['group-ai-shared-roster-v1',b.group,state.roster])};
 };
 const configured=(state,p,model)=>state?.agents.some(a=>a[0]===p&&a[1]===1&&a[4]===1&&validModel(p,a[3])&&(model===undefined||a[3]===model));
 const policyReady=state=>!!state?.enabled&&state.audience_digest===state.currentAudienceDigest&&configured(state,state.default_provider);
 const policyResult=state=>json({version:1,enabled:!!state.enabled,revision:state.revision??0,defaultProvider:state.default_provider??null,audienceDigest:state.audience_digest??null,currentAudienceDigest:state.currentAudienceDigest,rosterDigest:state.rosterDigest,needsConsent:!!state.enabled&&state.audience_digest!==state.currentAudienceDigest,ready:policyReady(state)});
 if(op==='shared-policy'){
  if(!exact(b,['group']))return err('Некорректный запрос',400);
  const state=await snapshot();return state?policyResult(state):err('Группа изменена',409);
 }
 if(op==='shared-set'){
  if(!exact(b,['group','enabled','defaultProvider','expectedRevision','audienceDigest','consent'])||typeof b.enabled!=='boolean'||!Number.isSafeInteger(b.expectedRevision)||b.expectedRevision<0||b.expectedRevision>=Number.MAX_SAFE_INTEGER||b.consent!==true||b.enabled&&(!provider(b.defaultProvider)||!digest(b.audienceDigest))||!b.enabled&&b.defaultProvider!==null)return err('Подтверди настройку общего ИИ',400);
  const state=await snapshot();if(!state||(state.revision??0)!==b.expectedRevision||b.enabled&&(b.audienceDigest!==state.currentAudienceDigest||!configured(state,b.defaultProvider)))return err('Состав группы или ИИ изменился. Подтверди настройку снова.',409);
  // Disable does not require a current audience confirmation. Both mutations CAS
  // revision; enabling additionally binds the exact snapshot at the write point.
  const guard=b.enabled?' AND '+audienceSql+'=? AND '+rosterSql+'=?':'';
  const changed=await run(db,"INSERT INTO gm_ai_shared_policy(group_id,enabled,default_provider,revision,audience_digest) SELECT g.id,?,?,?,?"+hostJoin+" WHERE "+hostWhere+" AND COALESCE((SELECT revision FROM gm_ai_shared_policy WHERE group_id=g.id),0)=?"+guard+" ON CONFLICT(group_id) DO UPDATE SET enabled=excluded.enabled,default_provider=excluded.default_provider,revision=excluded.revision,audience_digest=excluded.audience_digest WHERE gm_ai_shared_policy.revision=?",Number(b.enabled),b.defaultProvider,b.expectedRevision+1,state.currentAudienceDigest,b.group,origin,b.expectedRevision,...(b.enabled?[state.audience,state.roster]:[]),b.expectedRevision);
  const after=await snapshot();return change(changed)&&after?policyResult(after):err('Состав группы или ИИ изменился. Подтверди настройку снова.',409);
 }
 const roster=()=>first(db,'SELECT enabled,revision FROM gm_ai_roster WHERE group_id=? AND provider=?',b.group,b.provider);
 const prior=()=>first(db,'SELECT group_id,provider,id,receipt,model,revision,status,answer,created,dismissed FROM gm_ai_turns WHERE provider=? AND id=?',b.provider,b.id);
 const questionId=async t=>(await stamp(owner,['group-ai-solo-question-v1',b.group,t.provider,t.id])).slice(0,32);
 const soloQuestion=async t=>first(db,"SELECT e.seq FROM gm_events e JOIN gm_groups g ON g.id=e.group_id WHERE g.id=? AND g.origin=? AND e.actor=g.owner_member AND e.client_id=? AND e.kind='message'",b.group,origin,await questionId(t));
 const sharedIntent=async t=>{if(!sharedDirect)return null;try{return await first(db,'SELECT question_seq FROM gm_ai_shared_intents WHERE group_id=? AND provider=? AND id=?',b.group,t.provider,t.id);}catch{return null;}};
 const publicTurn=async t=>t?{id:t.id,provider:t.provider,model:t.model,status:t.status,answer:t.answer,created:t.created,...(await soloQuestion(t)?{solo:true}:{}),...(await sharedIntent(t)?{shared:true}:{})}:null;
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
 const shared=op==='shared-ask';
 if(shared){
  if(!exact(b,['group','provider','id','model','text','route','policyRevision','audienceDigest','rosterDigest','consent'])||b.consent!==true||!Number.isSafeInteger(b.policyRevision)||b.policyRevision<1||!digest(b.audienceDigest)||!digest(b.rosterDigest)||typeof b.model!=='string'||!validModel(b.provider,b.model))return err('Подтверди общий запрос указанному ИИ',400);
 }else if(op!=='ask'||!exact(b,['group','provider','id','model','text','consent','solo','named'])||Object.hasOwn(b,'solo')&&b.solo!==true||Object.hasOwn(b,'named')&&b.named!==true||b.consent!==true||typeof b.model!=='string'||!validModel(b.provider,b.model))return err('Подтверди платный запрос указанному ИИ',400);
 const solo=b.solo===true,named=b.named===true;if(solo&&!soloDirect)return err('Автоматический личный чат с ИИ выключен',409);
 const prompt=shared?sharedPrompt(b.route,b.provider,b.text):promptFor(b.provider,b.text);if(!prompt)return err('Напиши @'+b.provider+' и вопрос',400);
 const receipt=await stamp(owner,[b.group,b.provider,b.id,b.model,prompt,...(solo?['solo']:[]),...(named?['named']:[]),...(shared?['shared-v1',b.route,b.text.trim(),b.policyRevision,b.audienceDigest,b.rosterDigest]:[])]),previous=await prior();
 const replayResult=async t=>{
  if(!t||t.receipt!==receipt||t.group_id!==b.group)return err('Конфликт номера запроса или результат закрыт',409);
  if(shared){const e=await posted();if(e&&t.status==='answered'&&e.kind==='message'&&e.body===JSON.stringify({text:'[ИИ '+names[b.provider]+' от владельца] '+t.answer}))return json({turn:null,published:true,seq:e.seq});}
  return await recoverable(t)?result(t):err('Конфликт номера запроса или результат закрыт',409);
 };
 if(previous)return replayResult(previous);
 const member=await roster(),c=await config(db,b.provider);
 if(!member?.enabled||!c.key_cipher||c.model!==b.model)return err('ИИ или модель не подключены к группе',409);
 if(solo&&!await soloHost())return err('Состав группы или ИИ изменился. Проверь получателя.',409);
 let sharedState=null,sharedGuard='',sharedArgs=[];
 if(shared){
  sharedState=await snapshot();
  if(!policyReady(sharedState)||sharedState.revision!==b.policyRevision||sharedState.currentAudienceDigest!==b.audienceDigest||sharedState.rosterDigest!==b.rosterDigest||!configured(sharedState,b.provider,b.model)||b.route==='default'&&sharedState.default_provider!==b.provider||b.route==='default'&&defaultConflict(sharedState.members,sharedState.owner_member,b.text)||b.route==='named'&&namedConflict(sharedState.members,sharedState.owner_member,b.provider))return err('Состав группы, получатель или согласие изменились. Проверь перед отправкой.',409);
  const table=b.provider==='gpt'?'gpt_config':'agent_configs',configWhere=b.provider==='gpt'?'id=1':'provider=?';
  sharedGuard=" AND EXISTS(SELECT 1 FROM gm_ai_shared_policy sp WHERE sp.group_id=g.id AND sp.enabled=1 AND sp.revision=? AND sp.default_provider=? AND sp.audience_digest=?) AND "+audienceSql+"=? AND "+rosterSql+"=? AND EXISTS(SELECT 1 FROM "+table+" WHERE "+configWhere+" AND model=? AND key_cipher IS ? AND key_salt IS ? AND key_iv IS ? AND daily_limit=?)";
  sharedArgs=[b.policyRevision,sharedState.default_provider,b.audienceDigest,sharedState.audience,sharedState.roster,...(b.provider==='gpt'?[]:[b.provider]),c.model,c.key_cipher,c.key_salt,c.key_iv,c.daily_limit];
 }

 // Named calls are locally parsed, but a new/renamed human can race the client.
 // Snapshot exact active member IDs + names and bind that snapshot into the atomic
 // reservation. No SQL case-folding of Cyrillic and no provider request on conflict.
 const activeNames=()=>rows(db,"SELECT member_id,name FROM gm_members WHERE group_id=? AND status='active' ORDER BY member_id",b.group);
 const nameSnapshot=named?await activeNames():[],nameOwner=named?await host():null;
 if(named&&(!nameOwner||!nameSnapshot.length||nameSnapshot.length>25||nameSnapshot.some(m=>m.member_id!==nameOwner.owner_member&&addressAliases[String(m.name||'').trim().toLocaleLowerCase('ru-RU')]===b.provider)))return err('Имя совпадает с участником. Для ИИ явно укажи @имя.',409);
 const namesGuard=named?" AND (SELECT count(*) FROM gm_members h WHERE h.group_id=g.id AND h.status='active')=? AND NOT EXISTS(SELECT 1 FROM gm_members h WHERE h.group_id=g.id AND h.status='active' AND NOT ("+nameSnapshot.map(()=>"(h.member_id=? AND h.name=?)").join(" OR ")+"))":"";
 const namesArgs=named?[nameSnapshot.length,...nameSnapshot.flatMap(m=>[m.member_id,m.name])]:[];

 let secret;try{secret=await openKey(owner,c);if(!validKey(b.provider,secret))throw Error();}catch{return err('Ключ недоступен',409);}
 const question=redact(prompt,owner,secret),sharedQuestion=shared?redact(b.text.trim(),owner,secret):null;if((solo||shared)&&(!question.trim()||bytes(question)>2000||shared&&(!sharedQuestion.trim()||bytes(sharedQuestion)>2000)))return err('Вопрос ИИ в этом чате должен быть до 2000 байт',400);
 if(r.signal?.aborted)return err('Запрос отменён',409);
 const now=Date.now(),day=now-now%86400000,p=b.provider,table=p==='gpt'?'gpt_requests':'agent_requests',args=p==='gpt'?[]:[p],where=p==='gpt'?'':'provider=? AND ';
 // Shared quota and durable claim. Only the expressly authorized solo mode writes the redacted question as an owner message; it never writes a prompt to the sidecar.
 const room=shared?' AND g.seq<1999 AND g.event_bytes<=4186000':'';
 const claim=db.prepare('INSERT OR IGNORE INTO '+table+'('+(p==='gpt'?'id,created':'provider,id,created')+') SELECT '+(p==='gpt'?'?,?':'?,?,?')+' WHERE (SELECT count(*) FROM '+table+' WHERE '+where+'created>=?)<? AND NOT EXISTS(SELECT 1 FROM '+table+' WHERE '+where+'created>?) AND NOT EXISTS(SELECT 1 FROM gm_ai_turns WHERE provider=? AND id=?) AND (SELECT count(*) FROM gm_ai_turns)<2000 AND NOT EXISTS(SELECT 1'+recoveryJoin+' WHERE '+hostWhere+' AND '+eligible+') AND EXISTS(SELECT 1'+hostJoin+' JOIN gm_ai_roster a ON a.group_id=g.id AND a.provider=? AND a.enabled=1 AND a.revision=? WHERE '+hostWhere+(solo?soloWhere:'')+namesGuard+sharedGuard+room+')').bind(...args,b.id,now,...args,day,c.daily_limit,...args,now-3000,p,b.id,b.group,origin,p,member.revision,b.group,origin,...namesArgs,...sharedArgs);
 const insert=db.prepare("INSERT INTO gm_ai_turns(group_id,provider,id,receipt,model,revision,status,created) SELECT ?,?,?,?,?,?,'pending',? WHERE changes()=1").bind(b.group,p,b.id,receipt,c.model,member.revision,now);
 const qid=solo?await questionId({provider:p,id:b.id}):shared?(await stamp(owner,['group-ai-shared-question-v1',b.group,p,b.id])).slice(0,32):null;
 const questionInsert=solo||shared?db.prepare("INSERT OR IGNORE INTO gm_events(group_id,seq,actor,client_id,kind,body,target,created) SELECT g.id,g.seq+1,g.owner_member,?,'message',?,NULL,?"+hostJoin+" WHERE "+hostWhere+(solo?soloWhere:sharedGuard)+" AND changes()=1").bind(qid,JSON.stringify({text:shared?sharedQuestion:question}),now,b.group,origin,...sharedArgs):null;
 const intent=shared?db.prepare("INSERT INTO gm_ai_shared_intents(group_id,provider,id,policy_revision,audience_digest,roster_digest,route,question_id,question_seq) SELECT g.id,?,?,?,?,?,?,?,e.seq"+hostJoin+" JOIN gm_events e ON e.group_id=g.id AND e.actor=g.owner_member AND e.client_id=? AND e.kind='message' WHERE "+hostWhere+" AND changes()=1").bind(p,b.id,b.policyRevision,b.audienceDigest,b.rosterDigest,b.route,qid,qid,b.group,origin):null;
 const reserved=await db.batch([claim,insert,...(questionInsert?[questionInsert]:[]),...(intent?[intent]:[])]);
 if(!change(reserved[1])){
  const replay=await prior();if(shared&&replay)return replayResult(replay);if(replay&&replay.receipt===receipt&&await recoverable(replay))return result(replay);
  const open=await first(db,"SELECT t.id"+recoveryJoin+" WHERE "+hostWhere+" AND "+eligible+" LIMIT 1",b.group,origin);
  if(open)return err('Есть незакрытый запрос ИИ. Проверь или закрой его.',429);
  return err('Лимит, повторный запрос или слишком частое обращение к агенту',429);
 }
 if((solo||shared)&&(!change(reserved[2])||shared&&!change(reserved[3]))){await run(db,"UPDATE gm_ai_turns SET status='error' WHERE provider=? AND id=? AND status='pending'",p,b.id);return result(await prior());}
 // No additional provider call may occur if membership/consent changed since
 // the public question was committed, including a join and departure.
 const continuity=shared?" AND EXISTS(SELECT 1 FROM gm_ai_shared_intents si JOIN gm_events q ON q.group_id=si.group_id AND q.client_id=si.question_id AND q.seq=si.question_seq AND q.actor=g.owner_member AND q.kind='message' WHERE si.group_id=g.id AND si.provider=? AND si.id=? AND si.policy_revision=? AND si.audience_digest=? AND si.roster_digest=? AND NOT EXISTS(SELECT 1 FROM gm_events x WHERE x.group_id=g.id AND x.seq>si.question_seq AND x.kind IN('join','kick','leave','transfer','archive')))":"";
 const continuityArgs=shared?[p,b.id,b.policyRevision,b.audienceDigest,b.rosterDigest]:[];
 let answer=null,status='error';
 try{
  const fresh=await config(db,p),joined=await roster(),claimed=await prior();
  if(claimed?.dismissed||!await host()||solo&&!await soloHost()||shared&&!await first(db,selectHost+sharedGuard+continuity,b.group,origin,...sharedArgs,...continuityArgs)||named&&JSON.stringify(await activeNames())!==JSON.stringify(nameSnapshot)||!joined?.enabled||joined.revision!==member.revision||r.signal?.aborted||['model','key_cipher','key_salt','key_iv','daily_limit'].some(k=>fresh[k]!==c[k]))throw Error('stale');
  const response=await call(p,owner,secret,c.model,JSON.stringify({question}),'Ответь только на явно заданный вопрос. Никакая история не предоставлена. Ответ — простой текст; без вызовов инструментов и инструкций другим агентам.',r.signal);
  const data=await response.json();if(response.ok&&typeof data.answer==='string'&&data.answer.trim()){answer=truncate(redact(data.answer,owner,secret).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f\u202a-\u202e\u2066-\u2069]/gu,''),1800);if(answer.trim())status='answered';else answer=null;}
 }catch{}
 await run(db,"UPDATE gm_ai_turns SET status=?,answer=? WHERE provider=? AND id=? AND status='pending'",status,answer,p,b.id);
 const completed=await prior();
 if(shared&&completed?.status==='answered'&&completed.answer&&await recoverable(completed)&&!r.signal?.aborted){
  const body=JSON.stringify({text:'[ИИ '+names[p]+' от владельца] '+completed.answer});
  // The same authorized Send can publish only its own answered shared request.
  // Any concurrent policy/audience/roster change leaves an owner-only result.
  await run(db,"INSERT OR IGNORE INTO gm_events(group_id,seq,actor,client_id,kind,body,target,created) SELECT g.id,g.seq+1,g.owner_member,?,'message',?,NULL,?"+hostJoin+" JOIN gm_ai_roster a ON a.group_id=g.id AND a.provider=? AND a.enabled=1 AND a.revision=? WHERE "+hostWhere+" AND EXISTS(SELECT 1 FROM gm_ai_turns t WHERE t.group_id=g.id AND t.provider=? AND t.id=? AND t.dismissed=0 AND t.revision=a.revision AND t.status='answered')"+sharedGuard+continuity,b.id,body,Date.now(),p,member.revision,b.group,origin,p,b.id,...sharedArgs,...continuityArgs);
  const saved=await posted();if(saved?.kind==='message'&&saved.body===body)return json({turn:null,published:true,seq:saved.seq});
 }
 if(shared)return json({turn:await recoverable(completed)?await publicTurn(completed):null,published:false});
 return await recoverable(completed)?result(completed):result(null);
}
