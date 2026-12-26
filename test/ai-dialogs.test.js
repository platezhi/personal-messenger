import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync,readdirSync} from 'node:fs';
import worker from '../src/worker.js';
const migrationDir=new URL('../migrations/',import.meta.url),files=readdirSync(migrationDir).filter(f=>f.endsWith('.sql')).sort();
const schema=(old=false)=>files.filter(f=>!old||!f.startsWith('0025_')&&!f.startsWith('0031_')&&!f.startsWith('0035_')).map(f=>readFileSync(new URL(f,migrationDir),'utf8')).join('\n');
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

test('Office artifacts are doubly gated, owner-only, single-call quota, typed JSON, no history or raw plaintext persistence',async t=>{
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
 assert.equal((await send(n,'gpt',1,'x',{artifactType:'docx',model:'wrong-model'})).status,409);
 assert.equal((await send(n,'gpt',1,'SVYAZ_E2EE1:fixture',{artifactType:'docx'})).status,400);
 assert.equal(requests.length,0);
 n.local.prepare("INSERT INTO ai_dialog_turns(provider,id,prompt,prompt_digest,answer,model,created,status) VALUES('gpt',?,'other history','digest','private-answer','model',?,'answered')").run(id(99),1);
 const model=(await ok(await history(n,'gpt'))).config.model;const doc=await ok(await send(n,'gpt',1,'сделай Word',{artifactType:'docx',model}));
 assert.equal(doc.turn.status,'answered');assert.equal(doc.turn.artifact_type,'docx');assert.equal(doc.turn.artifact_saved,true);assert.equal(doc.turn.prompt_digest,undefined);assert.equal(JSON.parse(doc.artifactJson).type,'docx');assert.equal(requests.length,1);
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
 assert.equal(xlsx.turn.artifact_type,'xlsx');assert.equal(xlsx.turn.artifact_saved,true);assert.equal(JSON.parse(xlsx.artifactJson).rows[0][0],'=HYPERLINK(1)');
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

const onePng='iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGP4z8AAAAMBAQDJ/pLvAAAAAElFTkSuQmCC';
const grokPng='iVBORw0KGgoAAAANSUhEUgAAACAAAAAQCAIAAAD4YuoOAAAAIElEQVR4nGNsaGhgoCVgoqnpoxaMWjBqwagFoxZQCQAAfJcBoOX3c/8AAAAASUVORK5CYII=';
const analyze=(n,p,i,prompt='Explain this',extra={})=>call(n,'/api/ai-dialogs/analyze',{provider:p,id:id(i),prompt,consent:true,analysisConsent:true,model:configs[p][1],attachment:{mime:'image/png',base64:p==='grok'?grokPng:onePng},...extra});
test('private analysis default off, owner and explicit single attachment consent, strict bounds before quota',async t=>{
 const n=makeNode(t),requests=fakeProvider(t);await configure(n,'gpt');assert.equal((await analyze(n,'gpt',110)).status,404);
 assert.equal((await ok(await history(n,'gpt'))).attachmentAnalysis,undefined);n.env.SVYAZ_AI_ATTACHMENT_ANALYSIS='1';
 assert.deepEqual((await ok(await history(n,'gpt'))).attachmentAnalysis.formats,['image/jpeg','image/png','text/plain']);
 for(const bad of [
  {analysisConsent:false},{consent:false},{model:'gpt-6.2-sol'},{contact:id(3)},{context:[]},{artifactType:'docx'},
  {attachment:{mime:'image/png',base64:'YXNk'}},{attachment:{mime:'image/png',base64:onePng+'='}},{attachment:{mime:'image/png',base64:onePng,url:'https://secret.invalid/'}},
  {attachment:{mime:'image/png',base64:Buffer.alloc(1024*1024+1).toString('base64')}},{attachment:{mime:'image/svg+xml',base64:onePng}},
  {attachment:[{mime:'image/png',base64:onePng}]},{attachment:{mime:'application/pdf',base64:onePng}},{attachment:{mime:'audio/wav',base64:onePng}},
  {attachment:{mime:'video/mp4',base64:onePng}},{attachment:{mime:'text/plain',base64:Buffer.from([0xff]).toString('base64')}},
  {attachment:{mime:'text/plain',base64:Buffer.from('a'.repeat(12001)).toString('base64')}},
  {attachment:{mime:'text/plain',base64:Buffer.from('SVYAZ_E2EE1:fixture').toString('base64')}}
 ])assert.ok([400,409].includes((await analyze(n,'gpt',111,'explain',bad)).status),JSON.stringify(bad).slice(0,200));
 assert.equal((await call(n,'/api/ai-dialogs/analyze',{},'wrong')).status,401);
 assert.equal((await send(n,'gpt',112,'x',{attachment:{mime:'image/png',base64:onePng}})).status,400);
 assert.equal(requests.length,0);assert.equal((await ok(await history(n,'gpt'))).config.used,0);
});
test('one inline image call per provider, no history/context/upload, idempotency, no bytes saved; DeepSeek Pro text only',async t=>{
 const n=makeNode(t),requests=fakeProvider(t);n.env.SVYAZ_AI_ATTACHMENT_ANALYSIS='1';
 for(const p of Object.keys(configs)){
  await configure(n,p);
  n.local.prepare("INSERT INTO ai_dialog_turns(provider,id,prompt,prompt_digest,answer,model,created,status) VALUES(?,?,'private history','digest','private-other-secret','fixture',1,'answered')").run(p,id(98));
  const d=await ok(await analyze(n,p,120));assert.equal(d.turn.status,'answered');const req=requests.at(-1),before=requests.length;
  const photo=p==='grok'?grokPng:onePng;assert.ok(JSON.stringify(req.body).includes(photo));assert.ok(!JSON.stringify(req.body).includes('private-other-secret'));assert.ok(!JSON.stringify(req.body).includes('private history'));
  assert.equal(req.body.model,configs[p][1]);assert.ok(!Object.hasOwn(req.body,'tools'));
  const content=p==='gpt'?req.body.input[0].content:p==='grok'?req.body.input[1].content:p==='claude'?req.body.messages[0].content:p==='gemini'?req.body.input:req.body.messages[1].content;
  assert.equal(content.length,2);
  if(p==='claude')assert.deepEqual(content[1],{type:'image',source:{type:'base64',media_type:'image/png',data:onePng}});
  else if(p==='gemini')assert.deepEqual(content[1],{type:'image',mime_type:'image/png',data:photo});
  else if(p==='deepseek')assert.equal(content[1].image_url.url,'data:image/png;base64,'+photo);
  else assert.equal(content[1].image_url,'data:image/png;base64,'+photo);
  if(p==='grok'){assert.equal(req.url,'https://api.grok.com/v1/responses');assert.equal(req.body.store,false);assert.deepEqual(content,[{type:'input_text',text:'Explain this'},{type:'input_image',image_url:'data:image/png;base64,'+grokPng,detail:'auto'}]);}
  await ok(await analyze(n,p,120));assert.equal(requests.length,before);
  assert.equal((await analyze(n,p,120,'changed')).status,409);assert.equal(requests.length,before);
  const stored=JSON.stringify(n.local.prepare('SELECT * FROM ai_dialog_turns WHERE provider=?').all(p));assert.ok(!stored.includes(photo));assert.ok(!stored.includes(configs[p][0]));
 }
 assert.equal(requests.length,5);
 await ok(await call(n,'/api/agent-config',{provider:'deepseek',model:'deepseek-v4-pro',instructions:'',limit:10}));
 assert.deepEqual((await ok(await history(n,'deepseek'))).attachmentAnalysis.formats,['text/plain']);
 assert.equal((await analyze(n,'deepseek',121,'question',{model:'deepseek-v4-pro'})).status,409);
 n.local.exec('UPDATE agent_requests SET created=created-4000');
 const file=Buffer.from('selected TXT '+configs.deepseek[0]).toString('base64');
 const doc=await ok(await analyze(n,'deepseek',122,'document',{model:'deepseek-v4-pro',attachment:{mime:'text/plain',base64:file}}));
 assert.equal(doc.turn.status,'answered');assert.equal(requests.length,6);
 const input=JSON.parse(requests.at(-1).body.messages[1].content);assert.equal(input.question,'document');assert.match(input.selected_document,/selected TXT.*ключ скрыт/);assert.ok(!JSON.stringify(requests.at(-1).body).includes(configs.deepseek[0]));
 assert.ok(!JSON.stringify(n.local.prepare("SELECT * FROM ai_dialog_turns").all()).includes('selected TXT'));
});
test('analysis idempotency on network failure, sharing quota and exclusion from later text history',async t=>{
 const n=makeNode(t),requests=fakeProvider(t);n.env.SVYAZ_AI_ATTACHMENT_ANALYSIS='1';await configure(n,'gpt',3);
 const pair=await Promise.all([analyze(n,'gpt',130,'FAIL_PROVIDER'),analyze(n,'gpt',130,'FAIL_PROVIDER')]);for(const r of pair)assert.equal(r.status,200);
 assert.equal(requests.length,1);assert.equal((await ok(await history(n,'gpt'))).turns[0].status,'error');
 await ok(await analyze(n,'gpt',130,'FAIL_PROVIDER'));assert.equal(requests.length,1);
 n.local.exec('UPDATE gpt_requests SET created=created-4000');
 assert.equal((await ok(await analyze(n,'gpt',131,'secret image analysis'))).turn.status,'answered');
 n.local.exec('UPDATE gpt_requests SET created=created-4000');await ok(await send(n,'gpt',132,'ordinary followup'));
 assert.equal(requests.length,3);assert.ok(!JSON.stringify(requests.at(-1).body).includes('secret image analysis'));
 assert.equal((await analyze(n,'gpt',133)).status,429);assert.equal(requests.length,3);
});

test('private analysis rejects header-only PNG/JPEG and dimension abuse before quota; accepts a real JPEG',async t=>{
 const n=makeNode(t),requests=fakeProvider(t);n.env.SVYAZ_AI_ATTACHMENT_ANALYSIS='1';await configure(n,'gpt');
 const png=Buffer.from(onePng,'base64'),emptyPng=Buffer.concat([png.subarray(0,33),png.subarray(-12)]);
 const jpeg=Buffer.from('/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAYEBQYFBAYGBQYHBwYIChAKCgkJChQODwwQFxQYGBcUFhYaHSUfGhsjHBYWICwgIyYnKSopGR8tMC0oMCUoKSj/2wBDAQcHBwoIChMKChMoGhYaKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCj/wAARCAAIAAgDASIAAhEBAxEB/8QAHwAAAQUBAQEBAQEAAAAAAAAAAAECAwQFBgcICQoL/8QAtRAAAgEDAwIEAwUFBAQAAAF9AQIDAAQRBRIhMUEGE1FhByJxFDKBkaEII0KxwRVS0fAkM2JyggkKFhcYGRolJicoKSo0NTY3ODk6Q0RFRkdISUpTVFVWV1hZWmNkZWZnaGlqc3R1dnd4eXqDhIWGh4iJipKTlJWWl5iZmqKjpKWmp6ipqrKztLW2t7i5usLDxMXGx8jJytLT1NXW19jZ2uHi4+Tl5ufo6erx8vP09fb3+Pn6/8QAHwEAAwEBAQEBAQEBAQAAAAAAAAECAwQFBgcICQoL/8QAtREAAgECBAQDBAcFBAQAAQJ3AAECAxEEBSExBhJBUQdhcRMiMoEIFEKRobHBCSMzUvAVYnLRChYkNOEl8RcYGRomJygpKjU2Nzg5OkNERUZHSElKU1RVVldYWVpjZGVmZ2hpanN0dXZ3eHl6goOEhYaHiImKkpOUlZaXmJmaoqOkpaanqKmqsrO0tba3uLm6wsPExcbHyMnK0tPU1dbX2Nna4uPk5ebn6Onq8vP09fb3+Pn6/9oADAMBAAIRAxEAPwDyaiiivoDwT//Z','base64');const sof=jpeg.indexOf(Buffer.from([0xff,0xc0]));assert.ok(sof>0);
 const noScan=Buffer.concat([jpeg.subarray(0,sof+2+jpeg.readUInt16BE(sof+2)),Buffer.from([0xff,0xd9])]);
 const tooWide=Buffer.from(jpeg);tooWide.writeUInt16BE(8193,sof+7);
 for(const [mime,bytes] of [['image/png',emptyPng],['image/jpeg',noScan],['image/jpeg',tooWide]])assert.equal((await analyze(n,'gpt',140,'x',{attachment:{mime,base64:bytes.toString('base64')}})).status,400);
 assert.equal(requests.length,0);assert.equal((await ok(await history(n,'gpt'))).config.used,0);
 assert.equal((await ok(await analyze(n,'gpt',141,'x',{attachment:{mime:'image/jpeg',base64:'/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAYEBQYFBAYGBQYHBwYIChAKCgkJChQODwwQFxQYGBcUFhYaHSUfGhsjHBYWICwgIyYnKSopGR8tMC0oMCUoKSj/2wBDAQcHBwoIChMKChMoGhYaKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCj/wAARCAAIAAgDASIAAhEBAxEB/8QAHwAAAQUBAQEBAQEAAAAAAAAAAAECAwQFBgcICQoL/8QAtRAAAgEDAwIEAwUFBAQAAAF9AQIDAAQRBRIhMUEGE1FhByJxFDKBkaEII0KxwRVS0fAkM2JyggkKFhcYGRolJicoKSo0NTY3ODk6Q0RFRkdISUpTVFVWV1hZWmNkZWZnaGlqc3R1dnd4eXqDhIWGh4iJipKTlJWWl5iZmqKjpKWmp6ipqrKztLW2t7i5usLDxMXGx8jJytLT1NXW19jZ2uHi4+Tl5ufo6erx8vP09fb3+Pn6/8QAHwEAAwEBAQEBAQEBAQAAAAAAAAECAwQFBgcICQoL/8QAtREAAgECBAQDBAcFBAQAAQJ3AAECAxEEBSExBhJBUQdhcRMiMoEIFEKRobHBCSMzUvAVYnLRChYkNOEl8RcYGRomJygpKjU2Nzg5OkNERUZHSElKU1RVVldYWVpjZGVmZ2hpanN0dXZ3eHl6goOEhYaHiImKkpOUlZaXmJmaoqOkpaanqKmqsrO0tba3uLm6wsPExcbHyMnK0tPU1dbX2Nna4uPk5ebn6Onq8vP09fb3+Pn6/9oADAMBAAIRAxEAPwDyaiiivoDwT//Z'}}))).turn.status,'answered');assert.equal(requests.length,1);
});


test('Grok documented minimum image dimensions reject a tiny PNG before reservation or provider call',async t=>{
 const n=makeNode(t),requests=fakeProvider(t);n.env.SVYAZ_AI_ATTACHMENT_ANALYSIS='1';await configure(n,'grok');
 const response=await analyze(n,'grok',140,'Tiny image',{attachment:{mime:'image/png',base64:onePng}});
 assert.equal(response.status,400);assert.equal(requests.length,0);
 assert.equal((await ok(await history(n,'grok'))).config.used,0);
});

test('attachment receipt is keyed per owner, not an offline guessable file fingerprint',async t=>{
 const first=makeNode(t),second=makeNode(t),requests=fakeProvider(t);
 second.key='b'.repeat(32);second.env.OWNER_KEY=second.key;
 const prompt='Known question',plaintext='low entropy file',base64=Buffer.from(plaintext).toString('base64');
 const attachment={mime:'text/plain',base64};
 for(const n of [first,second]){
  n.env.SVYAZ_AI_ATTACHMENT_ANALYSIS='1';await configure(n,'gpt');
  assert.equal((await ok(await analyze(n,'gpt',141,prompt,{attachment}))).turn.status,'answered');
 }
 const read=n=>n.local.prepare('SELECT prompt_digest FROM ai_dialog_turns WHERE provider=? AND id=?').get('gpt',id(141)).prompt_digest;
 const hash=value=>createHash('sha256').update(value).digest('hex');
 const guessed='analysis:'+hash(JSON.stringify([configs.gpt[1],prompt,attachment.mime,hash(Buffer.from(base64,'base64'))]));
 assert.notEqual(read(first),guessed);assert.notEqual(read(first),read(second));assert.equal(requests.length,2);
 await ok(await analyze(first,'gpt',141,prompt,{attachment}));assert.equal(requests.length,2);
 assert.equal((await analyze(first,'gpt',141,prompt,{attachment:{...attachment,base64:Buffer.from('changed file').toString('base64')}})).status,409);
 assert.equal(requests.length,2);
});


test('legacy unkeyed attachment receipt upgrades on matching retry, never repeats provider or quota',async t=>{
 const n=makeNode(t),requests=fakeProvider(t);n.env.SVYAZ_AI_ATTACHMENT_ANALYSIS='1';await configure(n,'gpt');
 const prompt='Known old question',file='legacy fixture',attachment={mime:'text/plain',base64:Buffer.from(file).toString('base64')};
 const hash=value=>createHash('sha256').update(value).digest('hex');
 const legacy='analysis:'+hash(JSON.stringify([configs.gpt[1],prompt,attachment.mime,hash(Buffer.from(attachment.base64,'base64'))]));
 n.local.prepare("INSERT INTO ai_dialog_turns(provider,id,prompt,prompt_digest,answer,model,created,status) VALUES('gpt',?,?,?,?,?,?,'answered')").run(id(150),prompt,legacy,'old answer',configs.gpt[1],Date.now());
 const request=()=>analyze(n,'gpt',150,prompt,{attachment});
 for(const reply of await Promise.all([request(),request()]))assert.equal((await ok(reply)).turn.answer,'old answer');
 const digest=n.local.prepare('SELECT prompt_digest FROM ai_dialog_turns WHERE provider=? AND id=?').get('gpt',id(150)).prompt_digest;
 assert.notEqual(digest,legacy);assert.match(digest,/^analysis:hmac1:[a-f0-9]{64}$/);
 assert.equal((await ok(await request())).turn.answer,'old answer');
 assert.equal((await analyze(n,'gpt',150,'changed',{attachment})).status,409);
 assert.equal(requests.length,0);assert.equal((await ok(await history(n,'gpt'))).config.used,0);
});

test('private provider replies mark local truncation, keep UTF-16 boundaries and stored replay across all five adapters',async t=>{
 const n=makeNode(t),original=globalThis.fetch,requests=[];
 const localMarker='\n\n[Ответ сокращён приложением: достигнут предел длины.]';
 const upstreamMarker='\n\n[Ответ неполный: достигнут предел выходных токенов.]';
 const cut=3500-localMarker.length;
 let output='',partial=false;
 globalThis.fetch=async(url,init)=>{
  requests.push({url,body:JSON.parse(init.body)});
  const data=url.includes('anthropic')?{stop_reason:partial?'max_tokens':'end_turn',content:[{type:'text',text:output}]}:
   url.includes('generativelanguage')?{status:partial?'incomplete':'completed',...(partial?{incomplete_details:{reason:'max_output_tokens'}}:{}),steps:[{type:'model_output',content:[{type:'text',text:output}]}]}:
   url.includes('deepseek')?{choices:[{finish_reason:partial?'length':'stop',message:{content:output}}]}:
   {status:partial?'incomplete':'completed',...(partial?{incomplete_details:{reason:'max_output_tokens'}}:{}),output:[{type:'message',content:[{type:'output_text',text:output}]}]};
  return Response.json(data);
 };
 t.after(()=>{globalThis.fetch=original;});
 let seq=900;
 for(const p of Object.keys(configs)){
  await configure(n,p,10);
  async function request(text,incomplete=false){
   output=text;partial=incomplete;n.local.exec('UPDATE gpt_requests SET created=created-4000;UPDATE agent_requests SET created=created-4000');
   const requestId=++seq,prompt='synthetic response '+requestId,before=requests.length;
   const result=(await ok(await send(n,p,requestId,prompt))).turn;
   assert.equal(result.status,'answered');assert.equal(requests.length,before+1);
   assert.equal(result.answer.isWellFormed(),true,'must not split emoji surrogate pair');
   assert.equal(result.answer.length<=3500,true,'response including warnings fits existing bound');
   const replay=(await ok(await send(n,p,requestId,prompt))).turn;
   assert.equal(replay.answer,result.answer);assert.equal(requests.length,before+1);
   const row=(await ok(await history(n,p))).turns.find(x=>x.id===id(requestId));assert.equal(row.answer,result.answer);
   return result.answer;
  }
  assert.equal(await request('x'.repeat(3498)+'🐇'),'x'.repeat(3498)+'🐇','exact cap unchanged');
  const longer=await request('x'.repeat(3600)+'END_MARKER');
  assert.equal(longer,'x'.repeat(cut)+localMarker);assert.ok(!longer.includes('END_MARKER'));
  const astral=await request('x'.repeat(cut-1)+'🐇'+'y'.repeat(200));
  assert.equal(astral,'x'.repeat(cut-1)+localMarker);
  assert.equal(await request('короткий ответ',true),'короткий ответ'+upstreamMarker);
  const both=await request('x'.repeat(3600),true);
  assert.ok(both.includes(localMarker));assert.ok(both.includes(upstreamMarker));
  const secretNearBoundary=await request('x'.repeat(3490)+configs[p][0]+'END_MARKER');
  assert.ok(!secretNearBoundary.includes(configs[p][0]));assert.ok(!secretNearBoundary.includes('END_MARKER'));
 }
 assert.equal(requests.length,30,'one explicit synthetic provider call per distinct turn, no duplicate charges');
});
test('saved file is encrypted, survives fresh requests, duplicate or disabled creation, owner-only and deletion cascade; no provider replay',async t=>{
 const n=makeNode(t);n.env.SVYAZ_AI_OFFICE_ARTIFACTS='1';await configure(n,'gpt',10);
 const original=globalThis.fetch,calls=[];let fixture={v:1,type:'xlsx',sheet:'QA sheets',rows:[['secret synthetic text',1,'=SUM(1)']]};
 globalThis.fetch=async(url,init)=>{calls.push({url,body:JSON.parse(init.body)});return Response.json({output:[{type:'message',content:[{type:'output_text',text:JSON.stringify(fixture)}]}]});};t.after(()=>globalThis.fetch=original);
 n.local.prepare("INSERT INTO ai_dialog_turns(provider,id,prompt,prompt_digest,answer,model,created,status) VALUES('gpt',?,'old','office:xlsx:old','legacy marker','model',1,'answered')").run(id(99));
 const cfg=(await ok(await history(n,'gpt')));assert.equal(cfg.officeStorage,1);assert.equal(cfg.turns[0].artifact_saved,false);
 const request={artifactType:'xlsx',model:cfg.config.model,persistOffice:true};
 const result=await ok(await send(n,'gpt',1,'synthetic owner file',request));assert.equal(result.turn.artifact_saved,true);assert.deepEqual(JSON.parse(result.artifactJson),fixture);
 const stored=n.local.prepare('SELECT * FROM ai_office_artifacts WHERE id=?').get(id(1));assert.equal(stored.type,'xlsx');assert.equal(stored.iv.length,16);assert.equal(stored.salt.length,22);assert.ok(!JSON.stringify(stored).includes('secret synthetic text'));assert.throws(()=>n.local.prepare('UPDATE ai_office_artifacts SET cipher=? WHERE id=?').run('A'.repeat(21868),id(1)),/CHECK constraint failed/);
 const path='/api/ai-dialogs/artifact?provider=gpt&id='+id(1);
 assert.equal((await call(n,path,undefined,'no-owner')).status,401);
 assert.equal((await call(n,path.replace('gpt','grok'))).status,404);
 assert.equal((await call(n,path+'&extra=1')).status,404);
 assert.equal((await call(n,path.replace(id(1),id(99)))).status,404);
 const received=await call(n,path);assert.match(received.headers.get('Cache-Control'),/no-store/);assert.deepEqual(JSON.parse((await ok(received)).artifactJson),fixture);
 const duplicate=await ok(await send(n,'gpt',1,'synthetic owner file',request));assert.equal(duplicate.turn.artifact_saved,true);assert.equal(duplicate.artifactJson,undefined);
 const h=await ok(await history(n,'gpt'));assert.equal(h.turns.at(-1).artifact_saved,true);assert.ok(!JSON.stringify(h).includes('secret synthetic text'));assert.ok(!JSON.stringify(h).includes(stored.cipher));
 n.env.SVYAZ_AI_OFFICE_ARTIFACTS='0';assert.deepEqual(JSON.parse((await ok(await call(n,path))).artifactJson),fixture);
 assert.equal(calls.length,1);
 n.local.exec('UPDATE gpt_requests SET created=created-4000');
 const regular=await ok(await send(n,'gpt',3,'ordinary question'));
 assert.equal(regular.turn.status,'answered');assert.equal(calls.length,2);
 const ordinaryInput=JSON.parse(calls[1].body.input);assert.equal(ordinaryInput.question,'ordinary question');assert.ok(!JSON.stringify(ordinaryInput).includes('synthetic owner file'));assert.ok(!JSON.stringify(ordinaryInput).includes('secret synthetic text'));assert.ok(!JSON.stringify(ordinaryInput).includes('legacy marker'));assert.ok(!JSON.stringify(ordinaryInput).includes('artifact_saved'));
 // Tamper encrypted bytes: authenticated decryption fails without provider retry.
 n.local.prepare('UPDATE ai_office_artifacts SET cipher=? WHERE id=?').run((stored.cipher[0]==='A'?'B':'A')+stored.cipher.slice(1),id(1));
 assert.equal((await call(n,path)).status,409);
 n.local.prepare('DELETE FROM ai_dialog_turns WHERE provider=? AND id=?').run('gpt',id(1));assert.equal(n.local.prepare('SELECT count(*) n FROM ai_office_artifacts').get().n,0);assert.equal((await call(n,path)).status,404);assert.equal(calls.length,2);
});
test('migration absent rejects requested persistence before paid call; storage write failure returns valid one-time preview',async t=>{
 const n=makeNode(t);n.env.SVYAZ_AI_OFFICE_ARTIFACTS='1';await configure(n,'gpt',10);
 const original=globalThis.fetch,calls=[];const fixture={v:1,type:'docx',title:'QA',paragraphs:['valid synthetic document']};
 globalThis.fetch=async()=>{calls.push(1);return Response.json({output:[{type:'message',content:[{type:'output_text',text:JSON.stringify(fixture)}]}]});};t.after(()=>globalThis.fetch=original);
 n.local.exec('DROP TRIGGER ai_office_artifacts_delete_turn; DROP TABLE ai_office_artifacts');
 const cfg=(await ok(await history(n,'gpt')));assert.equal(cfg.officeStorage,undefined);
 const request={artifactType:'docx',model:cfg.config.model,persistOffice:true};
 assert.equal((await send(n,'gpt',1,'synthetic',request)).status,409);assert.equal(calls.length,0);assert.equal(n.local.prepare('SELECT count(*) n FROM gpt_requests').get().n,0);
 assert.equal((await call(n,'/api/ai-dialogs/artifact?provider=gpt&id='+id(1))).status,404);
 n.local.exec(readFileSync(new URL('0035_ai_office_artifacts.sql',migrationDir),'utf8'));
 n.local.exec("CREATE TRIGGER fail_office_write BEFORE INSERT ON ai_office_artifacts BEGIN SELECT RAISE(ABORT,'synthetic full disk'); END;");
 const result=await ok(await send(n,'gpt',2,'synthetic',request));assert.equal(result.turn.status,'answered');assert.equal(result.turn.artifact_saved,false);assert.deepEqual(JSON.parse(result.artifactJson),fixture);
 assert.equal(n.local.prepare('SELECT count(*) n FROM ai_office_artifacts').get().n,0);assert.equal(calls.length,1);
 const duplicate=await ok(await send(n,'gpt',2,'synthetic',request));assert.equal(duplicate.artifactJson,undefined);assert.equal(calls.length,1);
});
test('legacy contact API rejects photo fields with accurate private-dialog guidance; Grok provider 403 stays explicit and never retries/falls back',async t=>{
 const n=makeNode(t);n.env.SVYAZ_AI_ATTACHMENT_ANALYSIS='1';await configure(n,'grok');
 let calls=0;const original=globalThis.fetch;globalThis.fetch=async(url,init)=>{calls++;assert.equal(url,'https://api.grok.com/v1/responses');const body=JSON.parse(init.body);assert.equal(body.model,'grok-4.7');assert.equal(body.store,false);return Response.json({error:{code:'permission_denied',message:'private-provider-details'}},{status:403});};t.after(()=>globalThis.fetch=original);
 for(const field of ['photos','attachment','analysisConsent']){
  const response=await call(n,'/api/agent',{provider:'grok',contact:id(2),id:id(1),prompt:'photo',[field]:true});
  assert.equal(response.status,400);assert.match((await response.json()).error,/личный чат/);
 }
 assert.equal(calls,0);assert.equal((await ok(await history(n,'grok'))).config.used,0);
 const reply=await ok(await analyze(n,'grok',150,'What is in this image?'));assert.equal(reply.turn.status,'error');assert.match(reply.turn.error,/HTTP 403/);assert.match(reply.turn.error,/Responses.*grok-4.7/);assert.doesNotMatch(reply.turn.error,/private-provider-details/);assert.equal(calls,1);
 await ok(await analyze(n,'grok',150,'What is in this image?'));assert.equal(calls,1);assert.equal((await ok(await history(n,'grok'))).config.model,'grok-4.7');
 n.local.prepare("UPDATE agent_configs SET model='future-unverified' WHERE provider='grok'").run();assert.deepEqual((await ok(await history(n,'grok'))).attachmentAnalysis.formats,[]);
 assert.equal((await analyze(n,'grok',151,'photo',{model:'future-unverified'})).status,409);assert.equal(calls,1);
});
