// Synthetic local Workerd/D1 only. Every outbound address except the five
// fixed provider fixtures is rejected; no real provider account or data.
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {spawnSync} from 'node:child_process';
import {readFileSync,readdirSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {Miniflare,Log,LogLevel,convertV4MiniflareOptions} from 'miniflare';
const dir=new URL('../migrations/',import.meta.url);
const sql=readdirSync(dir).filter(x=>x.endsWith('.sql')).sort().map(f=>readFileSync(new URL(f,dir),'utf8')).join('\n');
const parsed=spawnSync('python',['-c',"import sqlite3,sys,json\na=[];buf=''\nfor line in sys.stdin:\n buf+=line\n if sqlite3.complete_statement(buf): a.append(buf);buf=''\nif buf.strip() and not all(x.strip().startswith('--') for x in buf.splitlines() if x.strip()): raise ValueError('incomplete')\nprint(json.dumps(a))"],{input:sql,encoding:'utf8'});assert.equal(parsed.status,0,parsed.stderr);
const schema=JSON.parse(parsed.stdout);
const owner='a'.repeat(32),origin='https://analysis-fixture.workers.dev',calls=[],logs=[];
const configs={gpt:['sk-local-gpt-fixture-abcdefghijkl','gpt-6-luna','https://api.openai.com/v1/responses'],grok:['xai-local-fixture-abcdefghijkl','grok-4.7','https://api.grok.com/v1/responses'],claude:['sk-ant-local-fixture-abcdefghijkl','claude-haiku-5-5','https://api.anthropic.com/v1/messages'],gemini:['localfixtureabcdefghijklmnop','gemini-helium','https://generativelanguage.googleapis.com/v1beta/interactions'],deepseek:['sk-local-fixture-abcdefghijkl','deepseek-flash','https://api.deepseek.com/chat/completions']};
const id=n=>n.toString(16).padStart(32,'0');
const small=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGP4z8AAAAMBAQDJ/pLvAAAAAElFTkSuQmCC','base64');
const grokPng=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAACAAAAAQCAIAAAD4YuoOAAAAIElEQVR4nGNsaGhgoCVgoqnpoxaMWjBqwagFoxZQCQAAfJcBoOX3c/8AAAAASUVORK5CYII=','base64');
function chunk(type,data){const b=Buffer.alloc(12+data.length);b.writeUInt32BE(data.length,0);b.write(type,4);data.copy(b,8);let crc=0xffffffff;for(const v of b.subarray(4,-4)){crc^=v;for(let k=0;k<8;k++)crc=(crc&1)?0xedb88320^(crc>>>1):crc>>>1;}b.writeUInt32BE((crc^0xffffffff)>>>0,b.length-4);return b;}
const large=Buffer.concat([small.subarray(0,-12),chunk('tEXt',Buffer.from('Synthetic\0'+'x'.repeat(40000))),small.subarray(-12)]);assert.ok(large.length>24000);
const jpeg=Buffer.from('/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAYEBQYFBAYGBQYHBwYIChAKCgkJChQODwwQFxQYGBcUFhYaHSUfGhsjHBYWICwgIyYnKSopGR8tMC0oMCUoKSj/2wBDAQcHBwoIChMKChMoGhYaKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCj/wAARCAAIAAgDASIAAhEBAxEB/8QAHwAAAQUBAQEBAQEAAAAAAAAAAAECAwQFBgcICQoL/8QAtRAAAgEDAwIEAwUFBAQAAAF9AQIDAAQRBRIhMUEGE1FhByJxFDKBkaEII0KxwRVS0fAkM2JyggkKFhcYGRolJicoKSo0NTY3ODk6Q0RFRkdISUpTVFVWV1hZWmNkZWZnaGlqc3R1dnd4eXqDhIWGh4iJipKTlJWWl5iZmqKjpKWmp6ipqrKztLW2t7i5usLDxMXGx8jJytLT1NXW19jZ2uHi4+Tl5ufo6erx8vP09fb3+Pn6/8QAHwEAAwEBAQEBAQEBAQAAAAAAAAECAwQFBgcICQoL/8QAtREAAgECBAQDBAcFBAQAAQJ3AAECAxEEBSExBhJBUQdhcRMiMoEIFEKRobHBCSMzUvAVYnLRChYkNOEl8RcYGRomJygpKjU2Nzg5OkNERUZHSElKU1RVVldYWVpjZGVmZ2hpanN0dXZ3eHl6goOEhYaHiImKkpOUlZaXmJmaoqOkpaanqKmqsrO0tba3uLm6wsPExcbHyMnK0tPU1dbX2Nna4uPk5ebn6Onq8vP09fb3+Pn6/9oADAMBAAIRAxEAPwDyaiiivoDwT//Z','base64');
const make=enabled=>new Miniflare(convertV4MiniflareOptions({log:new Log(LogLevel.NONE),handleStructuredLogs:entry=>logs.push(entry),telemetry:{enabled:false},cf:false,logRequests:false,workers:[{name:'synthetic-analysis-'+enabled,unsafeRegisterWorker:false,modulesRoot:fileURLToPath(new URL('../',import.meta.url)),modules:[{type:'ESModule',path:'src/worker.js'},{type:'ESModule',path:'src/receiver.js'},{type:'ESModule',path:'public/office-artifacts.js'}],compatibilityDate:'2026-12-01',compatibilityFlags:['global_fetch_strictly_public','fetch_redirect_error'],bindings:{OWNER_KEY:owner,SVYAZ_AI_DIALOGS:'1',...(enabled?{SVYAZ_AI_ATTACHMENT_ANALYSIS:'1'}:{})},d1Databases:{DB:'analysis-smoke-'+enabled},outboundService:async req=>{
 const p=Object.keys(configs).find(p=>configs[p][2]===req.url);if(!enabled||!p||req.method!=='POST')throw Error('Blocked non-synthetic outbound');
 const body=await req.json();calls.push({p,body});const text='synthetic reply '+p;
 return Response.json(p==='claude'?{content:[{type:'text',text}]}:p==='gemini'?{steps:[{type:'model_output',content:[{type:'text',text}]}]}:p==='deepseek'?{choices:[{message:{content:text}}]}:{output:[{type:'message',content:[{type:'output_text',text}]}]});
}}]}));
const api=(mf,path,body,key=owner)=>mf.dispatchFetch(origin+'/api/'+path,{method:body===undefined?'GET':'POST',headers:{Authorization:'Bearer '+key,'Content-Type':'application/json'},body:body===undefined?undefined:JSON.stringify(body)});
const ok=async r=>{assert.equal(r.status,200,await r.clone().text());return r.json();};
const body=(p,n,bytes=large,mime='image/png',more={})=>({provider:p,id:id(n),prompt:'selected question '+p,model:configs[p][1],consent:true,analysisConsent:true,attachment:{mime,base64:bytes.toString('base64')},...more});
let mf,off;
try{
 off=make(false);assert.equal((await api(off,'ai-dialogs/analyze',body('gpt',1))).status,404);assert.equal(calls.length,0);
 mf=make(true);const db=await mf.getD1Database('DB');for(const statement of schema)await db.prepare(statement).run();
 await ok(await api(mf,'profile',{name:'Synthetic owner'}));
 await db.prepare("INSERT INTO contacts(id,secret,peer,name,created) VALUES(?,?,?,?,?)").bind(id(9),'b'.repeat(32),'https://peer-fixture.workers.dev','PRIVATE CONTACT',1).run();
 await db.prepare("INSERT INTO messages(contact,id,direction,body,created) VALUES(?,?,'in','personal-only-fixture',1)").bind(id(9),id(8)).run();
 assert.equal((await api(mf,'ai-dialogs/analyze',body('gpt',1), 'unauthorized')).status,401);
 for(const [p,[key,model]] of Object.entries(configs)){
  await ok(await api(mf,p==='gpt'?'gpt-config':'agent-config',{...(p==='gpt'?{}:{provider:p}),key,model,instructions:'',limit:2}));
  await db.prepare("INSERT INTO ai_dialog_turns(provider,id,prompt,prompt_digest,answer,model,created,status) VALUES(?,?,?,'digest',?, ?,1,'answered')").bind(p,id(99),'private prior '+p,'old only '+p,model).run();
  const caps=await ok(await api(mf,'ai-dialogs/history?provider='+p));assert.deepEqual(caps.attachmentAnalysis.formats,['image/jpeg','image/png','text/plain']);
  for(const bad of [{consent:false},{analysisConsent:false},{contact:id(9)},{model:'wrong'},{attachment:{mime:'image/png',base64:small.toString('base64')+'='}},
    {attachment:{mime:'image/png',base64:Buffer.concat([small.subarray(0,33),small.subarray(-12)]).toString('base64')}},
    {attachment:{mime:'image/jpeg',base64:Buffer.alloc(1024*1024+1).toString('base64')}},
    {attachment:{mime:'text/plain',base64:Buffer.from([255]).toString('base64')}}])assert.ok([400,409].includes((await api(mf,'ai-dialogs/analyze',body(p,2,large,'image/png',bad))).status));
  assert.equal((await ok(await api(mf,'ai-dialogs/history?provider='+p))).config.used,0);
  if(p==='grok')assert.equal((await api(mf,'ai-dialogs/analyze',body(p,2,small,'image/png'))).status,400);
  const image=p==='gpt'?large:p==='grok'?grokPng:jpeg,mime=p==='gpt'||p==='grok'?'image/png':'image/jpeg',firstBody=body(p,3,image,mime);
  const duplicate=await Promise.all([api(mf,'ai-dialogs/analyze',firstBody),api(mf,'ai-dialogs/analyze',firstBody)]);for(const r of duplicate)await ok(r);
  let relevant=calls.filter(x=>x.p===p);assert.equal(relevant.length,1);
  let serialized=JSON.stringify(relevant[0].body);assert.ok(serialized.includes(image.toString('base64')));assert.ok(!serialized.includes('personal-only-fixture'));assert.ok(!serialized.includes('private prior'));assert.ok(!serialized.includes('old only'));assert.ok(!serialized.includes(key));assert.ok(!serialized.includes(owner));
  const duplicateHistory=await ok(await api(mf,'ai-dialogs/history?provider='+p));assert.equal(duplicateHistory.config.used,1);assert.equal(duplicateHistory.turns.find(t=>t.id===id(3)).status,'answered');
  assert.equal((await api(mf,'ai-dialogs/analyze',{...firstBody,prompt:'changed'})).status,409);
  await db.prepare(p==='gpt'?'UPDATE gpt_requests SET created=created-4000':'UPDATE agent_requests SET created=created-4000 WHERE provider=?').bind(...(p==='gpt'?[]:[p])).run();
  const text=Buffer.from('selected private document '+key+' '+owner),result=await ok(await api(mf,'ai-dialogs/analyze',body(p,4,text,'text/plain')));assert.equal(result.turn.status,'answered');
  relevant=calls.filter(x=>x.p===p);assert.equal(relevant.length,2);serialized=JSON.stringify(relevant[1].body);assert.ok(serialized.includes('selected private document'));assert.ok(!serialized.includes(key));assert.ok(!serialized.includes(owner));
  assert.equal((await api(mf,'ai-dialogs/analyze',body(p,5,image,mime))).status,429);
  const stored=JSON.stringify((await db.prepare('SELECT * FROM ai_dialog_turns WHERE provider=?').bind(p).all()).results);assert.ok(!stored.includes(image.toString('base64')));assert.ok(!stored.includes('selected private document'));assert.ok(!stored.includes(key));
 }
 await ok(await api(mf,'gpt-config',{model:configs.gpt[1],instructions:'',limit:3}));await db.prepare('UPDATE gpt_requests SET created=created-4000').run();
 const follow=await ok(await api(mf,'ai-dialogs/send',{provider:'gpt',id:id(6),prompt:'ordinary follow-up',consent:true}));assert.equal(follow.turn.status,'answered');
 const followInput=JSON.stringify(calls.at(-1).body);assert.ok(!followInput.includes('selected question gpt'));assert.ok(followInput.includes('private prior gpt'));
 // A legacy analysed turn can be rekeyed with identical retry without another outbound call.
 const oldText=Buffer.from('old synthetic low entropy file'),legacyBody=body('gpt',10,oldText,'text/plain');
 const hash=x=>createHash('sha256').update(x).digest('hex');
 const legacy='analysis:'+hash(JSON.stringify([legacyBody.model,legacyBody.prompt,'text/plain',hash(oldText)]));
 await db.prepare("INSERT INTO ai_dialog_turns(provider,id,prompt,prompt_digest,model,created,status,answer) VALUES(?,?,?,?,?,?,'answered',?)").bind('gpt',id(10),legacyBody.prompt,legacy,legacyBody.model,Date.now(),'old answer').run();
 for(const reply of await Promise.all([api(mf,'ai-dialogs/analyze',legacyBody),api(mf,'ai-dialogs/analyze',legacyBody)]))assert.equal((await ok(reply)).turn.answer,'old answer');
 const keyed=await db.prepare('SELECT prompt_digest FROM ai_dialog_turns WHERE provider=? AND id=?').bind('gpt',id(10)).first();assert.match(keyed.prompt_digest,/^analysis:hmac1:[a-f0-9]{64}$/);
 assert.equal((await api(mf,'ai-dialogs/analyze',{...legacyBody,prompt:'changed'})).status,409);
 assert.equal(calls.length,11);assert.ok(!JSON.stringify(logs).includes(owner));
 console.log('PASS actual local Workerd/D1: gate off/owner, strict invalid pre-quota, >24KiB PNG and real JPEG, all five mocked adapters, one concurrent/idempotent action, text secret redaction, no stored bytes, same quota, no contact/AI-history leakage, analysis excluded from later text, 11 intercepted requests, Grok min and legacy HMAC replay verified; zero external network.');
}finally{if(mf)await mf.dispose();if(off)await off.dispose();}
