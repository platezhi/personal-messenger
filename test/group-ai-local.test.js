import assert from 'node:assert/strict';import {DatabaseSync} from 'node:sqlite';import {readFileSync,readdirSync} from 'node:fs';import {pathToFileURL} from 'node:url';
const root=new URL('..',import.meta.url).pathname.replace(/\/$/,'');
import worker from '../src/worker.js';
const local=new DatabaseSync(':memory:');local.exec('PRAGMA foreign_keys=ON;'+readdirSync(root+'/migrations').filter(x=>x.endsWith('.sql')).sort().map(x=>readFileSync(root+'/migrations/'+x,'utf8')).join('\n'));
const db={prepare(q){let args=[];const stmt=local.prepare(q);const wrapped={bind(...a){args=a;return wrapped;},first:async()=>stmt.get(...args),all:async()=>({results:stmt.all(...args)}),run:async()=>stmt.run(...args),sync:()=>stmt.run(...args)};return wrapped;},batch:async stmts=>{local.exec('BEGIN');try{const r=stmts.map(s=>s.sync());local.exec('COMMIT');return r;}catch(e){local.exec('ROLLBACK');throw e;}}};
const origin='https://a.ai-dialogs.workers.dev',key='a'.repeat(32),env={DB:db,OWNER_KEY:key,SVYAZ_GROUPS_MVP:'1'},id=n=>n.toString(16).padStart(32,'0');
const call=(path,body,auth=key)=>worker.fetch(new Request(origin+path,{method:'POST',headers:{authorization:'Bearer '+auth,'content-type':'application/json'},body:JSON.stringify(body)}),env);
const ok=async r=>{assert.equal(r.status,200,await r.clone().text());return r.json();};
const group=id(200),member=id(201);
local.prepare("INSERT INTO gm_groups(id,origin,owner_member,title,created) VALUES(?,?,?,?,?)").run(group,origin,member,'Synthetic',Date.now());
local.prepare("INSERT INTO gm_members(group_id,member_id,origin,name,role,status) VALUES(?,?,?,?,'admin','active')").run(group,member,origin,'Owner');
local.prepare("INSERT INTO gm_events(group_id,seq,actor,client_id,kind,body,target,created) VALUES(?,1,?,?,'create',?,NULL,?)").run(group,member,id(202),JSON.stringify({title:'Synthetic',avatar:null}),Date.now());
let count=0;const requests=[];globalThis.fetch=async(url,init)=>{count++;const body=JSON.parse(init.body);requests.push(body);return Response.json(url.includes('anthropic')?{content:[{type:'text',text:'answer'}]}:url.includes('generativelanguage')?{steps:[{type:'model_output',content:[{type:'text',text:'answer'}]}]}:url.includes('deepseek')?{choices:[{message:{content:'answer'}}]}:{output:[{type:'message',content:[{type:'output_text',text:'answer'}]}]});};
const ga=(op,b={},auth=key)=>call('/api/group-ai/'+op,{group,...b},auth);
assert.equal((await ga('list')).status,404);assert.equal((await ga('latest')).status,404);assert.equal((await call('/api/group-ai/capabilities',{})).status,404);env.SVYAZ_AI_GROUPS='1';assert.equal((await call('/api/group-ai/capabilities',{},'wrong')).status,401);assert.deepEqual((await ok(await call('/api/group-ai/capabilities',{}))).agents,[]);assert.equal((await call('/api/group-ai/capabilities',{group})).status,400);assert.equal((await ga('list',{},'wrong')).status,401);assert.equal((await ga('list',{group:id(999)})).status,403);
const cfg={gpt:['sk-local-gpt-fixture-abcdefghijkl','gpt-6-luna'],grok:['xai-local-fixture-abcdefghijkl','grok-4.7'],claude:['sk-ant-local-fixture-abcdefghijkl','claude-haiku-5-5'],gemini:['localfixtureabcdefghijklmnop','gemini-helium'],deepseek:['sk-local-fixture-abcdefghijkl','deepseek-flash']};
for(const [p,[secret,model]] of Object.entries(cfg))await ok(await call(p==='gpt'?'/api/gpt-config':'/api/agent-config',{...(p==='gpt'?{}:{provider:p}),key:secret,model,instructions:'PRIVATE_CONFIG_INSTRUCTIONS',limit:1}));
assert.equal((await ok(await ga('list'))).agents.length,5);
const caps=await ok(await call('/api/group-ai/capabilities',{}));assert.equal(caps.soloDirect,false);assert.equal((await ok(await ga('list'))).soloDirect,false);assert.deepEqual(caps.agents.map(a=>a.provider),Object.keys(cfg));assert.ok(caps.agents.every(a=>a.configured&&Object.keys(a).sort().join(',')==='configured,model,provider'));assert.ok(!JSON.stringify(caps).includes('PRIVATE_CONFIG_INSTRUCTIONS'));assert.equal(count,0);
for(const [i,p] of Object.keys(cfg).entries()){
 const model=cfg[p][1],rid=id(i+1),ask={provider:p,id:rid,model,text:'@'+p+' test prompt',consent:true};
 assert.equal((await ga('ask',ask)).status,409);
 await ok(await ga('set',{provider:p,enabled:true,consent:true}));
 assert.equal((await ga('ask',{...ask,consent:false})).status,400);
 assert.equal((await ga('ask',{...ask,context:['private']})).status,400);
 assert.equal((await ga('ask',{...ask,text:'@other test'})).status,400);
 const both=await Promise.all([ga('ask',ask),ga('ask',ask)]);
 // Losing concurrent call may see pending, but only one paid invocation.
 for(const r of both)assert.equal(r.status,200,await r.clone().text());
 const answer=(await ok(await ga('ask',ask))).turn;assert.equal(answer.status,'answered');assert.equal(count,i+1);
 const recovered=await ok(await ga('latest'));assert.equal(recovered.group,group);assert.equal(recovered.turn.id,rid);assert.equal(recovered.turn.answer,'answer');assert.deepEqual(Object.keys(recovered.turn).sort(),['answer','created','id','model','provider','status']);assert.ok(!JSON.stringify(recovered).includes('test prompt'));assert.equal((await ga('latest',{},'wrong')).status,401);
 if(i===0){await ok(await ga('set',{provider:'grok',enabled:true,consent:true}));assert.equal((await ga('ask',{provider:'grok',id:id(777),model:cfg.grok[1],text:'@grok other attempt',consent:true})).status,429);assert.equal(count,1);await ok(await ga('set',{provider:'grok',enabled:false,consent:true}));}

 assert.equal((await ga('ask',{...ask,text:'@'+p+' changed'})).status,409);
 assert.equal((await ga('ask',{...ask,id:id(i+50)})).status,429);
 assert.ok(!JSON.stringify(requests.at(-1)).includes('PRIVATE_CONFIG_INSTRUCTIONS'));
 assert.equal(local.prepare('SELECT count(*) n FROM gm_events').get().n,i+1);
 assert.equal((await ga('publish',{provider:p,id:rid,consent:true,expectedSeq:999})).status,409);
 const pub={provider:p,id:rid,consent:true,expectedSeq:i+1};await ok(await ga('publish',pub));await ok(await ga('publish',pub));assert.equal((await ok(await ga('latest'))).turn,null);assert.equal((await ga('ask',ask)).status,409);
 assert.equal(local.prepare('SELECT count(*) n FROM gm_events').get().n,i+2);
}
assert.equal(local.prepare('SELECT count(*) n FROM ai_dialog_turns').get().n,0);
assert.equal(local.prepare('SELECT count(*) n FROM gm_members').get().n,1);
assert.equal(count,5);

// Recovery remains scoped to one active group, never returns a prior published
// result, and explicit dismissal suppresses a paid answer across reloads.
const second=id(900),secondMember=id(901);
local.prepare("INSERT INTO gm_groups(id,origin,owner_member,title,created) VALUES(?,?,?,?,?)").run(second,origin,secondMember,'Second synthetic',Date.now());
local.prepare("INSERT INTO gm_members(group_id,member_id,origin,name,role,status) VALUES(?,?,?,?,'admin','active')").run(second,secondMember,origin,'Owner');
local.prepare("INSERT INTO gm_events(group_id,seq,actor,client_id,kind,body,target,created) VALUES(?,1,?,?,'create',?,NULL,?)").run(second,secondMember,id(902),JSON.stringify({title:'Second synthetic',avatar:null}),Date.now());
const ga2=(op,b={})=>ga(op,{group:second,...b});
await ok(await ga2('set',{provider:'gpt',enabled:true,consent:true}));local.exec('DELETE FROM gpt_requests'); // isolated synthetic fixture only
const secondAsk={provider:'gpt',id:id(903),model:cfg.gpt[1],text:'@gpt private second',consent:true};
await ok(await ga2('ask',secondAsk));assert.equal(count,6);
assert.equal((await ok(await ga('latest'))).turn,null);assert.equal((await ok(await ga2('latest'))).turn.id,secondAsk.id);
assert.equal((await ga('dismiss',{provider:'gpt',id:secondAsk.id,confirm:true})).status,409);
assert.equal((await ga2('dismiss',{provider:'gpt',id:secondAsk.id,confirm:false})).status,400);
assert.deepEqual(await ok(await ga2('dismiss',{provider:'gpt',id:secondAsk.id,confirm:true})),{dismissed:true});
assert.deepEqual(await ok(await ga2('dismiss',{provider:'gpt',id:secondAsk.id,confirm:true})),{dismissed:true});
assert.equal((await ok(await ga2('latest'))).turn,null);assert.equal((await ga2('publish',{provider:'gpt',id:secondAsk.id,consent:true,expectedSeq:1})).status,409);assert.equal((await ga2('ask',secondAsk)).status,409);assert.equal(count,6);
local.exec('DELETE FROM gpt_requests');
const revisedAsk={...secondAsk,id:id(904)};await ok(await ga2('ask',revisedAsk));assert.equal(count,7);
await ok(await ga2('set',{provider:'gpt',enabled:false,consent:true}));await ok(await ga2('set',{provider:'gpt',enabled:true,consent:true}));
assert.equal((await ok(await ga2('latest'))).turn,null);assert.equal((await ga2('publish',{provider:'gpt',id:revisedAsk.id,consent:true,expectedSeq:1})).status,409);assert.equal((await ga2('ask',revisedAsk)).status,409);
const revision=local.prepare("SELECT revision FROM gm_ai_roster WHERE group_id=? AND provider='gpt'").get(second).revision;
local.prepare("INSERT INTO gm_ai_turns(group_id,provider,id,receipt,model,revision,status,created) VALUES(?,?,?,?,?,?,'pending',?)").run(second,'gpt',id(905),'synthetic receipt',cfg.gpt[1],revision,Date.now());
const pending=await ok(await ga2('latest'));assert.equal(pending.turn.status,'pending');assert.equal(pending.turn.answer,null);assert.equal(count,7);
env.SVYAZ_AI_GROUPS='0';assert.equal((await ga2('latest')).status,404);assert.equal((await ga2('dismiss',{provider:'gpt',id:id(905),confirm:true})).status,404);env.SVYAZ_AI_GROUPS='1';
const blocked=await ga2('ask',{...secondAsk,id:id(950)});assert.equal(blocked.status,429);assert.match((await blocked.json()).error,/незакрытый запрос/);assert.equal(count,7);
await ok(await ga2('dismiss',{provider:'gpt',id:id(905),confirm:true}));assert.equal((await ok(await ga2('latest'))).turn,null);
// A late result after explicit dismissal never reappears or publishes, and does not erase the reservation.
local.prepare("UPDATE gm_ai_turns SET status='answered',answer='late answer' WHERE id=?").run(id(905));
assert.equal((await ok(await ga2('latest'))).turn,null);assert.equal((await ga2('publish',{provider:'gpt',id:id(905),consent:true,expectedSeq:1})).status,409);assert.equal(count,7);


// Real SQLite batch: only explicit direct solo mode saves a redacted question
// and may publish the same answer automatically while the audience stays solo.
local.exec('DELETE FROM gpt_requests');
const direct={provider:'gpt',id:id(906),model:cfg.gpt[1],text:'@gpt Hello solo',consent:true,solo:true};
assert.equal((await ga2('ask',direct)).status,409);assert.equal(count,7);env.SVYAZ_AI_SOLO_DIRECT='1';assert.equal((await ok(await ga2('list'))).soloDirect,true);
assert.equal((await ga2('ask',{...direct,solo:false})).status,400);assert.equal((await ga2('ask',{...direct,text:'@gpt '+ 'я'.repeat(1100)})).status,400);
const beforeSolo=local.prepare('SELECT count(*) n FROM gm_events WHERE group_id=?').get(second).n;
const soloAnswer=(await ok(await ga2('ask',direct))).turn;assert.equal(soloAnswer.solo,true);assert.equal(soloAnswer.status,'answered');assert.equal(count,8);
assert.equal(local.prepare('SELECT count(*) n FROM gm_events WHERE group_id=?').get(second).n,beforeSolo+1);
const questionEvent=local.prepare("SELECT actor,body,client_id FROM gm_events WHERE group_id=? AND kind='message' ORDER BY seq DESC LIMIT 1").get(second);assert.equal(questionEvent.actor,secondMember);assert.deepEqual(JSON.parse(questionEvent.body),{text:'Hello solo'});assert.notEqual(questionEvent.client_id,direct.id);
assert.equal((await ok(await ga2('latest'))).turn.solo,true);assert.equal((await ok(await ga2('ask',direct))).turn.solo,true);assert.equal(count,8);
const seq=local.prepare('SELECT seq FROM gm_groups WHERE id=?').get(second).seq,pub={provider:'gpt',id:direct.id,consent:true,expectedSeq:seq,solo:true};
env.SVYAZ_AI_SOLO_DIRECT='0';assert.equal((await ok(await ga2('latest'))).turn.solo,true);assert.equal((await ga2('publish',pub)).status,409);assert.equal(local.prepare('SELECT count(*) n FROM gm_events WHERE group_id=?').get(second).n,beforeSolo+1);env.SVYAZ_AI_SOLO_DIRECT='1';
assert.equal((await ga2('publish',{...pub,expectedSeq:999})).status,409);
local.prepare("INSERT INTO gm_members(group_id,member_id,origin,name,role,status) VALUES(?,?,?,?,'member','active')").run(second,id(907),'https://other.synthetic.workers.dev','Human');
assert.equal((await ga2('publish',pub)).status,409);assert.equal(local.prepare('SELECT count(*) n FROM gm_events WHERE group_id=?').get(second).n,beforeSolo+1);
local.prepare('DELETE FROM gm_members WHERE group_id=? AND member_id=?').run(second,id(907));
await ok(await ga2('set',{provider:'grok',enabled:true,consent:true}));assert.equal((await ga2('publish',pub)).status,409);await ok(await ga2('set',{provider:'grok',enabled:false,consent:true}));
await ok(await ga2('publish',pub));await ok(await ga2('publish',pub));assert.equal(local.prepare('SELECT count(*) n FROM gm_events WHERE group_id=?').get(second).n,beforeSolo+2);assert.equal((await ok(await ga2('latest'))).turn,null);assert.equal(count,8);
assert.deepEqual((await ok(await ga2('transcript',{ids:[direct.id,questionEvent.client_id]}))).published,[{id:direct.id,provider:'gpt'}]);assert.deepEqual((await ok(await ga('transcript',{ids:[direct.id]}))).published,[]);
assert.equal((await call('/api/group-ai/transcript',{group:second,ids:[direct.id]},'wrong')).status,401);
local.exec('DELETE FROM gpt_requests');await ok(await ga2('set',{provider:'grok',enabled:true,consent:true}));assert.equal((await ga2('ask',{...direct,id:id(908)})).status,409);assert.equal(count,8);await ok(await ga2('set',{provider:'grok',enabled:false,consent:true}));

// A named command cannot charge when a real active member has an alias of that
// provider, even if the client could not see the new member yet. Explicit @
// is a distinct, owner-authorized request and may still be submitted.
local.exec('DELETE FROM gpt_requests');
local.prepare("INSERT INTO gm_members(group_id,member_id,origin,name,role,status) VALUES(?,?,?,?,'member','active')").run(second,id(909),'https://named.synthetic.workers.dev','ГПТ');
const named={...direct,id:id(910),text:'@gpt named conflict',named:true};delete named.solo;
assert.equal((await ga2('ask',named)).status,409);assert.equal(count,8);
const explicit={...named,id:id(911)};delete explicit.named;assert.equal((await ok(await ga2('ask',explicit))).turn.status,'answered');assert.equal(count,9);
await ok(await ga2('dismiss',{provider:'gpt',id:explicit.id,confirm:true}));local.prepare('DELETE FROM gm_members WHERE group_id=? AND member_id=?').run(second,id(909));local.exec('DELETE FROM gpt_requests');
const goodNamed={...named,id:id(912),text:'@gpt named without collision'};assert.equal((await ok(await ga2('ask',goodNamed))).turn.status,'answered');assert.equal(count,10);const wrongReceipt={...goodNamed};delete wrongReceipt.named;assert.equal((await ga2('ask',wrongReceipt)).status,409);

// Force the precise race at the local DB adapter boundary. Member IDs and
// names are checked atomically at claim, and read again before provider call.
await ok(await ga2('dismiss',{provider:'gpt',id:goodNamed.id,confirm:true}));local.exec('DELETE FROM gpt_requests');
const originalBatch=db.batch;
const conflictId=id(913),insertConflict=()=>local.prepare("INSERT INTO gm_members(group_id,member_id,origin,name,role,status) VALUES(?,?,?,?,'member','active')").run(second,conflictId,'https://race.synthetic.workers.dev','ChatGPT');
db.batch=async stmts=>{db.batch=originalBatch;insertConflict();return originalBatch(stmts);};
const beforeRace=await ga2('ask',{...goodNamed,id:id(914)});assert.equal(beforeRace.status,429);assert.equal(count,10);assert.equal(local.prepare('SELECT count(*) n FROM gm_ai_turns WHERE id=?').get(id(914)).n,0);
local.prepare('DELETE FROM gm_members WHERE group_id=? AND member_id=?').run(second,conflictId);
db.batch=async stmts=>{db.batch=originalBatch;const batchResult=await originalBatch(stmts);insertConflict();return batchResult;};
const afterRace=await ok(await ga2('ask',{...goodNamed,id:id(915)}));assert.equal(afterRace.turn.status,'error');assert.equal(count,10);assert.equal(local.prepare('SELECT status FROM gm_ai_turns WHERE id=?').get(id(915)).status,'error');
local.prepare('DELETE FROM gm_members WHERE group_id=? AND member_id=?').run(second,conflictId);
console.log('PASS exact worker 5 providers, owner gate/roster/quota/duplicates/publish, no private instructions or history, no federation changes');

// Truncation includes a visible marker within the existing UTF-8 DB cap.
await ok(await ga2('dismiss',{provider:'gpt',id:id(915),confirm:true}));local.exec('DELETE FROM gpt_requests');
globalThis.fetch=async()=>{count++;return Response.json({output:[{type:'message',content:[{type:'output_text',text:'я'.repeat(1200)}]}]});};
const long=(await ok(await ga2('ask',{...secondAsk,id:id(951)}))).turn;
assert.equal(long.status,'answered');assert.ok(long.answer.endsWith('[Ответ сокращён]'));assert.ok(Buffer.byteLength(long.answer)<=1800);assert.equal(count,11);
