import {test} from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync,readdirSync} from 'node:fs';
import worker from '../src/worker.js';
import {translateUi} from '../public/i18n.js';
const dir=new URL('../migrations/',import.meta.url),schema=readdirSync(dir).filter(x=>x.endsWith('.sql')).sort().map(x=>readFileSync(new URL(x,dir),'utf8')).join('\n');
const owner='owner-grok-fixture-'+ 'a'.repeat(32),secret='xai-synthetic-'+ 'b'.repeat(24),origin='https://grok.fixture.workers.dev';
async function fixture(t){
 const db=new DatabaseSync(':memory:');db.exec(schema);
 const queries=[],calls=[],real=globalThis.fetch;
 let response=()=>Response.json({});
 globalThis.fetch=async(url,init)=>{
  assert.equal(url,'https://api.grok.com/v1/api-key');assert.equal(init.method,'GET');assert.equal(init.redirect,'error');
  assert.deepEqual(init.headers,{Accept:'application/json',Authorization:'Bearer '+secret});assert.equal(init.body,undefined);assert.ok(init.signal);
  calls.push(url);return response(init);
 };
 t.after(()=>{globalThis.fetch=real;db.close();});
 const DB={prepare(q){queries.push(q);const st=db.prepare(q);return {bind(...args){return {first:async()=>st.get(...args),all:async()=>({results:st.all(...args)}),run:async()=>st.run(...args)};}}}};
 const env={OWNER_KEY:owner,DB},call=(path,body,key=owner,method=body===undefined?'GET':'POST')=>worker.fetch(new Request(origin+path,{method,headers:{authorization:'Bearer '+key,'content-type':'application/json'},body:body===undefined?undefined:JSON.stringify(body)}),env);
 const setup=()=>call('/api/agent-config',{provider:'grok',model:'grok-4.7',key:secret,instructions:'private config',limit:1});
 const check=()=>call('/api/grok-access',{confirm:true});
 return {db,queries,calls,call,setup,check,respond:fn=>response=fn};
}
const flags={api_key_blocked:false,api_key_disabled:false,team_blocked:false};
const checkKeys=['status','keyBlocked','keyDisabled','teamBlocked','endpoint','model'].sort();

test('owner consent + fixed endpoint only, existing encrypted vault, NO writes or quota, exact safe projection',async t=>{
 const f=await fixture(t);
 assert.equal((await f.call('/api/grok-access',{confirm:true},'wrong')).status,401);
 assert.equal((await f.call('/api/grok-access')).status,405);
 for(const data of [{confirm:false},{confirm:true,provider:'grok'},{confirm:true,url:'https://evil.invalid/'},{confirm:true,prompt:'secret'}])assert.equal((await f.call('/api/grok-access',data)).status,400);
 assert.equal((await f.call('/api/grok-access?url=evil',{confirm:true})).status,400);
 assert.equal((await (await f.check()).json()).status,'unconfigured');assert.equal(f.calls.length,0);
 assert.equal((await f.setup()).status,200);const config=f.db.prepare('SELECT * FROM agent_configs').get(),changes=f.db.prepare('SELECT total_changes() n').get().n;
 assert.notEqual(config.key_cipher,secret);f.queries.length=0;
 f.respond(()=>Response.json({...flags,acls:['api-key:endpoint:*','api-key:model:grok-4.7'],name:secret,api_key_id:owner,redacted_api_key:'raw forbidden',team_id:'team-secret'}));
 const res=await f.check(),d=await res.json();assert.equal(res.status,200);assert.equal(res.headers.get('cache-control'),'no-store');assert.deepEqual(Object.keys(d).sort(),checkKeys);
 assert.deepEqual(d,{status:'ok',keyBlocked:'no',keyDisabled:'no',teamBlocked:'no',endpoint:'allowed',model:'allowed'});
 assert.equal(f.calls.length,1);assert.equal(f.db.prepare('SELECT total_changes() n').get().n,changes);assert.deepEqual(f.db.prepare('SELECT * FROM agent_configs').get(),config);
 assert.equal(f.db.prepare('SELECT count(*) n FROM agent_requests').get().n,0);assert.equal(f.db.prepare('SELECT count(*) n FROM gpt_requests').get().n,0);
 assert.deepEqual(f.queries,['SELECT key_salt,key_iv,key_cipher,model FROM agent_configs WHERE provider=?']);
 assert.ok(!JSON.stringify(d).includes(secret)&&!JSON.stringify(d).includes(owner)&&!JSON.stringify(d).includes('team-secret'));
});
test('ACL wildcard, exact model match and conservative named endpoint handling; invalid fields remain unknown',async t=>{
 const f=await fixture(t);await f.setup();
 const cases=[
  [[], 'denied','denied'],[['api-key:endpoint:chat','api-key:model:*'],'unknown','allowed'],
  [['api-key:endpoint:responses','api-key:model:grok-other'],'unknown','denied'],
  [['api-key:endpoint:*','api-key:model:grok-*'],'allowed','unknown'],
  [['api-key:model:grok-4.7'],'denied','allowed'],[['api-key:endpoint:*','api-key:model:*'],'allowed','allowed'],
  [['not-a-documented-acl'],'unknown','unknown'],[undefined,'unknown','unknown'],[[{}],'unknown','unknown']
 ];
 for(const [acls,endpoint,model] of cases){
  f.respond(()=>Response.json({api_key_blocked:true,api_key_disabled:'false',team_blocked:true,acls}));
  const d=await (await f.check()).json();assert.equal(d.status,'ok');assert.equal(d.keyBlocked,'yes');assert.equal(d.keyDisabled,'unknown');assert.equal(d.teamBlocked,'yes');assert.equal(d.endpoint,endpoint);assert.equal(d.model,model);
 }
 assert.equal(f.calls.length,cases.length);
 f.db.prepare("UPDATE agent_configs SET model='legacy-model' WHERE provider='grok'").run();f.respond(()=>Response.json({...flags,acls:['api-key:endpoint:*','api-key:model:*']}));assert.equal((await (await f.check()).json()).model,'unknown');
});
test('HTTP failures, network, malformed body and timeout remain safe categories without retries',async t=>{
 const f=await fixture(t);await f.setup();
 for(const [status,expected] of [[401,'unauthorized'],[403,'forbidden'],[429,'rate'],[503,'unavailable'],[504,'timeout'],[400,'other_http']]){
  f.respond(()=>Response.json({api_key_blocked:true,error:secret+owner},{status}));const before=f.calls.length,d=await (await f.check()).json();assert.equal(d.status,expected);assert.equal(d.keyBlocked,'unknown');assert.equal(d.endpoint,'unknown');assert.equal(f.calls.length,before+1);assert.ok(!JSON.stringify(d).includes(secret));
 }
 for(const reply of [()=>new Response('not JSON '+secret),()=>Response.json({name:secret}),()=>new Response('x'.repeat(9000)+secret)]){
  f.respond(reply);assert.equal((await (await f.check()).json()).status,'bad_response');
 }
 f.respond(()=>{throw Error('raw '+secret)});assert.equal((await (await f.check()).json()).status,'network');
 const real=AbortSignal.timeout;AbortSignal.timeout=()=>{const controller=new AbortController();queueMicrotask(()=>controller.abort());return controller.signal;};
 try{f.respond(async init=>{await new Promise(resolve=>queueMicrotask(resolve));assert.ok(init.signal.aborted);throw Error('raw '+secret);});const before=f.calls.length;assert.equal((await (await f.check()).json()).status,'timeout');assert.equal(f.calls.length,before+1);}
 finally{AbortSignal.timeout=real;}
 f.db.prepare("UPDATE agent_configs SET key_cipher='invalid' WHERE provider='grok'").run();const before=f.calls.length;assert.equal((await (await f.check()).json()).status,'vault_error');assert.equal(f.calls.length,before);
});
test('localized owner settings button invokes exactly once per explicit click, never renders untrusted provider text',async()=>{
 const app=readFileSync(new URL('../public/app.js',import.meta.url),'utf8'),start=app.indexOf('function grokAccessSummary'),end=app.indexOf('async function showAgentConfig',start);
 const source=app.slice(start,end);
 let lang='en',requests=[],resolve;const modal={open:true},title={textContent:'My Grok'};
 const node=(tag,text='')=>({tag,textContent:text,isConnected:true,disabled:false,children:[],setAttribute(){},append(...x){this.children.push(...x);}});const btn=(text,fn)=>({...node('button',text),onclick:fn});
 const make=new Function('key','node','btn','$','api','uiText',source+'\nreturn {format:grokAccessSummary,control:grokAccessControl};');
 const ui=make(owner,node,btn,n=>n==='modal'?modal:title,(path,body)=>{requests.push({path,body});return new Promise(r=>resolve=r);},v=>translateUi(lang,v));
 assert.match(ui.format({status:'forbidden',raw:secret}),/HTTP 403/);assert.match(ui.format({status:'ok',keyBlocked:'yes',keyDisabled:'no',teamBlocked:'unknown',endpoint:'allowed',model:'denied'}),/Key blocked: Yes.*Saved model access: Not granted in ACL/);
 assert.equal(ui.format({status:'bad'+secret}),translateUi('en','Grok вернул непонятный результат.'));
 const [help,button,result]=ui.control('My Grok').children;assert.equal(button.textContent,'Check Grok access');assert.match(help.textContent,/No messages/);assert.equal(requests.length,0);
 const pending=button.onclick();await button.onclick();assert.equal(requests.length,1);assert.deepEqual(requests[0],{path:'grok-access',body:{confirm:true}});resolve({status:'forbidden',raw:secret});await pending;
 assert.match(result.textContent,/HTTP 403/);assert.ok(!result.textContent.includes(secret));
 lang='ru';assert.match(ui.format({status:'ok',keyBlocked:'yes'}),/Ключ заблокирован: Да/);
 const again=button.onclick();modal.open=false;resolve({status:'ok'});await again;assert.equal(result.textContent,'Проверяем доступ Grok…');
 assert.match(app,/provider==='grok'&&d.configured\)children.push\(grokAccessControl\(title\)\)/);
 assert.match(app,/\['retry','call-ack','call-usage','call-send','read','groups\/read','ai-dialogs\/read','grok-access'\]/);
});
