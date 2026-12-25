import {test} from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync,readdirSync} from 'node:fs';
import worker from '../src/worker.js';
import {IMAGE_ENVELOPE_MAX,boundedImageStream} from '../src/image-generation.js';
import {readImageEnvelope,validateWebp,prepareImagePreview} from '../public/ai-image-output.js';
const migrationDir=new URL('../migrations/',import.meta.url),schema=readdirSync(migrationDir).filter(f=>f.endsWith('.sql')).sort().map(f=>readFileSync(new URL(f,migrationDir),'utf8')).join('\n');
const fixture=new Uint8Array(readFileSync(new URL('./fixtures/image-generation-816.webp',import.meta.url))),b64=Buffer.from(fixture).toString('base64');
const make=t=>{
 const local=new DatabaseSync(':memory:');local.exec('PRAGMA foreign_keys=ON;'+schema);t.after(()=>local.close());
 const db={prepare(q){let args=[];const stmt=local.prepare(q);const wrapped={bind(...a){args=a;return wrapped;},first:async()=>stmt.get(...args),all:async()=>({results:stmt.all(...args)}),run:async()=>stmt.run(...args)};return wrapped;}};
 const origin='https://a.ai-image.workers.dev',key='a'.repeat(32),env={DB:db,OWNER_KEY:key,SVYAZ_AI_DIALOGS:'1',SVYAZ_AI_IMAGE_GENERATION:'1'};
 return {local,env,call:(path,body,auth=key)=>worker.fetch(new Request(origin+path,{method:body===undefined?'GET':'POST',headers:{authorization:'Bearer '+auth,'content-type':'application/json'},body:body===undefined?undefined:JSON.stringify(body)}),env)};
};
const configure=n=>n.call('/api/gpt-config',{key:'sk-local-gpt-image-fixture-abcdefghijkl',model:'gpt-6-luna',instructions:'PRIVATE_INSTRUCTIONS',limit:1});
const quote=async(n,prompt='synthetic colored shapes')=>{const r=await n.call('/api/ai-image/quote',{prompt});assert.equal(r.status,200,await r.clone().text());return r.json();};
const generate=(n,q,prompt='synthetic colored shapes',extra={})=>n.call('/api/ai-image/generate',{id:q.id,expires:q.expires,signature:q.signature,prompt,consent:true,...extra});
const fake=(t,reply=()=>Response.json({created:1,data:[{b64_json:b64}]}))=>{const old=globalThis.fetch,requests=[];globalThis.fetch=async(url,init)=>{requests.push({url,init,body:JSON.parse(init.body)});return reply();};t.after(()=>{globalThis.fetch=old;});return requests;};
test('private image gate/owner/key and explicit signed quote; no provider call without confirmation',async t=>{
 const n=make(t),calls=fake(t);n.env.SVYAZ_AI_IMAGE_GENERATION='0';assert.equal((await n.call('/api/ai-image/quote',{prompt:'x'})).status,404);
 n.env.SVYAZ_AI_IMAGE_GENERATION='1';assert.equal((await n.call('/api/ai-image/quote',{prompt:'x'},'wrong')).status,401);
 assert.equal((await n.call('/api/ai-image/quote',{prompt:'x'})).status,409);
 assert.equal((await configure(n)).status,200);
 assert.equal((await n.call('/api/ai-dialogs/history?provider=gpt')).status,200);
 assert.equal((await (await n.call('/api/ai-dialogs/history?provider=gpt')).json()).imageGeneration,1);
 assert.equal((await (await n.call('/api/ai-dialogs/history?provider=grok')).json()).imageGeneration,undefined);
 const q=await quote(n);assert.equal(q.model,'gpt-image-2.6-flare');assert.equal(q.size,816);assert.equal(q.priceVariable,true);
 assert.equal((await generate(n,q,'different text')).status,409);
 assert.equal((await generate(n,q,undefined,{consent:false})).status,400);
 assert.equal((await generate(n,q,undefined,{context:['private']})).status,400);
 assert.equal((await generate(n,{...q,expires:0})).status,400);
 assert.equal(calls.length,0);assert.equal(n.local.prepare('SELECT count(*) n FROM ai_image_jobs').get().n,0);
});
test('actual Worker generation path: exact single official API request, prompt-only, one UTC job, separate text quota; never retries',async t=>{
 const n=make(t),calls=fake(t);assert.equal((await configure(n)).status,200);
 n.local.prepare('INSERT INTO gpt_requests(id,created) VALUES(?,?)').run('f'.repeat(32),Date.now());
 const q=await quote(n),r=await Promise.all([generate(n,q),generate(n,q)]);
 assert.deepEqual(r.map(x=>x.status).sort(),[200,429]);assert.equal(calls.length,1);
 const x=calls[0];assert.equal(x.url,'https://api.openai.com/v1/images/generations');assert.equal(x.init.redirect,'error');assert.equal(x.init.headers.Authorization,'Bearer sk-local-gpt-image-fixture-abcdefghijkl');
 assert.deepEqual({...x.body,safety_identifier:'HASH'},{model:'gpt-image-2.6-flare',prompt:'synthetic colored shapes',n:1,size:'816x816',quality:'low',complexity:'low',background:'opaque',output_format:'webp',output_compression:50,moderation:'auto',safety_identifier:'HASH'});
 assert.match(x.body.safety_identifier,/^[a-f0-9]{64}$/);assert.ok(!JSON.stringify(x.body).includes('PRIVATE_INSTRUCTIONS'));
 const success=r.find(x=>x.ok);assert.equal(success.headers.get('cache-control'),'no-store');assert.deepEqual(await readImageEnvelope(success),fixture);
 assert.equal((await generate(n,q)).status,429);assert.equal(calls.length,1);
 assert.equal(n.local.prepare('SELECT count(*) n FROM gpt_requests').get().n,1);
 assert.equal(n.local.prepare('SELECT count(*) n FROM ai_dialog_turns').get().n,0);
 const job=n.local.prepare('SELECT * FROM ai_image_jobs').get();assert.deepEqual(Object.keys(job),['id','day','created','state']);assert.equal(job.state,'response');
});
test('provider HTTP, malformed envelope, timeout or oversize remain non-retryable after reservation',async t=>{
 for(const mode of ['403','network','oversize','bad-mime']){
  const n=make(t);assert.equal((await configure(n)).status,200);const q=await quote(n);
  const old=globalThis.fetch;let calls=0;
  globalThis.fetch=async()=>{calls++;if(mode==='network')throw Error('private exception');if(mode==='403')return Response.json({error:'SECRET'}, {status:403});if(mode==='oversize')return new Response('{}',{headers:{'Content-Type':'application/json','Content-Length':String(IMAGE_ENVELOPE_MAX+1)}});return new Response('x');};
  try{const res=await generate(n,q);assert.equal(res.status,502);assert.ok(!(await res.text()).includes('SECRET'));assert.equal((await generate(n,q)).status,429);assert.equal(calls,1);assert.equal(n.local.prepare('SELECT state FROM ai_image_jobs').get().state,'error');}
  finally{globalThis.fetch=old;}
 }
});
test('strict bounded browser envelope and still WebP; no SVG, contacts, URLs, animations, malformed or duplicate images',async()=>{
 const env=d=>new Response(JSON.stringify(d),{headers:{'Content-Type':'application/octet-stream'}});
 assert.equal(validateWebp(fixture),true);
 assert.deepEqual(await readImageEnvelope(env({data:[{b64_json:b64}]})),fixture);
 for(const d of [{data:[{b64_json:b64,url:'https://x'}]},{data:[{b64_json:b64},{b64_json:b64}]},{data:[{b64_json:Buffer.from('<svg/>').toString('base64')}]},{data:[{b64_json:'x==='}]},{data:[{b64_json:'A'.repeat(IMAGE_ENVELOPE_MAX+4)}]}])await assert.rejects(readImageEnvelope(env(d)));
 for(const pos of [0,4,12,23]){const b=fixture.slice();b[pos]^=0xff;assert.throws(()=>validateWebp(b));}
 const stream=new ReadableStream({start(c){c.enqueue(new Uint8Array(11));c.close();}});await assert.rejects(new Response(boundedImageStream(stream,10)).arrayBuffer());
});
test('detached native-decoder seam: output only after decode and canvas read; URL revoked, failure never visible',async t=>{
 const old={Image:globalThis.Image,document:globalThis.document,create:URL.createObjectURL,revoke:URL.revokeObjectURL},calls=[];
 t.after(()=>{globalThis.Image=old.Image;globalThis.document=old.document;URL.createObjectURL=old.create;URL.revokeObjectURL=old.revoke;});
 let mode='ok';globalThis.Image=class{constructor(){this.naturalWidth=mode==='wrong'?1:816;this.naturalHeight=816;}async decode(){calls.push('decode');if(mode==='fail')throw Error('decode');}};
 globalThis.document={createElement:()=>({getContext:()=>({drawImage(){calls.push('draw');},getImageData(){calls.push('pixels');}})})};URL.createObjectURL=()=> 'blob:fixture';URL.revokeObjectURL=()=>calls.push('revoke');
 const preview=await prepareImagePreview(fixture);assert.equal(preview.blob.type,'image/webp');assert.deepEqual(calls,['decode','draw','pixels','revoke']);
 for(mode of ['fail','wrong']){calls.length=0;await assert.rejects(prepareImagePreview(fixture));assert.deepEqual(calls,['decode','revoke']);}
});

test('migration absent fails closed, capability hidden, no provider or charge',async t=>{
 const n=make(t),calls=fake(t);assert.equal((await configure(n)).status,200);n.local.exec('DROP TABLE ai_image_jobs');
 const cap=await (await n.call('/api/ai-dialogs/history?provider=gpt')).json();assert.equal(cap.imageGeneration,undefined);
 assert.equal((await n.call('/api/ai-image/quote',{prompt:'test'})).status,503);assert.equal(calls.length,0);
});
