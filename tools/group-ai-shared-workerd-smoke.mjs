import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {readFileSync,readdirSync} from 'node:fs';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {resolve} from 'node:path';
import {Miniflare,Log,LogLevel,convertV4MiniflareOptions} from 'miniflare';
// Explicit synthetic old checkout argument; no remote network except intercepted mocks.
const root=new URL('../',import.meta.url);
assert.ok(process.argv[2],'Pass local old compatible checkout directory (e.g. .54)');
const oldRoot=pathToFileURL(resolve(process.argv[2])+'/');
const nodes=new Map(),outgoing=[],id=n=>n.toString(16).padStart(32,'0');let onProvider=null;
function migrations(dir){const u=new URL('migrations/',dir),source=readdirSync(u).filter(f=>f.endsWith('.sql')).sort().map(f=>readFileSync(new URL(f,u),'utf8')).join('\n');const parsed=spawnSync('python',['-c',"import sqlite3,sys,json\na=[];buf=''\nfor line in sys.stdin:\n buf+=line\n if sqlite3.complete_statement(buf): a.append(buf);buf=''\nprint(json.dumps(a))"],{input:source,encoding:'utf8'});assert.equal(parsed.status,0,parsed.stderr);return JSON.parse(parsed.stdout);}
const api=(n,op,body)=>n.mf.dispatchFetch(n.origin+'/api/'+op,{method:'POST',headers:{Authorization:'Bearer '+n.key,'Content-Type':'application/json'},body:JSON.stringify(body)});
const ok=async r=>{assert.equal(r.status,200,await r.clone().text());return r.json();};
const providerUrls=new Set(['https://api.openai.com/v1/responses','https://api.grok.com/v1/responses']);
try{
 for(const letter of ['a','b','c']){
  const dir=letter==='a'?root:oldRoot,origin='https://'+letter+'.shared-group-ai.workers.dev',key=letter.repeat(32);
  const mf=new Miniflare(convertV4MiniflareOptions({log:new Log(LogLevel.NONE),telemetry:{enabled:false},cf:false,logRequests:false,workers:[{
   name:'synthetic-'+letter,unsafeRegisterWorker:false,modulesRoot:fileURLToPath(dir),modules:['src/worker.js','src/receiver.js','public/office-artifacts.js',...(letter==='a'?['src/group-ai.js']:[])].map(path=>({type:'ESModule',path:fileURLToPath(new URL(path,dir))})),compatibilityDate:'2026-12-01',compatibilityFlags:['global_fetch_strictly_public','fetch_redirect_error'],bindings:{OWNER_KEY:key,SVYAZ_GROUPS_MVP:'1',...(letter==='a'?{SVYAZ_AI_GROUPS:'1',SVYAZ_AI_SHARED_DIRECT:'1'}:{})},d1Databases:{DB:'shared-'+letter},
   outboundService:async incoming=>{const u=new URL(incoming.url),body=incoming.method==='GET'||incoming.method==='HEAD'?undefined:await incoming.text();outgoing.push({url:u.href,body});
    if(letter==='a'&&providerUrls.has(u.href)){if(onProvider){const run=onProvider;onProvider=null;await run();}return Response.json({output:[{type:'message',content:[{type:'output_text',text:'Synthetic answer'}]}]});}
    const target=nodes.get(u.origin);if(!target)throw Error('Blocked non-synthetic network');return target.mf.dispatchFetch(u.href,{method:incoming.method,headers:incoming.headers,body,redirect:'error'});
   }}]}));nodes.set(origin,{mf,dir,origin,key});
 }
 for(const n of nodes.values()){const db=await n.mf.getD1Database('DB');for(const stmt of migrations(n.dir))await db.prepare(stmt).run();await ok(await api(n,'profile',{name:'Node '+n.origin[8]}));}
 const [a,b,c]=[...nodes.values()];
 async function catchUp(n,group){const target=(await ok(await api(a,'groups/state',{group}))).cursor;let state;for(let i=0;i<12;i++){await ok(await api(n,'groups/sync',{group}));state=await ok(await api(n,'groups/state',{group}));if(state.cursor>=target)return state;await new Promise(r=>setTimeout(r,200));}throw Error('Synthetic sync cursor '+state?.cursor+' / '+target);}
 const pairs=[];for(const guest of [b,c]){const inv=await ok(await api(a,'invite',{}));pairs.push((await ok(await api(guest,'connect',{link:inv.link}))).id);}
 const group=(await ok(await api(a,'groups/create',{title:'Synthetic group',consent:true,requestId:id(1)}))).group.id;
 const invitations=[];for(const [i,pair] of pairs.entries())invitations.push((await ok(await api(a,'groups/invite',{group,contact:pair,requestId:id(2+i)}))).invite);
 assert.equal((await ok(await api(b,'groups/accept',{invite:invitations[0],consent:true}))).status,'active');
 await ok(await api(a,'gpt-config',{key:'sk-local-gpt-fixture-abcdefghijkl',model:'gpt-6-luna',instructions:'PRIVATE_PROFILE',limit:5}));
 await ok(await api(a,'agent-config',{provider:'grok',key:'xai-local-fixture-abcdefghijkl',model:'grok-4.7',instructions:'PRIVATE_GROK_PROFILE',limit:5}));
 for(const provider of ['gpt','grok'])await ok(await api(a,'group-ai/set',{group,provider,enabled:true,consent:true}));
 const before=await ok(await api(a,'group-ai/shared-policy',{group}));assert.equal(before.ready,false);
 assert.equal((await api(b,'group-ai/shared-policy',{group})).status,404);
 let state=await ok(await api(a,'group-ai/shared-set',{group,enabled:true,defaultProvider:'gpt',expectedRevision:before.revision,audienceDigest:before.currentAudienceDigest,consent:true}));assert.equal(state.ready,true);
 const ask=(n,provider,model,text,route)=>({group,provider,model,id:id(n),text,route,policyRevision:state.revision,audienceDigest:state.currentAudienceDigest,rosterDigest:state.rosterDigest,consent:true});
 const one=ask(10,'gpt','gpt-6-luna','FIRST_SHARED_QUESTION?','default');
 const dup=await Promise.all([api(a,'group-ai/shared-ask',one),api(a,'group-ai/shared-ask',one)]);for(const r of dup)await ok(r);
 assert.equal((await ok(await api(a,'group-ai/shared-ask',one))).published,true);
 let peer=await catchUp(b,group);assert.ok(peer.events.some(e=>e.body.text==='FIRST_SHARED_QUESTION?'));assert.ok(peer.events.some(e=>e.body.text==='[ИИ GPT от владельца] Synthetic answer'));
 onProvider=async()=>{assert.equal((await ok(await api(c,'groups/accept',{invite:invitations[1],consent:true}))).status,'active');};
 const second=ask(11,'grok','grok-4.7','Грок, SECOND_SHARED_QUESTION','named');
 const blocked=await ok(await api(a,'group-ai/shared-ask',second));assert.equal(blocked.published,false);assert.equal(blocked.turn.status,'answered');assert.equal(blocked.turn.shared,true);
 assert.equal((await ok(await api(a,'group-ai/shared-policy',{group}))).needsConsent,true);
 const host=await ok(await api(a,'groups/state',{group}));assert.equal(host.members.length,3);assert.ok(host.events.some(e=>e.body.text==='Грок, SECOND_SHARED_QUESTION'));assert.ok(!host.events.some(e=>e.body.text==='[ИИ Grok от владельца] Synthetic answer'));
 const late=await catchUp(c,group);assert.ok(!JSON.stringify(late).includes('FIRST_SHARED_QUESTION'));assert.ok(!JSON.stringify(late).includes('SECOND_SHARED_QUESTION'));assert.ok(!JSON.stringify(late).includes('Synthetic answer'));
 peer=await catchUp(b,group);assert.ok(peer.events.some(e=>e.body.text==='Грок, SECOND_SHARED_QUESTION'));assert.ok(!peer.events.some(e=>e.body.text==='[ИИ Grok от владельца] Synthetic answer'));
 const providerCalls=outgoing.filter(x=>providerUrls.has(x.url));assert.equal(providerCalls.length,2);
 assert.ok(!JSON.stringify(providerCalls).includes('PRIVATE_PROFILE'));assert.ok(!JSON.stringify(providerCalls).includes('PRIVATE_GROK_PROFILE'));
 assert.equal((await ok(await api(a,'group-ai/latest',{group}))).turn.id,second.id);
 console.log('PASS native Workerd/D1 shared group with two old clients: duplicate first ask once, ordinary question+answer to present guest, late join during second call sees no old question or answer, owner-only recoverable answer, two mocked providers.');
}finally{for(const n of nodes.values())await n.mf.dispose();}
