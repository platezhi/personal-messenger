// Local synthetic Worker fixtures for group UI browser smoke. All federation is in process.
import http from 'node:http';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync,readdirSync} from 'node:fs';
import worker from '../src/worker.js';
const root=new URL('../public/',import.meta.url), dir=new URL('../migrations/',import.meta.url);
const schema=readdirSync(dir).filter(f=>f.endsWith('.sql')).sort().map(f=>readFileSync(new URL(f,dir),'utf8')).join('\n');
const mime={html:'text/html',js:'text/javascript',css:'text/css',png:'image/png',json:'application/json',webmanifest:'application/manifest+json'};
const assets={async fetch(r){const p=new URL(r.url).pathname.replace(/^\//,'')||'index.html';if(!/^[a-zA-Z0-9._-]+$/.test(p))return new Response('Not found',{status:404});try{return new Response(readFileSync(new URL(p,root)),{headers:{'Content-Type':mime[p.split('.').at(-1)]||'application/octet-stream'}});}catch{return new Response('Not found',{status:404});}}};
const nodes=new Map();
for(const letter of ['a','b','c']){
 const local=new DatabaseSync(':memory:');local.exec('PRAGMA foreign_keys=ON');local.exec(schema);
 const DB={prepare(q){const stmt=local.prepare(q);return {bind(...args){args=args.map(x=>x instanceof ArrayBuffer?new Uint8Array(x):x);return {first:async()=>stmt.get(...args),all:async()=>({results:stmt.all(...args)}),run:async()=>stmt.run(...args),execute:()=>/^\s*SELECT\b/i.test(q)?{results:stmt.all(...args)}:stmt.run(...args)};}}},batch:async statements=>{local.exec('BEGIN IMMEDIATE');try{const results=statements.map(s=>s.execute());local.exec('COMMIT');return results;}catch(e){local.exec('ROLLBACK');throw e;}}};
 const origin='https://'+letter+'.group-test.workers.dev',key=letter.repeat(32);
 nodes.set(letter,{local,origin,key,env:{DB,ASSETS:assets,OWNER_KEY:key,...(letter==='c'?{}:{SVYAZ_GROUPS_MVP:'1'})}});
}
const origins=new Map([...nodes.values()].map(n=>[n.origin,n]));
globalThis.fetch=async(url,init)=>{const n=origins.get(new URL(url).origin);if(!n)throw Error('no external network allowed');return worker.fetch(new Request(url,init),n.env,{waitUntil(){}});};
const call=(n,path,body)=>worker.fetch(new Request(n.origin+path,{method:body===undefined?'GET':'POST',headers:{authorization:'Bearer '+n.key,'content-type':'application/json'},body:body===undefined?undefined:JSON.stringify(body)}),n.env,{waitUntil(){}});
const ok=async r=>{if(!r.ok)throw Error(r.status+' '+await r.text());return r.json();};
for(const [letter,n] of nodes)await ok(await call(n,'/api/profile',{name:letter.toUpperCase()}));
const a=nodes.get('a'),b=nodes.get('b');const invite=await ok(await call(a,'/api/invite',{}));await ok(await call(b,'/api/connect',{link:invite.link}));
const server=http.createServer(async(req,res)=>{try{
 const url=new URL(req.url,'http://127.0.0.1'),letter=url.pathname.split('/')[1],n=nodes.get(letter);if(!n){res.statusCode=404;return res.end();}
 const path=url.pathname.slice(2),chunks=[];for await(const c of req)chunks.push(c);const headers={};for(const k of ['authorization','content-type'])if(req.headers[k])headers[k]=req.headers[k];
 const request=new Request(n.origin+path+url.search,{method:req.method,headers,body:['GET','HEAD'].includes(req.method)?undefined:Buffer.concat(chunks)});
 const response=await worker.fetch(request,n.env,{waitUntil(){}});res.statusCode=response.status;for(const [k,v] of response.headers)res.setHeader(k,v);res.end(Buffer.from(await response.arrayBuffer()));
 }catch(e){res.statusCode=500;res.end(String(e.message));}});
await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));console.log('http://127.0.0.1:'+server.address().port);
process.on('SIGTERM',()=>server.close(()=>{for(const n of nodes.values())n.local.close();process.exit(0);}));
