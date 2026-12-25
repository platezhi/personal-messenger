import {test} from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync,readdirSync} from 'node:fs';
import worker from '../src/worker.js';
const dir=new URL('../migrations/',import.meta.url),schema=readdirSync(dir).filter(x=>x.endsWith('.sql')).sort().map(x=>readFileSync(new URL(x,dir),'utf8')).join('\n');
const owner='owner-fixture-'+ 'x'.repeat(30),cid='a'.repeat(32),origin='https://diag.fixture.workers.dev';
const cfg={
 gpt:{model:'gpt-6-luna',key:'sk-proj-'+'g'.repeat(30),url:'https://api.openai.com/v1/responses',auth:'Authorization',bearer:true,reply:text=>({status:'completed',output:[{type:'reasoning',summary:[{text:'HIDDEN'}]},{type:'message',content:[{type:'output_text',text}]}]})},
 grok:{model:'grok-4.7',key:'xai-'+'x'.repeat(30),url:'https://api.grok.com/v1/responses',auth:'Authorization',bearer:true,reply:text=>({status:'completed',output:[{type:'message',content:[{type:'output_text',text}]}]})},
 claude:{model:'claude-haiku-5-5',key:'sk-ant-'+'c'.repeat(30),url:'https://api.anthropic.com/v1/messages',auth:'x-api-key',reply:text=>({stop_reason:'end_turn',content:[{type:'thinking',thinking:'HIDDEN'},{type:'text',text}]})},
 gemini:{model:'gemini-helium',key:'AQ.'+'m'.repeat(30),url:'https://generativelanguage.googleapis.com/v1beta/interactions',auth:'x-goog-api-key',reply:text=>({status:'completed',steps:[{type:'thought',summary:[{type:'text',text:'HIDDEN'}]},{type:'model_output',content:[{type:'text',text}]}]})},
 deepseek:{model:'deepseek-flash',key:'sk-'+'d'.repeat(30),url:'https://api.deepseek.com/chat/completions',auth:'Authorization',bearer:true,reply:text=>({choices:[{finish_reason:'stop',message:{content:text,reasoning_content:'HIDDEN'}}]})}
};
async function fixture(t){
 const db=new DatabaseSync(':memory:');db.exec(schema);
 const real=globalThis.fetch,calls=[];let response=()=>Response.json({});
 globalThis.fetch=async(url,init)=>{const p=Object.keys(cfg).find(x=>cfg[x].url===String(url));assert.ok(p,'only fixed documented provider endpoints');const c=cfg[p];assert.equal(init.method,'POST');assert.equal(init.redirect,'error');assert.equal(init.headers[c.auth],(c.bearer?'Bearer ':'')+c.key);for(const [q,v] of Object.entries(cfg))if(q!==p)assert.ok(!JSON.stringify(init.headers).includes(v.key));const payload=JSON.parse(init.body);assert.equal(payload.model,c.model);calls.push({p,payload});return response(p);};
 t.after(()=>{globalThis.fetch=real;db.close();});
 const env={OWNER_KEY:owner,DB:{prepare(q){const st=db.prepare(q);return {bind(...args){args=args.map(x=>x instanceof ArrayBuffer?new Uint8Array(x):x);return {first:async()=>st.get(...args),all:async()=>({results:st.all(...args)}),run:async()=>st.run(...args)};}}},batch:async ss=>Promise.all(ss.map(x=>x.run()))}};
 db.prepare('INSERT INTO settings(id,name,origin) VALUES(1,?,?)').run('Owner',origin);db.prepare('INSERT INTO contacts(id,secret,peer,created) VALUES(?,?,?,1)').run(cid,'f'.repeat(64),'https://peer.fixture.workers.dev');
 const call=(path,body,auth=owner)=>worker.fetch(new Request(origin+path,{method:body===undefined?'GET':'POST',headers:{authorization:'Bearer '+auth,'content-type':'application/json'},body:body===undefined?undefined:JSON.stringify(body)}),env);
 for(const [p,c] of Object.entries(cfg)){const r=await call(p==='gpt'?'/api/gpt-config':'/api/agent-config',{...(p==='gpt'?{}:{provider:p}),model:c.model,key:c.key,instructions:'Кратко',limit:100});assert.equal(r.status,200,await r.clone().text());assert.ok(!(await r.text()).includes(c.key));}
 let seq=0;
 const ask=(p,body={})=>call(p==='gpt'?'/api/gpt':'/api/agent',{...(p==='gpt'?{}:{provider:p}),contact:cid,id:(++seq).toString(16).padStart(32,'0'),prompt:'Вопрос',...body});
 const reset=()=>{db.exec('DELETE FROM gpt_requests;DELETE FROM agent_requests');};
 return {db,calls,ask,reset,respond:fn=>response=fn};
}
test('all five official endpoints, model/auth, stateless where supported, low effort without raising 600-token cap',async t=>{
 const f=await fixture(t);f.respond(p=>Response.json(cfg[p].reply('Ответ '+cfg[p].key+' '+owner)));for(const p of Object.keys(cfg)){
  const r=await f.ask(p,{prompt:'Вопрос '+owner+' '+cfg[p].key+' #invite=fixture-secret'});assert.equal(r.status,200);const d=await r.json();assert.match(d.answer,/Ответ/);assert.ok(!d.answer.includes(cfg[p].key));assert.ok(!d.answer.includes(owner));assert.ok(!d.answer.includes('HIDDEN'));
  const req=f.calls.at(-1).payload,wire=JSON.stringify(req);assert.ok(!wire.includes(owner));assert.ok(!wire.includes(cfg[p].key));assert.ok(!wire.includes('fixture-secret'));
  if(['gpt','grok'].includes(p)){assert.equal(req.store,false);assert.equal(req.max_output_tokens,600);assert.equal(req.reasoning.effort,'low');}
  if(p==='claude'){assert.equal(req.max_tokens,600);assert.equal(req.output_config.effort,'low');assert.equal(req.store,undefined);}
  if(p==='gemini'){assert.equal(req.store,false);assert.equal(req.generation_config.max_output_tokens,600);assert.equal(req.generation_config.thinking_level,'low');}
  if(p==='deepseek'){assert.equal(req.max_tokens,600);assert.equal(req.thinking.type,'disabled');assert.equal(req.store,undefined);}
 }assert.equal(f.calls.length,5);
});
test('all five providers: distinguish 401,403,402,429,400,404,5xx with bounded trusted diagnostics; no raw errors, retries or model switches',async t=>{
 const f=await fixture(t),matrix=[[401,'auth'],[403,'permissions'],[402,'billing'],[429,'rate'],[400,'request'],[404,'model'],[503,'unavailable'],[504,'timeout']];
 for(const p of Object.keys(cfg))for(const [status,diagnostic] of matrix){
  f.reset();const before=f.calls.length;f.respond(()=>Response.json({error:{code:'UNRECOGNIZED-'+cfg[p].key,message:'RAW SECRET '+owner+' '+cfg[p].key}},{status}));
  const r=await f.ask(p);assert.equal(r.status,502);const d=await r.json();assert.equal(d.provider,p);assert.equal(d.providerStatus,status);assert.equal(d.diagnostic,diagnostic);assert.match(d.error,new RegExp('HTTP '+status));assert.match(d.error,/Автоповтора нет/);assert.ok(!JSON.stringify(d).includes(cfg[p].key));assert.ok(!JSON.stringify(d).includes(owner));assert.ok(!JSON.stringify(d).includes('RAW SECRET'));assert.equal(f.calls.length,before+1);
 }
});
test('trusted structured error codes distinguish quota, billing, authentication, prerequisites; oversized or malicious body remains generic',async t=>{
 const f=await fixture(t);
 for(const [p,status,code,diagnostic] of [['gpt',429,'insufficient_quota','billing'],['gpt',429,'organization_usage_limit_exceeded','billing'],['gemini',429,'quota_exceeded','quota'],['gemini',400,'failed_precondition','prerequisites'],['grok',400,'invalid_api_key','auth'],['gpt',403,'misalignment_policy_violation','blocked']]){
  f.reset();f.respond(()=>Response.json({error:{code,message:'RAW '+owner}},{status}));const d=await (await f.ask(p)).json();assert.equal(d.diagnostic,diagnostic);assert.ok(!JSON.stringify(d).includes('RAW'));
 }
 f.reset();f.respond(()=>new Response('PRIVATE RAW '+keyFixture(),{status:429}));assert.equal((await (await f.ask('gpt')).json()).diagnostic,'rate');
 function keyFixture(){return cfg.gpt.key.repeat(500);}
});
test('incomplete/empty/refusal/failed provider response never becomes fabricated answer; successful partial response is labeled',async t=>{
 const f=await fixture(t),cases=[['gpt',{status:'incomplete',incomplete_details:{reason:'max_output_tokens'},output:[]},'output_limit'],['grok',{status:'failed',error:{code:'invalid_api_key',message:'RAW'}},'auth'],['claude',{stop_reason:'refusal',content:[]},'blocked'],['gemini',{status:'incomplete',steps:[]},'incomplete'],['deepseek',{choices:[{finish_reason:'length',message:{content:null,reasoning_content:'HIDDEN'}}]},'output_limit']];
 for(const [p,body,diagnostic] of cases){f.reset();f.respond(()=>Response.json(body));const r=await f.ask(p),d=await r.json();assert.equal(r.status,502);assert.equal(d.diagnostic,diagnostic);assert.equal(d.answer,undefined);assert.ok(!JSON.stringify(d).includes('HIDDEN'));}
 f.reset();f.respond(()=>Response.json({status:'incomplete',incomplete_details:{reason:'max_output_tokens'},output:[{type:'message',content:[{type:'output_text',text:'Часть ответа'}]}]}));const d=await (await f.ask('gpt')).json();assert.match(d.answer,/Часть ответа/);assert.match(d.answer,/Ответ неполный/);
});
test('invalid stored models stay unchanged and are never called; network errors contain no provider exception',async t=>{
 const f=await fixture(t);f.db.prepare("UPDATE agent_configs SET model='old-model' WHERE provider='grok'").run();const r=await f.ask('grok');assert.equal(r.status,409);assert.equal(f.db.prepare("SELECT model FROM agent_configs WHERE provider='grok'").get().model,'old-model');assert.equal(f.calls.length,0);
 f.respond(()=>{throw Error('do not expose '+owner+' '+cfg.claude.key);});const q=await f.ask('claude'),d=await q.json();assert.equal(q.status,502);assert.equal(d.diagnostic,'network');assert.ok(!JSON.stringify(d).includes(owner));assert.equal(f.calls.length,1);
});
