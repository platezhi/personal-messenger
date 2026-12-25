// Local Workerd/D1, all outbound requests intercepted; no live provider calls.
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {readFileSync,readdirSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {Miniflare,Log,LogLevel,convertV4MiniflareOptions} from 'miniflare';
import {readImageEnvelope} from '../public/ai-image-output.js';
const root=new URL('../',import.meta.url),dir=new URL('migrations/',root);
const sql=readdirSync(dir).filter(x=>x.endsWith('.sql')).sort().map(f=>readFileSync(new URL(f,dir),'utf8')).join('\n');
const parsed=spawnSync('python',['-c',"import sqlite3,sys,json\na=[];buf=''\nfor line in sys.stdin:\n buf+=line\n if sqlite3.complete_statement(buf): a.append(buf);buf=''\nif buf.strip() and not all(x.strip().startswith('--') for x in buf.splitlines() if x.strip()): raise ValueError('incomplete')\nprint(json.dumps(a))"],{input:sql,encoding:'utf8'});assert.equal(parsed.status,0,parsed.stderr);
const schema=JSON.parse(parsed.stdout),owner='a'.repeat(32),key='sk-local-gpt-image-fixture-abcdefghijkl',origin='https://synthetic-image.workers.dev',calls=[];
const image=spawnSync('python',['-c',"from PIL import Image\nimport random,sys,io\nr=random.Random(12); im=Image.frombytes('RGB',(816,816),r.randbytes(816*816*3));im.save(sys.stdout.buffer,'WEBP',quality=50,method=6)"],{maxBuffer:2*1024*1024});assert.equal(image.status,0,image.stderr?.toString());const raster=image.stdout;assert.ok(raster.length>200000&&raster.length<768*1024);
const make=enabled=>new Miniflare(convertV4MiniflareOptions({log:new Log(LogLevel.NONE),telemetry:{enabled:false},cf:false,logRequests:false,workers:[{name:'synthetic-image-'+enabled,unsafeRegisterWorker:false,modulesRoot:fileURLToPath(root),modules:['src/worker.js','src/receiver.js','src/group-ai.js','src/image-generation.js','public/office-artifacts.js'].map(path=>({type:'ESModule',path:fileURLToPath(new URL(path,root))})),compatibilityDate:'2026-12-01',compatibilityFlags:['global_fetch_strictly_public','fetch_redirect_error'],bindings:{OWNER_KEY:owner,SVYAZ_AI_DIALOGS:'1',...(enabled?{SVYAZ_AI_IMAGE_GENERATION:'1'}:{})},d1Databases:{DB:'image-'+enabled},outboundService:async req=>{
  if(!enabled||req.url!=='https://api.openai.com/v1/images/generations'||req.method!=='POST')throw Error('blocked outbound request');
  const body=await req.json();calls.push({body,auth:req.headers.get('authorization')});return Response.json({data:[{b64_json:raster.toString('base64')}]});
}}]}));
const api=(mf,path,body,auth=owner)=>mf.dispatchFetch(origin+'/api/'+path,{method:body===undefined?'GET':'POST',headers:{Authorization:'Bearer '+auth,'Content-Type':'application/json'},body:body===undefined?undefined:JSON.stringify(body)});
const ok=async r=>{assert.equal(r.status,200,await r.clone().text());return r.json();};
let mf,off;
try{
 off=make(false);assert.equal((await api(off,'ai-image/quote',{prompt:'x'})).status,404);
 mf=make(true);const db=await mf.getD1Database('DB');for(const statement of schema)await db.prepare(statement).run();
 await ok(await api(mf,'gpt-config',{key,model:'gpt-6-luna',instructions:'private instructions',limit:1}));
 assert.equal((await api(mf,'ai-image/quote',{prompt:'x'},'wrong')).status,401);
 const prompt='synthetic noise',q=await ok(await api(mf,'ai-image/quote',{prompt})),body={prompt,consent:true,id:q.id,expires:q.expires,signature:q.signature};
 assert.equal((await api(mf,'ai-image/generate',{...body,consent:false})).status,400);assert.equal(calls.length,0);
 const start=performance.now(),results=await Promise.all([api(mf,'ai-image/generate',body),api(mf,'ai-image/generate',body)]);
 assert.deepEqual(results.map(r=>r.status).sort(),[200,429]);assert.equal(calls.length,1);assert.equal(calls[0].auth,'Bearer '+key);assert.equal(calls[0].body.prompt,prompt);assert.ok(!JSON.stringify(calls[0].body).includes('private instructions'));
 const success=results.find(r=>r.ok);assert.deepEqual(Buffer.from(await readImageEnvelope(success)),raster);
 assert.equal((await api(mf,'ai-image/generate',body)).status,429);assert.equal(calls.length,1);
 assert.equal((await db.prepare('SELECT count(*) n FROM ai_dialog_turns').first()).n,0);assert.equal((await db.prepare('SELECT count(*) n FROM gpt_requests').first()).n,0);
 assert.equal((await db.prepare('SELECT state FROM ai_image_jobs').first()).state,'response');
 console.log('PASS actual Workerd/D1: one intercepted Images API request, separate quota receipt, bounded streaming, exact '+raster.length+' byte WebP, concurrent duplicate blocked, wall '+Math.round(performance.now()-start)+'ms (not isolate CPU). Native browser decode not verified here.');
}finally{if(mf)await mf.dispose();if(off)await off.dispose();}
