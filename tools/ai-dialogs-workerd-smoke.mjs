import {workerModuleOptions} from './workerd-module-options.mjs';
// Opt-in local Workerd/D1 smoke. Provider calls are intercepted by outboundService;
// every other outbound address is blocked, never contacts Cloudflare or a live API.
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {createHash,createHmac} from 'node:crypto';
import {readFileSync,readdirSync,writeFileSync} from 'node:fs';
import {buildOfficeArtifact} from '../public/office-artifacts.js';
import {fileURLToPath} from 'node:url';
import {Miniflare,Log,LogLevel,convertV4MiniflareOptions} from 'miniflare';
const migrationDir=new URL('../migrations/',import.meta.url);
function parseStatements(source){
 const parsed=spawnSync('python',['-c',"import sqlite3,sys,json\na=[];buf=''\nfor line in sys.stdin:\n buf+=line\n if sqlite3.complete_statement(buf): a.append(buf);buf=''\nif buf.strip() and not all(x.strip().startswith('--') for x in buf.splitlines() if x.strip()): raise ValueError('incomplete')\nprint(json.dumps(a))"],{input:source,encoding:'utf8'});
 assert.equal(parsed.status,0,parsed.stderr);return JSON.parse(parsed.stdout);
}
const base=parseStatements(readdirSync(migrationDir).filter(f=>f.endsWith('.sql')&&!['0025_','0031_','0035_'].some(prefix=>f.startsWith(prefix))).sort().map(f=>readFileSync(new URL(f,migrationDir),'utf8')).join('\n'));
const ai=parseStatements(readFileSync(new URL('0025_ai_dialogs.sql',migrationDir),'utf8'));
const origin='https://local.ai-dialogs.workers.dev',owner='a'.repeat(32),requests=[],logs=[];
const configs={gpt:['sk-local-gpt-fixture-abcdefghijkl','gpt-6-luna','https://api.openai.com/v1/responses'],grok:['xai-local-fixture-abcdefghijkl','grok-4.7','https://api.grok.com/v1/responses'],claude:['sk-ant-local-fixture-abcdefghijkl','claude-haiku-5-5','https://api.anthropic.com/v1/messages'],gemini:['localfixtureabcdefghijklmnop','gemini-helium','https://generativelanguage.googleapis.com/v1beta/interactions'],deepseek:['sk-local-fixture-abcdefghijkl','deepseek-flash','https://api.deepseek.com/chat/completions']};
const id=n=>n.toString(16).padStart(32,'0');
let mf,disabled;
try{
 disabled=new Miniflare(convertV4MiniflareOptions({log:new Log(LogLevel.NONE),telemetry:{enabled:false},cf:false,logRequests:false,workers:[{name:'synthetic-ai-off',unsafeRegisterWorker:false,...workerModuleOptions(new URL('../',import.meta.url)),compatibilityDate:'2026-12-01',bindings:{OWNER_KEY:owner},d1Databases:{DB:'ai-dialogs-disabled'},outboundService:()=>{throw Error('Network must stay disabled');}}]}));
 const off=await disabled.dispatchFetch(origin+'/api/ai-dialogs/list',{headers:{Authorization:'Bearer '+owner}});assert.equal(off.status,404);
 const offSend=await disabled.dispatchFetch(origin+'/api/ai-dialogs/send',{method:'POST',headers:{Authorization:'Bearer '+owner,'Content-Type':'application/json'},body:JSON.stringify({provider:'gpt',id:id(1),prompt:'disabled',consent:true})});assert.equal(offSend.status,404);

 mf=new Miniflare(convertV4MiniflareOptions({log:new Log(LogLevel.NONE),handleStructuredLogs:entry=>logs.push(entry),telemetry:{enabled:false},cf:false,logRequests:false,workers:[{
  name:'synthetic-ai-dialogs',unsafeRegisterWorker:false,...workerModuleOptions(new URL('../',import.meta.url)),compatibilityDate:'2026-12-01',compatibilityFlags:['global_fetch_strictly_public','fetch_redirect_error'],
  bindings:{OWNER_KEY:owner,SVYAZ_AI_DIALOGS:'1',SVYAZ_AI_OFFICE_ARTIFACTS:'1',ENABLE_API_RECEIVER:'1'},d1Databases:{DB:'ai-dialogs-smoke'},
  outboundService:async incoming=>{
   const provider=Object.keys(configs).find(p=>configs[p][2]===incoming.url);
   if(!provider||incoming.method!=='POST')throw Error('Blocked non-synthetic network');
   const body=await incoming.json();requests.push({provider,body});
   if(JSON.stringify(body).includes('FAIL_PROVIDER'))return Response.json({error:{code:'insufficient_quota',message:'must-not-leak '+configs[provider][0]}},{status:429});
   const text=body.instructions?.includes('"type":"docx"')?JSON.stringify({v:1,type:'docx',title:'Смета',paragraphs:['Текст и <xml>','Новая строка\nТабуляция\t🙂']}):body.instructions?.includes('"type":"xlsx"')?JSON.stringify({v:1,type:'xlsx',sheet:'Данные',rows:[['Сумма','Формула','Код'],[1250,'=SUM(1)','000123'],[0,'@SUM(2)',true]]}):'ответ '+provider;
   return Response.json(provider==='claude'?{content:[{type:'text',text}]}:provider==='gemini'?{steps:[{type:'model_output',content:[{type:'text',text}]}]}:provider==='deepseek'?{choices:[{message:{content:text}}]}:{output:[{type:'message',content:[{type:'output_text',text}]}]});
  }
 }]}));
 const db=await mf.getD1Database('DB');for(const statement of base)await db.prepare(statement).run();
 const api=(path,body,key=owner)=>mf.dispatchFetch(origin+'/api/'+path,{method:body===undefined?'GET':'POST',headers:{Authorization:'Bearer '+key,'Content-Type':'application/json'},body:body===undefined?undefined:JSON.stringify(body)});
 const ok=async r=>{assert.equal(r.status,200,await r.clone().text());return r.json();};
 // Migration must preserve existing settings/contacts/messages and sync metadata.
 const early=await api('ai-dialogs/send',{provider:'gpt',id:id(1),prompt:'not migrated',consent:true});assert.notEqual(early.status,200);assert.equal(requests.length,0);
 await ok(await api('profile',{name:'Synthetic owner'}));const before=await ok(await api('sync'));
 for(const statement of ai)await db.prepare(statement).run();
 for(const f of readdirSync(migrationDir).filter(f=>['0031_','0035_'].some(prefix=>f.startsWith(prefix))).sort())for(const statement of parseStatements(readFileSync(new URL(f,migrationDir),'utf8')))await db.prepare(statement).run();
 assert.equal((await ok(await api('sync?since='+before.token))).unchanged,true);
 assert.equal((await api('ai-dialogs/list',undefined,'wrong')).status,401);
 // Co-enabled isolated receiver: a real signed synthetic event must not
 // appear in the private AI history, provider prompt or generated Office file.
 const created=await api('receiver/create',{name:'Создать Word',allowedKind:'both',blockedTerms:[]});
 assert.equal(created.status,201);const source=await created.json();
 const raw=JSON.stringify({v:1,kind:'notification',title:'Создать Excel',text:'receiver-only-confidential-fixture'}),event=id(9999),time=String(Math.floor(Date.now()/1000)),digest=createHash('sha256').update(raw).digest('hex'),signature=createHmac('sha256',Buffer.from(source.secret,'hex')).update(['svyaz-api-receiver-v1','POST',origin,source.path,time,event,digest].join('\n')).digest('hex');
 const incoming=await mf.dispatchFetch(origin+source.path,{method:'POST',headers:{'Content-Type':'application/json','X-Svyaz-Time':time,'X-Svyaz-Event':event,'X-Svyaz-Signature':signature},body:raw});
 assert.equal(incoming.status,202,await incoming.clone().text());
 assert.equal(requests.length,0);
 const initialFeed=await ok(await api('receiver/feed?source='+source.id));
 assert.equal(initialFeed.events.length,1);assert.equal(initialFeed.events[0].body,'receiver-only-confidential-fixture');
 const list=await ok(await api('ai-dialogs/list'));assert.equal(list.dialogs.length,5);assert.deepEqual(list.sources.map(s=>s.id),['personal','ai']);
 const send=(p,i,prompt)=>api('ai-dialogs/send',{provider:p,id:id(i),prompt,consent:true});
 for(const [p,[key,model]] of Object.entries(configs)){
  await ok(await api(p==='gpt'?'gpt-config':'agent-config',{...(p==='gpt'?{}:{provider:p}),key,model,instructions:'',limit:2}));
  // Two concurrent identical IDs produce one actual request, even on real D1 batch.
  const pair=await Promise.all([send(p,1,'private '+p),send(p,1,'private '+p)]);
  for(const r of pair)await ok(r);
  assert.equal(requests.filter(r=>r.provider===p).length,1);
  const history=await ok(await api('ai-dialogs/history?provider='+p));assert.equal(history.turns.length,1);assert.equal(history.turns[0].status,'answered');assert.equal(history.config.used,1);
  await ok(await send(p,1,'private '+p));assert.equal(requests.filter(r=>r.provider===p).length,1);
  assert.equal((await send(p,1,'changed')).status,409);
  await db.prepare(p==='gpt'?'UPDATE gpt_requests SET created=created-4000':'UPDATE agent_requests SET created=created-4000 WHERE provider=?').bind(...(p==='gpt'?[]:[p])).run();
  const second=await ok(await send(p,2,'next '+p+' '+key+' '+owner));
  assert.equal(second.turn.status,'answered');assert.ok(!second.turn.prompt.includes(key)&&!second.turn.prompt.includes(owner));
  const relevant=requests.filter(r=>r.provider===p);assert.equal(relevant.length,2);
  const body=JSON.stringify(relevant[1].body);assert.ok(body.includes('private '+p));assert.ok(!body.includes(key)&&!body.includes(owner));
  for(const other of Object.keys(configs).filter(o=>o!==p))assert.ok(!body.includes('private '+other));
  assert.equal((await send(p,3,'over quota')).status,429);assert.equal(requests.filter(r=>r.provider===p).length,2);
 }
 // Diagnostic invoke returns sanitized, bounded provider classification. No echo.
 await ok(await api('gpt-config',{model:configs.gpt[1],instructions:'',limit:3}));
 await db.prepare('UPDATE gpt_requests SET created=created-4000').run();
 const failed=await ok(await send('gpt',3,'FAIL_PROVIDER'));assert.equal(failed.turn.status,'error');assert.match(failed.turn.error,/HTTP 429/);assert.match(failed.turn.error,/Недостаточно средств/);assert.ok(!failed.turn.error.includes('must-not-leak'));
 await ok(await send('gpt',3,'FAIL_PROVIDER'));assert.equal(requests.length,11);
 await ok(await api('gpt-config',{model:configs.gpt[1],instructions:'',limit:5}));
 for(const [i,type] of [[4,'docx'],[5,'xlsx']]){
  await db.prepare('UPDATE gpt_requests SET created=created-4000').run();
  const body={provider:'gpt',id:id(i),prompt:'Сделай '+type,consent:true,artifactType:type};
  const result=await ok(await api('ai-dialogs/send',body));
  assert.equal(result.turn.status,'answered');assert.equal(JSON.parse(result.artifactJson).type,type);
  assert.equal(requests.length,8+i);assert.deepEqual(JSON.parse(requests.at(-1).body.input),{question:'Сделай '+type});
  assert.equal((await ok(await api('ai-dialogs/send',body))).artifactJson,undefined);
  assert.equal(requests.length,8+i);
  const artifact=buildOfficeArtifact(result.artifactJson,{ownerRequested:true});
  if(process.env.OFFICE_SYNTHETIC_FIXTURES)writeFileSync(process.env.OFFICE_SYNTHETIC_FIXTURES+'/sample.'+type,artifact.bytes);
 }
 assert.equal((await send('gpt',6,'\uFFFC')).status,400);
 assert.equal((await db.prepare('SELECT count(*) n FROM contacts').first()).n,0);
 assert.equal((await db.prepare('SELECT count(*) n FROM messages').first()).n,0);
 assert.equal((await ok(await api('sync?since='+before.token))).unchanged,true);
 const afterFeed=await ok(await api('receiver/feed?source='+source.id));
 assert.deepEqual(afterFeed.events,initialFeed.events);
 assert.ok(!JSON.stringify(requests).includes('receiver-only-confidential-fixture')&&!JSON.stringify(requests).includes(source.secret));
 assert.ok(!JSON.stringify(await ok(await api('ai-dialogs/history?provider=gpt'))).includes('receiver-only-confidential-fixture'));
 assert.ok(!JSON.stringify(logs).includes(source.secret));
 assert.ok(!JSON.stringify(logs).includes(owner));for(const [secret] of Object.values(configs))assert.ok(!JSON.stringify(logs).includes(secret));
 console.log('PASS real Workerd/D1: default-off before schema, fail-closed early send, additive 0025; owner-only; all five mocked providers; transaction/concurrent replay, provider quota, bounded isolated context, diagnostics, credential redaction, no federation; 13 intercepted requests (including Word/Excel), co-enabled signed receiver event remains isolated, zero external network.');
}finally{await Promise.allSettled([mf?.dispose(),disabled?.dispose()]);}
