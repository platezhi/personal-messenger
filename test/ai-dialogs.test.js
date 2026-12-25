import {test} from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync,readdirSync} from 'node:fs';
import worker from '../src/worker.js';
const migrationDir=new URL('../migrations/',import.meta.url),files=readdirSync(migrationDir).filter(f=>f.endsWith('.sql')).sort();
const schema=(old=false)=>files.filter(f=>!old||!f.startsWith('0025_')).map(f=>readFileSync(new URL(f,migrationDir),'utf8')).join('\n');
const id=n=>n.toString(16).padStart(32,'0');
function makeNode(t,enabled=true,old=false){
 const local=new DatabaseSync(':memory:');local.exec('PRAGMA foreign_keys=ON;'+schema(old));
 const db={prepare(q){let args=[];const stmt=local.prepare(q);const wrapped={bind(...a){args=a;return wrapped;},first:async()=>stmt.get(...args),all:async()=>({results:stmt.all(...args)}),run:async()=>stmt.run(...args),sync:()=>stmt.run(...args)};return wrapped;},batch:async stmts=>{local.exec('BEGIN');try{const r=stmts.map(s=>s.sync());local.exec('COMMIT');return r;}catch(e){local.exec('ROLLBACK');throw e;}}};
 const origin='https://a.ai-dialogs.workers.dev',key='a'.repeat(32),env={DB:db,OWNER_KEY:key,...(enabled?{SVYAZ_AI_DIALOGS:'1'}:{})};t.after(()=>local.close());return {origin,key,env,local};
}
const call=(n,path,body,key=n.key)=>worker.fetch(new Request(n.origin+path,{method:body===undefined?'GET':'POST',headers:{authorization:'Bearer '+key,'content-type':'application/json'},body:body===undefined?undefined:JSON.stringify(body)}),n.env);
const ok=async r=>{assert.equal(r.status,200,await r.clone().text());return r.json();};
const list=n=>call(n,'/api/ai-dialogs/list');
const history=(n,p)=>call(n,'/api/ai-dialogs/history?provider='+p);
const send=(n,p,i,prompt,extra={})=>call(n,'/api/ai-dialogs/send',{provider:p,id:id(i),prompt,consent:true,...extra});
const configs={gpt:['sk-local-gpt-fixture-abcdefghijkl','gpt-6-luna'],grok:['xai-local-fixture-abcdefghijkl','grok-4.7'],claude:['sk-ant-local-fixture-abcdefghijkl','claude-haiku-5-5'],gemini:['localfixtureabcdefghijklmnop','gemini-helium'],deepseek:['sk-local-fixture-abcdefghijkl','deepseek-flash']};
async function configure(n,p,limit=10){const [key,model]=configs[p];await ok(await call(n,p==='gpt'?'/api/gpt-config':'/api/agent-config',{...(p==='gpt'?{}:{provider:p}),key,model,instructions:'',limit}));}
function fakeProvider(t){const original=globalThis.fetch,requests=[];globalThis.fetch=async(url,init)=>{
 const body=JSON.parse(init.body);requests.push({url,body});
 const answer='ответ '+requests.length;
 const data=url.includes('anthropic')?{content:[{type:'text',text:answer}]}:url.includes('generativelanguage')?{steps:[{type:'model_output',content:[{type:'text',text:answer}]}]}:url.includes('deepseek')?{choices:[{message:{content:answer}}]}:{output:[{type:'message',content:[{type:'output_text',text:answer}]}]};
 if(JSON.stringify(body).includes('FAIL_PROVIDER'))return new Response('{}',{status:503});
 return Response.json(data);
 };t.after(()=>{globalThis.fetch=original;});return requests;
}
test('flag off on old schema, authenticated feature probe, no external connector claims, no contact needed',async t=>{
 const old=makeNode(t,false,true);assert.equal((await list(old)).status,404);
 const n=makeNode(t);const requests=fakeProvider(t);
 assert.equal((await call(n,'/api/ai-dialogs/list',undefined,'wrong')).status,401);
 const d=await ok(await list(n));assert.deepEqual(d.sources.map(s=>s.id),['personal','ai']);assert.equal(d.dialogs.length,5);
 assert.ok(d.dialogs.every(x=>!x.configured&&!x.updated));
 assert.equal((await send(n,'gpt',1,'hello')).status,409);
 assert.equal((await send(n,'gpt',1,'hello',{consent:false})).status,400);
 assert.equal((await send(n,'telegram',1,'hello')).status,400);
 assert.equal(requests.length,0);
});
test('all five real Worker adapters use only their own history, idempotent quota, no contact or inline history',async t=>{
 const n=makeNode(t),requests=fakeProvider(t);
 for(const p of Object.keys(configs)){
  await configure(n,p,2);
  assert.equal((await ok(await send(n,p,1,'private-'+p))).turn.status,'answered');
  const before=requests.length;
  await ok(await send(n,p,1,'private-'+p));assert.equal(requests.length,before);
  assert.equal((await send(n,p,1,'changed')).status,409);
  n.local.exec('UPDATE gpt_requests SET created=created-4000;UPDATE agent_requests SET created=created-4000');
  const second=await ok(await send(n,p,2,'next-'+p));assert.equal(second.turn.status,'answered');
  const body=JSON.stringify(requests.at(-1).body);assert.ok(body.includes('private-'+p));
  for(const other of Object.keys(configs).filter(x=>x!==p))assert.ok(!body.includes('private-'+other));
  const d=await ok(await history(n,p));assert.equal(d.turns.length,2);assert.equal(d.config.used,2);
  assert.equal((await send(n,p,3,'limit')).status,429);
 }
 assert.equal(requests.length,10);assert.equal(n.local.prepare('SELECT count(*) n FROM contacts').get().n,0);assert.equal(n.local.prepare('SELECT count(*) n FROM messages').get().n,0);
 assert.equal((await ok(await list(n))).dialogs.filter(x=>x.updated&&x.turns===2).length,5);
 assert.equal((await send(n,'gpt',5,'no mixed contexts',{context:[]})).status,400);
 assert.ok(!JSON.stringify(await ok(await history(n,'gpt'))).includes(configs.gpt[0]));
});
test('provider failure retained, no automatic retry, concurrent duplicate safe, owner-only and migration additive',async t=>{
 const n=makeNode(t),requests=fakeProvider(t);await configure(n,'gpt');
 const pair=await Promise.all([send(n,'gpt',1,'FAIL_PROVIDER'),send(n,'gpt',1,'FAIL_PROVIDER')]);
 for(const r of pair)assert.equal(r.status,200);
 assert.equal(requests.length,1);assert.equal((await ok(await history(n,'gpt'))).turns[0].status,'error');
 await ok(await send(n,'gpt',1,'FAIL_PROVIDER'));assert.equal(requests.length,1);
 assert.equal((await call(n,'/api/ai-dialogs/history?provider=gpt',undefined,'wrong')).status,401);
 assert.equal((await call(n,'/api/ai-dialogs/send',{provider:'gpt',id:id(9),prompt:'x',consent:true},'wrong')).status,401);
 assert.equal((await call(n,'/federation/ai-dialogs/list',{})).status!==200,true);
 const old=makeNode(t,false,true);old.local.exec(readFileSync(new URL('0025_ai_dialogs.sql',migrationDir),'utf8'));old.env.SVYAZ_AI_DIALOGS='1';assert.equal((await ok(await list(old))).dialogs.length,5);
});

test('private turn uses legacy inline reservation quota and rejects foreign cursor',async t=>{
 const n=makeNode(t),requests=fakeProvider(t);await configure(n,'gpt',1);
 n.local.prepare('INSERT INTO gpt_requests(id,created) VALUES(?,?)').run(id(100),Date.now()-5000);
 assert.equal((await send(n,'gpt',1,'shared quota')).status,429);assert.equal(requests.length,0);
 assert.equal((await call(n,'/api/ai-dialogs/history?provider=gpt&before=1')).status,400);
 for(let i=1;i<=43;i++)n.local.prepare("INSERT INTO ai_dialog_turns(provider,id,prompt,prompt_digest,model,created,status) VALUES('gpt',?,'x','digest','model',?,'error')").run(id(i),i);
 const page=await ok(await history(n,'gpt'));assert.equal(page.turns.length,40);assert.equal(page.more,true);assert.equal(page.turns[0].created,4);
 const older=await ok(await call(n,'/api/ai-dialogs/history?provider=gpt&before=4&beforeId='+id(4)));
 assert.deepEqual(older.turns.map(x=>x.created),[1,2,3]);assert.equal(older.more,false);
});

test('Office artifacts are doubly gated, owner-only, single-call quota, typed JSON, no history or raw persistence',async t=>{
 const n=makeNode(t);await configure(n,'gpt',6);
 const original=globalThis.fetch,requests=[];let answer='{"v":1,"type":"docx","title":"Смета","paragraphs":["частное содержимое <b>"]}';
 globalThis.fetch=async(url,init)=>{const body=JSON.parse(init.body);requests.push({url,body});return Response.json({output:[{type:'message',content:[{type:'output_text',text:answer}]}]});};
 t.after(()=>{globalThis.fetch=original;});
 assert.equal((await ok(await history(n,'gpt'))).officeArtifacts,undefined);
 assert.equal((await send(n,'gpt',1,'сделай Word',{artifactType:'docx'})).status,400);assert.equal(requests.length,0);
 n.env.SVYAZ_AI_OFFICE_ARTIFACTS='1';
 assert.equal((await ok(await history(n,'gpt'))).officeArtifacts,1);
 assert.equal((await call(n,'/api/ai-dialogs/send',{provider:'gpt',id:id(1),prompt:'x',consent:true,artifactType:'docx'},'wrong')).status,401);
 assert.equal((await send(n,'gpt',1,'x',{artifactType:'pdf'})).status,400);
 assert.equal((await send(n,'gpt',1,'x',{artifactType:'docx',consent:false})).status,400);
 assert.equal(requests.length,0);
 n.local.prepare("INSERT INTO ai_dialog_turns(provider,id,prompt,prompt_digest,answer,model,created,status) VALUES('gpt',?,'other history','digest','private-answer','model',?,'answered')").run(id(99),1);
 const doc=await ok(await send(n,'gpt',1,'сделай Word',{artifactType:'docx'}));
 assert.equal(doc.turn.status,'answered');assert.equal(doc.turn.artifact_type,'docx');assert.equal(doc.turn.prompt_digest,undefined);assert.equal(JSON.parse(doc.artifactJson).type,'docx');assert.equal(requests.length,1);
 assert.ok(requests[0].body.instructions.includes('"type":"docx"'));
 assert.deepEqual(JSON.parse(requests[0].body.input),{question:'сделай Word'});
 assert.equal(requests[0].body.max_output_tokens,600);
 assert.equal((await ok(await send(n,'gpt',1,'сделай Word',{artifactType:'docx'}))).artifactJson,undefined);
 assert.equal((await send(n,'gpt',1,'сделай Word',{artifactType:'xlsx'})).status,409);
 assert.equal((await send(n,'gpt',1,'сделай Word')).status,409);
 assert.equal(requests.length,1);
 const h=await ok(await history(n,'gpt'));assert.ok(!JSON.stringify(h).includes('частное содержимое'));assert.equal(h.turns.at(-1).artifact_type,'docx');assert.equal(h.turns[0].artifact_type,null);assert.equal(h.turns.at(-1).prompt_digest,undefined);
 n.local.exec('UPDATE gpt_requests SET created=created-4000');
 answer='{"v":1,"type":"xlsx","sheet":"Данные","rows":[["=HYPERLINK(1)",1,true,null]]}';
 const xlsx=await ok(await send(n,'gpt',2,'сделай Excel',{artifactType:'xlsx'}));
 assert.equal(xlsx.turn.artifact_type,'xlsx');assert.equal(JSON.parse(xlsx.artifactJson).rows[0][0],'=HYPERLINK(1)');
 assert.equal(requests.length,2);assert.ok(requests[1].body.instructions.includes('"type":"xlsx"'));
 n.local.exec('UPDATE gpt_requests SET created=created-4000');
 assert.equal((await ok(await send(n,'gpt',3,'неверный формат',{artifactType:'docx'}))).turn.status,'error');
 assert.equal(requests.length,3);
 n.local.exec('UPDATE gpt_requests SET created=created-4000');
 answer='{"v":1,"type":"docx","title":"X","paragraphs":["a"],"execute":"alert(1)"}';
 const bad=await ok(await send(n,'gpt',4,'запрещено',{artifactType:'docx'}));
 assert.equal(bad.artifactJson,undefined);assert.equal(bad.turn.status,'error');assert.equal(requests.length,4);
 assert.equal(n.local.prepare('SELECT count(*) n FROM messages').get().n,0);
 assert.equal(n.local.prepare('SELECT count(*) n FROM contacts').get().n,0);
 n.env.SVYAZ_AI_DIALOGS='0';assert.equal((await send(n,'gpt',5,'x',{artifactType:'docx'})).status,404);assert.equal(requests.length,4);
});
