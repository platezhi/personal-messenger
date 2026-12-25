import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync,readdirSync} from 'node:fs';
import worker from '../src/worker.js';
const root=new URL('../migrations/',import.meta.url),local=new DatabaseSync(':memory:');
const migrations=readdirSync(root).filter(x=>x.endsWith('.sql')).sort();
local.exec('PRAGMA foreign_keys=ON;'+migrations.filter(x=>!x.startsWith('0030')).map(x=>readFileSync(new URL(x,root),'utf8')).join('\n'));
let maxBindings=0,beforeBatch=null,afterBatch=null,onFetch=null;
const db={prepare(q){let args=[];const stmt=local.prepare(q);const wrapped={bind(...a){maxBindings=Math.max(maxBindings,a.length);assert.ok(a.length<=100,'D1 binding limit');args=a;return wrapped;},first:async()=>stmt.get(...args),all:async()=>({results:stmt.all(...args)}),run:async()=>stmt.run(...args),sync:()=>stmt.run(...args)};return wrapped;},batch:async stmts=>{if(beforeBatch){const f=beforeBatch;beforeBatch=null;f();}local.exec('BEGIN');let result;try{result=stmts.map(s=>s.sync());local.exec('COMMIT');}catch(e){local.exec('ROLLBACK');throw e;}if(afterBatch){const f=afterBatch;afterBatch=null;f();}return result;}};
const origin='https://a.shared-ai-test.workers.dev',key='a'.repeat(32),env={DB:db,OWNER_KEY:key,SVYAZ_GROUPS_MVP:'1',SVYAZ_AI_GROUPS:'1'},id=n=>n.toString(16).padStart(32,'0');
const call=(path,body,auth=key)=>worker.fetch(new Request(origin+path,{method:'POST',headers:{authorization:'Bearer '+auth,'content-type':'application/json'},body:JSON.stringify(body)}),env);
const ok=async r=>{assert.equal(r.status,200,await r.clone().text());return r.json();};
const group=id(300),member=id(301),human=id(302);
local.prepare("INSERT INTO gm_groups(id,origin,owner_member,title,created) VALUES(?,?,?,?,?)").run(group,origin,member,'Synthetic shared',Date.now());
local.prepare("INSERT INTO gm_members(group_id,member_id,origin,name,role,status) VALUES(?,?,?,?,?,'active')").run(group,member,origin,'Owner','admin');
local.prepare("INSERT INTO gm_members(group_id,member_id,origin,name,role,status) VALUES(?,?,?,?,?,'active')").run(group,human,'https://b.shared-ai-test.workers.dev','Вася','member');
local.prepare("INSERT INTO gm_events(group_id,seq,actor,client_id,kind,body,target,created) VALUES(?,1,?,?,'create',?,NULL,?)").run(group,member,id(303),JSON.stringify({title:'Synthetic shared',avatar:null}),Date.now());
const ga=(op,b={},auth=key)=>call('/api/group-ai/'+op,{group,...b},auth),events=()=>local.prepare("SELECT seq,actor,client_id,kind,body FROM gm_events WHERE group_id=? ORDER BY seq").all(group);
let count=0,requests=[];
globalThis.fetch=async(url,init)=>{count++;requests.push({url,body:JSON.parse(init.body)});if(onFetch){const act=onFetch;onFetch=null;await act();}return Response.json({output:[{type:'message',content:[{type:'output_text',text:'Mock answer'}]}]});};
const gpt='gpt-6-luna',grok='grok-4.7',gptSecret='sk-local-gpt-testing-abcdefghijkl',grokSecret='xai-local-testing-abcdefghijkl';
for(const [provider,model,secret] of [['gpt',gpt,gptSecret],['grok',grok,grokSecret]]){await ok(await call(provider==='gpt'?'/api/gpt-config':'/api/agent-config',{...(provider==='gpt'?{}:{provider}),key:secret,model,instructions:'PRIVATE_CONFIG_HISTORY',limit:100}));await ok(await ga('set',{provider,enabled:true,consent:true}));}
const resetQuota=()=>local.exec('DELETE FROM gpt_requests; DELETE FROM agent_requests;');
const dismiss=async(provider,rid)=>ok(await ga('dismiss',{provider,id:rid,confirm:true}));
// Missing additive migration and disabled new gate leave old private path intact.
assert.equal((await ga('shared-policy')).status,404);env.SVYAZ_AI_SHARED_DIRECT='1';assert.equal((await ga('shared-policy')).status,503);
let legacy={provider:'gpt',id:id(310),model:gpt,text:'@gpt private question',consent:true};
let previous=(await ok(await ga('ask',legacy))).turn;assert.equal(previous.status,'answered');assert.equal(count,1);assert.equal(events().length,1);await dismiss('gpt',legacy.id);
local.exec(readFileSync(new URL(migrations.find(x=>x.startsWith('0030')),root),'utf8'));
env.SVYAZ_AI_SHARED_DIRECT='1';
assert.equal((await ga('shared-policy',{},'wrong')).status,401);assert.equal((await ga('shared-policy',{group:id(999)})).status,403);
let state=await ok(await ga('shared-policy'));assert.equal(state.enabled,false);assert.equal(state.revision,0);assert.equal(state.ready,false);
const setPolicy=(s,enabled=true,provider='gpt')=>ga('shared-set',{enabled,defaultProvider:enabled?provider:null,expectedRevision:s.revision,audienceDigest:s.currentAudienceDigest,consent:true});
assert.equal((await ga('shared-set',{enabled:true,defaultProvider:'gpt',expectedRevision:0,audienceDigest:'0'.repeat(64),consent:true})).status,409);
assert.equal((await ga('shared-set',{enabled:true,defaultProvider:'gpt',expectedRevision:0,audienceDigest:state.currentAudienceDigest,consent:false})).status,400);
state=await ok(await setPolicy(state));assert.equal(state.ready,true);assert.equal(state.revision,1);
assert.equal((await setPolicy({...state,revision:0})).status,409);
const ask=(n,text='Что думаешь?',provider='gpt',route='default',policy=state)=>({provider,id:id(n),model:provider==='gpt'?gpt:grok,text,route,policyRevision:policy.revision,audienceDigest:policy.currentAudienceDigest,rosterDigest:policy.rosterDigest,consent:true});
const invalid=[ask(320,'Без вопроса'),ask(321,'Грок, привет?'),ask(329,'Грок что думаешь?'),ask(322,'Вася что думаешь?'),ask(323,'Что думаешь, Вася?'),ask(324,'@gpt вопрос?'),ask(325,'Что думаешь?','grok'),{...ask(326),consent:false},{...ask(327),history:['PRIVATE_HISTORY']},{...ask(328),audienceDigest:'0'.repeat(64)}];
for(const r of invalid)assert.ok([400,409].includes((await ga('shared-ask',r)).status));
assert.equal(events().length,1);assert.equal(count,1);
resetQuota();
const shared=ask(330,'Что думаешь?');
const simultaneous=await Promise.all([ga('shared-ask',shared),ga('shared-ask',shared)]);for(const r of simultaneous)assert.equal(r.status,200,await r.clone().text());
const finished=await ok(await ga('shared-ask',shared));assert.equal(finished.published,true);assert.equal(count,2);
let feed=events();assert.equal(feed.length,3);assert.deepEqual(JSON.parse(feed[1].body),{text:'Что думаешь?'});assert.deepEqual(JSON.parse(feed[2].body),{text:'[ИИ GPT от владельца] Mock answer'});assert.equal(feed[2].client_id,shared.id);
assert.equal((await ok(await ga('latest'))).turn,null);assert.equal(local.prepare('SELECT count(*) n FROM gm_ai_shared_intents').get().n,1);
assert.ok(!JSON.stringify(requests.at(-1)).includes('PRIVATE_CONFIG_HISTORY'));
assert.ok(JSON.stringify(requests.at(-1)).includes('Что думаешь?'));
assert.equal((await ga('shared-ask',{...shared,text:'Другой вопрос?'})).status,409);
assert.equal((await ga('ask',{...legacy,id:shared.id})).status,409);
// Explicit named routing with original visible owner message and one provider.
resetQuota();const addressed=ask(331,'Грок, скажи привет','grok','named');
assert.equal((await ok(await ga('shared-ask',addressed))).published,true);assert.equal(count,3);
feed=events();assert.equal(feed.length,5);assert.deepEqual(JSON.parse(feed[3].body),{text:'Грок, скажи привет'});assert.deepEqual(JSON.parse(feed[4].body),{text:'[ИИ Grok от владельца] Mock answer'});
assert.ok(requests.at(-1).url.includes('grok.com'));assert.ok(!JSON.stringify(requests.at(-1).body).includes('Грок,'));
assert.ok(JSON.stringify(requests.at(-1).body).includes('скажи привет'));
resetQuota();const private2={...legacy,id:id(332)};await ok(await ga('ask',private2));assert.equal(count,4);
assert.equal((await ga('shared-ask',ask(332))).status,409);assert.equal(events().length,5);await dismiss('gpt',private2.id);
// Secret text cannot escape via group log or provider. Current prompt is all sent.
resetQuota();const redacted=ask(333,'Ключ '+key+' и '+gptSecret+' и https://x/#invite=syntheticprivate?');
assert.equal((await ok(await ga('shared-ask',redacted))).published,true);
assert.ok(!JSON.stringify(events()).includes(key));assert.ok(!JSON.stringify(events()).includes(gptSecret));assert.ok(!JSON.stringify(requests.at(-1).body).includes(key));
assert.ok(!JSON.stringify(requests.at(-1).body).includes('syntheticprivate'));assert.equal(count,5);
// The active audience change invalidates old opt-in, including named collision.
local.prepare("UPDATE gm_members SET name='ГПТ' WHERE group_id=? AND member_id=?").run(group,human);
let changed=await ok(await ga('shared-policy'));assert.equal(changed.ready,false);assert.equal(changed.needsConsent,true);
assert.equal((await ga('shared-ask',ask(340))).status,409);
state=await ok(await setPolicy(changed));
assert.equal((await ga('shared-ask',ask(341,'ГПТ, ответ','gpt','named'))).status,409);
local.prepare("UPDATE gm_members SET name='Вася' WHERE group_id=? AND member_id=?").run(group,human);
state=await ok(await setPolicy(await ok(await ga('shared-policy'))));
let before=events().length;resetQuota();
// Change exact snapshot between preflight and claim: no quota, no question, no call.
beforeBatch=()=>local.prepare("UPDATE gm_members SET name='Новый' WHERE group_id=? AND member_id=?").run(group,human);
const blocked=await ga('shared-ask',ask(342));assert.equal(blocked.status,429);assert.equal(count,5);assert.equal(events().length,before);
local.prepare("UPDATE gm_members SET name='Вася' WHERE group_id=? AND member_id=?").run(group,human);
state=await ok(await setPolicy(await ok(await ga('shared-policy'))));
// After atomic question but before provider: no provider call, durable error sidecar.
afterBatch=()=>local.prepare("UPDATE gm_members SET name='Новый' WHERE group_id=? AND member_id=?").run(group,human);
const canceled=await ok(await ga('shared-ask',ask(343)));assert.equal(canceled.turn.status,'error');assert.equal(canceled.turn.shared,true);assert.equal(count,5);assert.equal(events().length,before+1);
await dismiss('gpt',id(343));resetQuota();local.prepare("UPDATE gm_members SET name='Вася' WHERE group_id=? AND member_id=?").run(group,human);
state=await ok(await setPolicy(await ok(await ga('shared-policy'))));
// True join event during provider request; new member's joinedSeq is after question.
const guest=id(350);
function join(){const seq=local.prepare('SELECT seq FROM gm_groups WHERE id=?').get(group).seq+1;local.prepare("INSERT INTO gm_members(group_id,member_id,origin,name,role,status,expires) VALUES(?,?,?,?,?,'invited',?)").run(group,guest,'https://c.shared-ai-test.workers.dev','Guest','member',Date.now()+60000);local.prepare("INSERT INTO gm_events(group_id,seq,actor,client_id,kind,body,created) VALUES(?,?,?,?, 'join',?,?)").run(group,seq,guest,id(351),JSON.stringify({name:'Guest',activeHash:'b'.repeat(64)}),Date.now());}
function leave(){const seq=local.prepare('SELECT seq FROM gm_groups WHERE id=?').get(group).seq+1;local.prepare("INSERT INTO gm_events(group_id,seq,actor,client_id,kind,body,created) VALUES(?,?,?,?, 'leave','{}',?)").run(group,seq,guest,id(352),Date.now());}
onFetch=()=>{join();leave();};
const beforeJoin=events().length,joined=await ok(await ga('shared-ask',ask(344)));assert.equal(joined.published,false);assert.equal(joined.turn.status,'answered');assert.equal(joined.turn.shared,true);assert.equal(count,6);assert.equal(events().length,beforeJoin+3);
const current=(await ok(await ga('shared-policy')));assert.equal(current.ready,true); // final roster same, but continuity guard blocked this turn.
assert.equal((await ok(await ga('shared-ask',ask(344)))).turn.status,'answered');assert.equal(count,6);
assert.equal((await ok(await ga('latest'))).turn.id,id(344));
await dismiss('gpt',id(344));resetQuota();
// Disabling the per-group policy while the request is in flight prevents auto-publication.
onFetch=async()=>{await ok(await setPolicy(state,false));};
const policyRace=await ok(await ga('shared-ask',ask(345)));assert.equal(policyRace.published,false);assert.equal(policyRace.turn.status,'answered');assert.equal(count,7);await dismiss('gpt',id(345));
state=await ok(await setPolicy(await ok(await ga('shared-policy'))));resetQuota();
// Changing the chosen model/roster during request fails automatic publication.
onFetch=async()=>{await ok(await ga('set',{provider:'grok',enabled:false,consent:true}));};
const rosterRace=await ok(await ga('shared-ask',ask(346)));assert.equal(rosterRace.published,false);assert.equal(rosterRace.turn.status,'answered');assert.equal(count,8);await dismiss('gpt',id(346));resetQuota();
state=await ok(await ga('shared-policy'));assert.equal(state.ready,true);
// The selected configured key may change without changing public roster metadata.
onFetch=async()=>{await ok(await call('/api/gpt-config',{key:'sk-local-rotated-fixture-abcdefghijkl',model:gpt,instructions:'PRIVATE_ROTATED_CONFIG',limit:100}));};
const keyRace=await ok(await ga('shared-ask',ask(349)));assert.equal(keyRace.published,false);assert.equal(keyRace.turn.status,'answered');assert.equal(count,9);await dismiss('gpt',id(349));resetQuota();
state=await ok(await ga('shared-policy'));
 // 25-person audience stays within the D1 100-bind limit. One selected provider only.
for(let i=0;i<23;i++)local.prepare("INSERT INTO gm_members(group_id,member_id,origin,name,role,status) VALUES(?,?,?,?,?,'active')").run(group,id(500+i),'https://m'+i+'.shared-ai-test.workers.dev','Person'+i,'member');
state=await ok(await setPolicy(await ok(await ga('shared-policy'))));
assert.equal((await ok(await ga('shared-ask',ask(347)))).published,true);assert.equal(count,10);
assert.ok(maxBindings<=100);assert.equal(local.prepare('SELECT count(*) n FROM ai_dialog_turns').get().n,0);
env.SVYAZ_AI_SHARED_DIRECT='0';assert.equal((await ga('shared-policy')).status,404);assert.equal((await ga('shared-ask',ask(348))).status,404);assert.equal(count,10);
console.log('PASS shared policy/one provider, explicit routes, audience/roster/consent races, old migration/gate-off, durable replay; max D1 binds '+maxBindings);
