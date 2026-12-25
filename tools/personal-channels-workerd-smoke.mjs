import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {readFileSync,readdirSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {Miniflare,Log,LogLevel,convertV4MiniflareOptions} from 'miniflare';
const root=new URL('../',import.meta.url),origin='https://channels.synthetic.workers.dev',key='a'.repeat(32),id=n=>n.toString(16).padStart(32,'0'),outgoing=[];
function statements(onlyNew){const u=new URL('migrations/',root),source=readdirSync(u).filter(f=>f.endsWith('.sql')&&(f.startsWith('0032')===onlyNew)).sort().map(f=>readFileSync(new URL(f,u),'utf8')).join('\n');const parsed=spawnSync('python',['-c',"import sqlite3,sys,json\na=[];buf=''\nfor line in sys.stdin:\n buf+=line\n if sqlite3.complete_statement(buf): a.append(buf);buf=''\nassert not buf.strip();print(json.dumps(a))"],{input:source,encoding:'utf8'});assert.equal(parsed.status,0,parsed.stderr);return JSON.parse(parsed.stdout);}
const mf=new Miniflare(convertV4MiniflareOptions({log:new Log(LogLevel.NONE),telemetry:{enabled:false},cf:false,logRequests:false,workers:[{name:'synthetic-channels',unsafeRegisterWorker:false,modulesRoot:fileURLToPath(root),modules:['src/worker.js','src/receiver.js','src/group-ai.js','public/office-artifacts.js'].map(path=>({type:'ESModule',path:fileURLToPath(new URL(path,root))})),compatibilityDate:'2026-12-01',compatibilityFlags:['global_fetch_strictly_public','fetch_redirect_error'],bindings:{OWNER_KEY:key,SVYAZ_AI_CHANNELS:'1'},d1Databases:{DB:'channels-db'},outboundService:async request=>{outgoing.push(request.url);throw Error('Blocked outbound request');}}]}));
const call=(path,body,auth=key)=>mf.dispatchFetch(origin+'/api/channels/'+path,{method:body===undefined?'GET':'POST',headers:{Authorization:'Bearer '+auth,'Content-Type':'application/json'},body:body===undefined?undefined:JSON.stringify(body)});
const ok=async r=>{assert.equal(r.status,200,await r.clone().text());return r.json();};
const create=(n,extra={})=>call('create',{action:'create-channel',consent:true,id:id(n),title:'Fixture '+n,topic:'Explicit notes',provider:'gpt',...extra});
try{
 const db=await mf.getD1Database('DB');for(const sql of statements(false))await db.prepare(sql).run();
 await db.prepare('INSERT INTO settings(id,name,origin) VALUES(1,?,?)').bind('Existing owner',origin).run();
 await db.prepare('INSERT INTO contacts(id,secret,name,created) VALUES(?,?,?,?)').bind(id(90),'b'.repeat(64),'Existing contact',1).run();
 await db.prepare('INSERT INTO messages(contact,id,direction,body,created) VALUES(?,?,?,?,?)').bind(id(90),id(91),'in','Existing historical note',1).run();
 const snapshot=async()=>Promise.all(['settings','contacts','messages','ai_dialog_turns'].map(async table=>(await db.prepare('SELECT * FROM '+table).all()).results));
 const before=await snapshot();assert.deepEqual(await ok(await call('list')),{version:1,channels:[],manualOnly:true,setupRequired:true});
 assert.equal((await call('list',undefined,'wrong')).status,401);assert.equal((await create(1,{consent:false})).status,400);
 assert.equal((await db.prepare("SELECT count(*) n FROM sqlite_master WHERE name IN ('personal_channels','personal_channel_posts')").first()).n,0);
 const pair=await Promise.all([create(1),create(1),create(2)]);const saved=await Promise.all(pair.map(ok));assert.deepEqual(saved[0],saved[1]);
 const list=await ok(await call('list'));assert.equal(list.channels.length,2);assert.equal(Object.hasOwn(list,'setupRequired'),false);
 const body={channel:id(1),id:id(10),text:'Owner note only',consent:true};assert.deepEqual(await ok(await call('post',body)),await ok(await call('post',body)));
 assert.equal((await call('post',{...body,channel:id(2)})).status,409);
 assert.equal((await ok(await call('posts?channel='+id(1)))).posts[0].source,'owner');
 assert.equal((await ok(await call('posts?channel='+id(2)))).posts.length,0);
 for(const sql of statements(true))await db.prepare(sql).run();
 assert.equal((await ok(await call('list'))).channels.length,2);assert.deepEqual(await snapshot(),before);assert.deepEqual(outgoing,[]);
 console.log('PASS native Workerd/D1: exact absent 0032 schema, read/invalid/auth no writes, concurrent explicit bootstrap via D1.batch, duplicate create/post, isolation, later idempotent migration, unchanged seeded existing data, zero outbound.');
}finally{await mf.dispose();}
