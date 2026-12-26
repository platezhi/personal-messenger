import https from 'node:https';
import {lookup} from 'node:dns/promises';
import {isIP} from 'node:net';
import {canonicalPeer,isGlobalAddress,sameAddress} from './peer-policy.mjs';
const ROUTES=new Set(['/federation/message','/federation/read','/federation/profile','/federation/e2ee-key','/federation/e2ee-ready','/federation/accept','/federation/pair-check','/federation/reconnect','/federation/reconnect-verify','/federation/call','/federation/media-capabilities','/federation/media-start','/federation/media-part','/federation/media-finish','/federation/groups/join','/federation/groups/event','/federation/groups/sync','/federation/groups/refuse','/federation/group-media/capability','/federation/group-media/send','/federation/group-media/get']);
const MAX=8*1024*1024;
export async function resolvePinned(host,resolve=lookup){
 // FQDN dot avoids resolver search suffix. Reject mixed answers, including
 // mapped IPv6, loopback, link-local, cloud metadata and CGNAT addresses.
 const answers=await resolve(host+'.',{all:true,verbatim:true});
 if(!Array.isArray(answers)||!answers.length||answers.length>32||answers.some(x=>x.family!==isIP(x.address)||!isGlobalAddress(x.address)))throw Error('Peer address is not globally routable');
 return Object.freeze({address:answers[0].address,family:answers[0].family});
}
export function pinnedLookup(host,pin){
 return (name,options,callback)=>{
  if(name!==host)return callback(Error('Unexpected lookup hostname'));
  if(options?.all)return callback(null,[{address:pin.address,family:pin.family}]);
  callback(null,pin.address,pin.family);
 };
}
export function createPinnedFetch(policy,{resolve=lookup,request=https.request}={}){
 return async (input,init={})=>{
  const u=new URL(input);
  if(typeof input!=='string'||input!==u.href||!canonicalPeer(u.origin)||!policy.has(u.origin)||u.protocol!=='https:'||u.username||u.password||u.port||u.hash||!ROUTES.has(u.pathname)||init.method!=='POST'||u.pathname!=='/federation/media-part'&&u.search)throw Error('Outbound destination denied');
  const headers=new Headers(init.headers);if(!/^Bearer [a-f0-9]{64}$/.test(headers.get('authorization')||''))throw Error('Missing pair/member credential');
  const signal=init.signal?AbortSignal.any([init.signal,AbortSignal.timeout(35000)]):AbortSignal.timeout(35000);
  if(signal.aborted)throw Error('Request cancelled');
  const body=typeof init.body==='string'?Buffer.from(init.body):init.body instanceof ArrayBuffer?Buffer.from(init.body):ArrayBuffer.isView(init.body)?Buffer.from(init.body.buffer,init.body.byteOffset,init.body.byteLength):null;
  if(!body||body.length>MAX)throw Error('Outbound body too large');
  // Do not continue if DNS lookup stalls past the overall deadline.
  const pin=await new Promise((resolvePromise,reject)=>{const abort=()=>reject(Error('Resolution timeout'));signal.addEventListener('abort',abort,{once:true});resolvePinned(u.hostname,resolve).then(v=>{signal.removeEventListener('abort',abort);resolvePromise(v);},e=>{signal.removeEventListener('abort',abort);reject(e);});});
  if(signal.aborted)throw Error('Request cancelled');
  const clean={};for(const [k,v] of headers)if(['authorization','content-type','x-svyaz-group','x-svyaz-member','x-svyaz-origin'].includes(k))clean[k]=v;
  clean.host=u.hostname;clean['content-length']=String(body.length);
  return new Promise((resolvePromise,reject)=>{
   let responseBytes=0;const chunks=[];
   const req=request({protocol:'https:',hostname:u.hostname,port:443,path:u.pathname+u.search,method:'POST',headers:clean,lookup:pinnedLookup(u.hostname,pin),family:pin.family,autoSelectFamily:false,servername:u.hostname,rejectUnauthorized:true,agent:false,signal},res=>{
    // Never follow a redirect, even if Location is the same hostname.
    if(res.statusCode>=300&&res.statusCode<400){res.destroy();reject(Error('Redirect denied'));return;}
    res.on('data',chunk=>{responseBytes+=chunk.length;if(responseBytes>MAX){res.destroy(Error('Response too large'));req.destroy();return;}chunks.push(chunk);});
    res.on('error',reject);res.on('aborted',()=>reject(Error('Response interrupted')));
    res.on('end',()=>{const h=new Headers();for(const k of ['content-type','retry-after'])if(typeof res.headers[k]==='string')h.set(k,res.headers[k]);resolvePromise(new Response([204,205].includes(res.statusCode)?null:Buffer.concat(chunks),{status:res.statusCode,headers:h}));});
   });
   req.on('socket',s=>s.once('secureConnect',()=>{if(!sameAddress(s.remoteAddress,pin.address))req.destroy(Error('Connected address differs from pin'));}));
   req.on('error',reject);req.end(body);
  });
 };
}
