import http from 'node:http';
import {readFile,realpath,lstat} from 'node:fs/promises';
import {join,sep} from 'node:path';
import {canonicalPeer} from './peer-policy.mjs';
const MIME={html:'text/html; charset=utf-8',js:'application/javascript; charset=utf-8',css:'text/css; charset=utf-8',json:'application/json',webmanifest:'application/manifest+json',png:'image/png',jpeg:'image/jpeg',jpg:'image/jpeg',svg:'image/svg+xml'};
export async function staticAssets(directory){
 const root=await realpath(directory);
 return {async fetch(r){
  const path=new URL(r.url).pathname,name=path==='/'?'index.html':path.slice(1);
  if(!['GET','HEAD'].includes(r.method)||!/^[a-zA-Z0-9._-]+$/.test(name)||name==='.'||name==='..')return new Response(null,{status:404});
  const file=join(root,name);try{const st=await lstat(file);if(!st.isFile()||st.isSymbolicLink()||!((await realpath(file)).startsWith(root+sep)))return new Response(null,{status:404});const body=r.method==='HEAD'?null:await readFile(file);return new Response(body,{headers:{'Content-Type':MIME[name.split('.').at(-1)]||'application/octet-stream','Cache-Control':'no-store'}});}catch{return new Response(null,{status:404});}
 }};
}
export function createRuntime(worker,{origin,env,bodyLimit=8*1024*1024,maxConcurrent=24}){
 if(canonicalPeer(origin)!==origin||!env?.DB||typeof env.OWNER_KEY!=='string'||env.OWNER_KEY.length<24)throw Error('Invalid runtime configuration');
 const tasks=new Set();let scheduled=false,inflight=0;
 const ctx={waitUntil(p){const task=Promise.resolve(p).catch(()=>{});tasks.add(task);task.finally(()=>tasks.delete(task));}};
 async function drain(){while(tasks.size)await Promise.all([...tasks]);}
 async function tick(now=Date.now()){if(scheduled)return false;scheduled=true;try{await worker.scheduled({scheduledTime:now},env,ctx);await drain();return true;}finally{scheduled=false;}}
 async function dispatch(r){if(new URL(r.url).origin!==origin)return new Response(null,{status:400});return worker.fetch(r,env,ctx);}
 async function handle(req,res){
  if(inflight>=maxConcurrent){res.writeHead(503,{'Connection':'close'});res.end();return;}inflight++;
  try{
   // The trusted TLS proxy must preserve Host. Never derive the public origin
   // from Host, X-Forwarded-Host, CF headers or arbitrary absolute request targets.
   const incoming=req.url||'';
   if(req.headers.host!==new URL(origin).host||!incoming.startsWith('/')||incoming.startsWith('//')||incoming.includes('\\')||incoming.includes('#')||new URL(incoming,origin).origin!==origin||!['GET','POST','HEAD'].includes(req.method)){res.writeHead(400,{'Connection':'close'});res.end();return;}
   const headers={};for(const k of ['authorization','content-type','content-length','range','if-none-match','x-svyaz-group','x-svyaz-member','x-svyaz-origin','x-telegram-bot-api-secret-token','x-svyaz-source','x-svyaz-time','x-svyaz-signature','x-svyaz-event','content-encoding'])if(typeof req.headers[k]==='string')headers[k]=req.headers[k];
   let n=0;const chunks=[],declared=req.headers['content-length'];if(declared!==undefined&&(!/^\d{1,12}$/.test(declared)||Number(declared)>bodyLimit)){res.writeHead(413,{'Connection':'close'});res.end();return;}
   for await(const chunk of req){n+=chunk.length;if(n>bodyLimit){res.writeHead(413,{'Connection':'close'});res.end();return;}chunks.push(chunk);}
   const controller=new AbortController();res.once('close',()=>{if(!res.writableEnded)controller.abort();});
   const r=new Request(origin+incoming,{method:req.method,headers,body:['GET','HEAD'].includes(req.method)?undefined:Buffer.concat(chunks),signal:controller.signal});
   const answer=await dispatch(r);res.statusCode=answer.status;for(const [k,v] of answer.headers)if(!['connection','transfer-encoding'].includes(k))res.setHeader(k,v);
   if(req.method==='HEAD'){res.end();return;}if(!answer.body){res.end();return;}
   const reader=answer.body.getReader();try{while(true){const {done,value}=await reader.read();if(done)break;if(!res.write(value))await new Promise((r,reject)=>{const clear=()=>{res.removeListener('drain',ready);res.removeListener('close',closed);};const ready=()=>{clear();r();},closed=()=>{clear();reject(Error('Client closed'));};res.once('drain',ready);res.once('close',closed);});}res.end();}finally{reader.releaseLock();}
  }catch{if(!res.headersSent)res.writeHead(500,{'Cache-Control':'no-store'});if(!res.destroyed)res.end();}finally{inflight--;}
 }
 // Loopback only. Production reverse proxy, TLS certificates, firewall and
 // trusted rate limiting must be independently provisioned/reviewed.
 const server=http.createServer({requestTimeout:15000,headersTimeout:5000,maxHeaderSize:16384},handle);
 return {dispatch,drain,tick,server,listen:()=>new Promise(resolve=>server.listen(0,'127.0.0.1',()=>resolve(server.address()))),close:async()=>{if(server.listening)await new Promise((resolve,reject)=>server.close(e=>e?reject(e):resolve()));await drain();}};
}
