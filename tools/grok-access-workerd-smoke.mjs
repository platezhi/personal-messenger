// Synthetic Grok metadata response only. No inference, external network or actual key.
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {readFileSync,readdirSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {Miniflare,Log,LogLevel,convertV4MiniflareOptions} from 'miniflare';
const dir=new URL('../migrations/',import.meta.url);
const source=readdirSync(dir).filter(f=>f.endsWith('.sql')).sort().map(f=>readFileSync(new URL(f,dir),'utf8')).join('\n');
const parsed=spawnSync('python',['-c',"import sqlite3,sys,json\na=[];buf=''\nfor line in sys.stdin:\n buf+=line\n if sqlite3.complete_statement(buf): a.append(buf);buf=''\nif buf.strip() and not all(x.strip().startswith('--') for x in buf.splitlines() if x.strip()): raise Exception('incomplete migration')\nprint(json.dumps(a))"],{input:source,encoding:'utf8'});
assert.equal(parsed.status,0,parsed.stderr);
const owner='owner-synthetic-grok-'+ 'a'.repeat(32),key='xai-synthetic-grok-'+ 'b'.repeat(24),origin='https://acl.synthetic.workers.dev',calls=[],logs=[];let status=200;
const mf=new Miniflare(convertV4MiniflareOptions({log:new Log(LogLevel.NONE),handleStructuredLogs:x=>logs.push(x),telemetry:{enabled:false},cf:false,logRequests:false,workers:[{
 name:'grok-access-local',unsafeRegisterWorker:false,modulesRoot:fileURLToPath(new URL('../',import.meta.url)),modules:[{type:'ESModule',path:'src/worker.js'},{type:'ESModule',path:'src/receiver.js'},{type:'ESModule',path:'public/office-artifacts.js'}],compatibilityDate:'2026-12-01',compatibilityFlags:['global_fetch_strictly_public','fetch_redirect_error'],bindings:{OWNER_KEY:owner},d1Databases:{DB:'grok-access-local'},
 outboundService:async incoming=>{
  assert.equal(incoming.url,'https://api.grok.com/v1/api-key');assert.equal(incoming.method,'GET');assert.equal(incoming.headers.get('authorization'),'Bearer '+key);assert.equal(await incoming.text(),'');
  calls.push(incoming.url);return Response.json({api_key_blocked:false,api_key_disabled:false,team_blocked:false,acls:['api-key:endpoint:*','api-key:model:grok-4.7'],name:owner,api_key_id:key},{status});
 }
}]}));
try{
 const db=await mf.getD1Database('DB');for(const q of JSON.parse(parsed.stdout))await db.prepare(q).run();
 const api=(path,body,auth=owner)=>mf.dispatchFetch(origin+'/api/'+path,{method:body===undefined?'GET':'POST',headers:{Authorization:'Bearer '+auth,'Content-Type':'application/json'},body:body===undefined?undefined:JSON.stringify(body)});
 const ok=async r=>{assert.equal(r.status,200,await r.clone().text());return r.json();};
 assert.equal((await api('grok-access',{confirm:true},'wrong')).status,401);assert.equal((await api('grok-access',{confirm:true,url:'https://invalid.example'})).status,400);
 assert.equal((await ok(await api('grok-access',{confirm:true}))).status,'unconfigured');assert.equal(calls.length,0);
 await ok(await api('agent-config',{provider:'grok',key,model:'grok-4.7',instructions:'synthetic private',limit:1}));
 const before=(await ok(await api('sync'))).token,config=await db.prepare("SELECT * FROM agent_configs WHERE provider='grok'").first();
 const d=await ok(await api('grok-access',{confirm:true}));assert.deepEqual(d,{status:'ok',keyBlocked:'no',keyDisabled:'no',teamBlocked:'no',endpoint:'allowed',model:'allowed'});assert.equal(calls.length,1);
 status=403;const blocked=await ok(await api('grok-access',{confirm:true}));assert.equal(blocked.status,'forbidden');assert.equal(blocked.keyBlocked,'unknown');assert.equal(calls.length,2);
 assert.deepEqual(await db.prepare("SELECT * FROM agent_configs WHERE provider='grok'").first(),config);
 assert.equal((await db.prepare('SELECT count(*) n FROM agent_requests').first()).n,0);assert.equal((await ok(await api('sync?since='+before))).unchanged,true);
 assert.ok(!JSON.stringify(logs).includes(key)&&!JSON.stringify(logs).includes(owner));
 console.log('PASS real local Workerd+D1: owner-only, one fixed GET per consent, safe projection, denied check, unchanged vault and personal revision, no AI quota; only 2 intercepted synthetic requests, zero external network.');
}finally{await mf.dispose();}
