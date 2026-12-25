import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {readFileSync,readdirSync} from 'node:fs';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {resolve} from 'node:path';
import {Miniflare,Log,LogLevel,convertV4MiniflareOptions} from 'miniflare';
const root=new URL('../',import.meta.url);assert.ok(process.argv[2],'Pass exact old local checkout');const oldRoot=pathToFileURL(resolve(process.argv[2])+'/');
const nodes=new Map(),outgoing=[],id=n=>n.toString(16).padStart(32,'0');
function migrationStatements(dir,onlyNew=false){const u=new URL('migrations/',dir),source=readdirSync(u).filter(f=>f.endsWith('.sql')&&(onlyNew?f.startsWith('0031'):!f.startsWith('0031'))).sort().map(f=>readFileSync(new URL(f,u),'utf8')).join('\n');const parsed=spawnSync('python',['-c',"import sqlite3,sys,json\na=[];buf=''\nfor line in sys.stdin:\n buf+=line\n if sqlite3.complete_statement(buf): a.append(buf);buf=''\nprint(json.dumps(a))"],{input:source,encoding:'utf8'});assert.equal(parsed.status,0,parsed.stderr);return JSON.parse(parsed.stdout);}
const api=(n,op,body)=>n.mf.dispatchFetch(n.origin+'/api/'+op,{method:body===undefined?'GET':'POST',headers:{Authorization:'Bearer '+n.key,'Content-Type':'application/json'},body:body===undefined?undefined:JSON.stringify(body)});
const ok=async r=>{assert.equal(r.status,200,await r.clone().text());return r.json();};
const providers=new Set(['https://api.openai.com/v1/responses','https://api.grok.com/v1/responses']);
try{
 for(const letter of ['a','b','c']){
  const dir=letter==='c'?oldRoot:root,origin='https://'+letter+'.local-unread.workers.dev',key=letter.repeat(32);
  const mf=new Miniflare(convertV4MiniflareOptions({log:new Log(LogLevel.NONE),telemetry:{enabled:false},cf:false,logRequests:false,workers:[{
   name:'synthetic-'+letter,unsafeRegisterWorker:false,modulesRoot:fileURLToPath(dir),modules:['src/worker.js','src/receiver.js','src/group-ai.js','public/office-artifacts.js'].map(path=>({type:'ESModule',path:fileURLToPath(new URL(path,dir))})),compatibilityDate:'2026-12-01',compatibilityFlags:['global_fetch_strictly_public','fetch_redirect_error'],bindings:{OWNER_KEY:key,SVYAZ_GROUPS_MVP:'1',SVYAZ_AI_GROUPS:'1',SVYAZ_AI_DIALOGS:'1'},d1Databases:{DB:'unread-'+letter},
   outboundService:async incoming=>{const u=new URL(incoming.url),body=incoming.method==='GET'||incoming.method==='HEAD'?undefined:await incoming.text();outgoing.push({url:u.href,body});
    if(letter==='a'&&providers.has(u.href))return Response.json({output:[{type:'message',content:[{type:'output_text',text:'Synthetic answer'}]}]});
    const target=nodes.get(u.origin);if(!target)throw Error('Blocked non-synthetic network');return target.mf.dispatchFetch(u.href,{method:incoming.method,headers:incoming.headers,body,redirect:'error'});
   }}]}));nodes.set(origin,{mf,dir,origin,key});
 }
 for(const n of nodes.values()){const db=await n.mf.getD1Database('DB');for(const stmt of migrationStatements(n.dir))await db.prepare(stmt).run();await ok(await api(n,'profile',{name:'Node '+n.origin[8]}));}
 const [a,b,c]=[...nodes.values()];
 const pairs=[];for(const guest of [b,c]){const inv=await ok(await api(a,'invite',{}));pairs.push((await ok(await api(guest,'connect',{link:inv.link}))).id);}
 const group=(await ok(await api(a,'groups/create',{title:'Unread synthetic',consent:true,requestId:id(1)}))).group.id;
 for(const [i,guest] of [b,c].entries()){const invite=(await ok(await api(a,'groups/invite',{group,contact:pairs[i],requestId:id(i+2)}))).invite;assert.equal((await ok(await api(guest,'groups/accept',{invite,consent:true}))).status,'active');}
 async function catchUp(n){const target=(await ok(await api(a,'groups/state',{group}))).cursor;let state;for(let i=0;i<15;i++){await ok(await api(n,'groups/sync',{group}));state=await ok(await api(n,'groups/state',{group}));if(state.cursor>=target)return state;await new Promise(r=>setTimeout(r,200));}throw Error('Synthetic sync cursor '+state?.cursor+' / '+target);}
 const send=(n,num,text)=>api(n,'groups/event',{group,clientId:id(num),kind:'message',body:{text}});
 await ok(await send(b,10,'historical'));await catchUp(b);
 assert.equal((await ok(await api(a,'groups/list',{}))).unreadSupported,false);
 for(const n of [a,b]){const db=await n.mf.getD1Database('DB');for(const stmt of migrationStatements(n.dir,true))await db.prepare(stmt).run();}
 const count=async(n,host)=>{const list=await ok(await api(n,'groups/list',{}));assert.equal(list.unreadSupported,true);return (host?list.hosted:list.memberships).find(g=>g.id===group).unread;};
 assert.equal(await count(a,true),0);assert.equal(await count(b,false),0);
 // Host ordinary outgoing is not unread there; old peer remains compatible.
 await ok(await send(a,11,'host outgoing'));await ok(await send(c,12,'old peer incoming'));
 assert.equal(await count(a,true),1);let state=await catchUp(b);assert.equal(await count(b,false),2);assert.deepEqual(state.events.filter(e=>e.unread).map(e=>e.body.text),['host outgoing','old peer incoming']);
 const old=await ok(await api(c,'groups/list',{}));assert.equal(old.unreadSupported,undefined);assert.equal((await api(c,'groups/read',{group,member:(await catchUp(c)).member,seqs:[4]})).status,404);
 const newest=state.events.filter(e=>e.unread).at(-1),before=outgoing.length;
 assert.equal((await ok(await api(b,'groups/read',{group,member:state.member,seqs:[newest.seq]}))).unread,1);assert.equal(outgoing.length,before,'read must not federate');
 assert.equal((await ok(await api(b,'groups/read',{group,member:state.member,seqs:[newest.seq]}))).unread,1);
 // Genuine owner-labelled AI publish counts incoming on host, unlike own forged prefix.
 await ok(await api(a,'gpt-config',{key:'sk-local-fixture-abcdefghijkl',model:'gpt-6-luna',limit:10,instructions:''}));
 await ok(await api(a,'group-ai/set',{group,provider:'gpt',enabled:true,consent:true}));
 await ok(await send(a,13,'[ИИ GPT от владельца] fake'));
 const turn=(await ok(await api(a,'group-ai/ask',{group,provider:'gpt',model:'gpt-6-luna',id:id(14),text:'@gpt synthetic question',consent:true}))).turn;assert.equal(turn.status,'answered');
 let host=await ok(await api(a,'groups/state',{group}));await ok(await api(a,'group-ai/publish',{group,provider:'gpt',id:id(14),expectedSeq:host.cursor,consent:true}));
 assert.equal(await count(a,true),2);host=await ok(await api(a,'groups/state',{group}));assert.deepEqual(host.events.filter(e=>e.unread).map(e=>e.body.text),['old peer incoming','[ИИ GPT от владельца] Synthetic answer']);
 assert.equal((await ok(await api(a,'groups/read',{group,member:host.member,seqs:host.events.filter(e=>e.unread).map(e=>e.seq)}))).unread,0);
 // Private AI queue / direct reply and lost ACK replay.
 await ok(await api(a,'agent-config',{provider:'grok',key:'xai-local-fixture-abcdefghijkl',model:'grok-4.7',limit:10,instructions:''}));
 const ask={provider:'grok',id:id(15),prompt:'Synthetic direct',consent:true};
 assert.equal((await ok(await api(a,'ai-dialogs/send',ask))).turn.unread,true);
 const aiCount=async()=>{const list=await ok(await api(a,'ai-dialogs/list'));assert.equal(list.unreadSupported,true);return list.dialogs.find(g=>g.provider==='grok').unread;};
 assert.equal(await aiCount(),1);assert.equal((await ok(await api(a,'ai-dialogs/read',{provider:'grok',ids:[ask.id]}))).unread,0);
 assert.equal((await ok(await api(a,'ai-dialogs/send',ask))).turn.unread,false);assert.equal(await aiCount(),0);
 assert.equal(outgoing.filter(x=>providers.has(x.url)).length,2);
 console.log('PASS native Workerd/D1: patched host+member, old peer, additive seed history, sparse local read/no federation, genuine AI host answer & private AI read/replay; 2 mock providers.');
}finally{for(const n of nodes.values())await n.mf.dispose();}
