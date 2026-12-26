// Parser + explicitly approved origins. The default is no arbitrary peer admission.
import {isIP} from 'node:net';
export function canonicalPeer(value){
 if(typeof value!=='string'||value.length>253+12||value.trim()!==value)return null;
 let u;try{u=new URL(value);}catch{return null;}
 const h=u.hostname;
 if(u.protocol!=='https:'||u.port||u.username||u.password||u.pathname!=='/'||u.search||u.hash||h.endsWith('.')||isIP(h.replace(/^\[|\]$/g,''))||!h.includes('.')||!h.split('.').every(x=>/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(x)))return null;
 // Explicit canonical spelling; catches percent escapes, Unicode and alternate IP spellings.
 return value===u.origin||value===u.origin+'/'?u.origin:null;
}
export function workersPeer(value){const p=canonicalPeer(value);if(!p)return null;const h=new URL(p).hostname;return h.endsWith('.workers.dev')&&h.split('.').length>=4?p:null;}
export function createPeerPolicy(origins){
 if(!Array.isArray(origins)||origins.length>256)throw Error('Explicit peer allowlist required');
 const peers=new Set();for(const v of origins){const p=canonicalPeer(v);if(!p||v!==p)throw Error('Invalid canonical peer origin');peers.add(p);}
 return Object.freeze({has:value=>{const p=canonicalPeer(value);return !!p&&peers.has(p);},safe:value=>{const p=canonicalPeer(value);return p&&peers.has(p)?p:null;}});
}
function ipv4(ip){return ip.split('.').reduce((n,s)=>n*256+Number(s),0);}
function in4(a,base,bits){return Math.floor(a/2**(32-bits))===Math.floor(ipv4(base)/2**(32-bits));}
const forbidden4=[['0.0.0.0',8],['10.0.0.0',8],['100.64.0.0',10],['127.0.0.0',8],['169.254.0.0',16],['172.16.0.0',12],['192.0.0.0',24],['192.0.2.0',24],['192.88.99.0',24],['192.168.0.0',16],['198.18.0.0',15],['198.51.100.0',24],['203.0.113.0',24],['224.0.0.0',4],['240.0.0.0',4]];
function v6(ip){const h=new URL('https://['+ip+']/').hostname.slice(1,-1),parts=h.split('::');let list=parts[0]?parts[0].split(':'):[];if(parts.length===2){const right=parts[1]?parts[1].split(':'):[];list=[...list,...Array(8-list.length-right.length).fill('0'),...right];}return list.reduce((n,s)=>(n<<16n)+BigInt(parseInt(s,16)),0n);}
const in6=(a,base,bits)=>(a>>BigInt(128-bits))===(v6(base)>>BigInt(128-bits));
export function isGlobalAddress(ip){
 if(typeof ip!=='string'||ip.includes('%'))return false;const family=isIP(ip);
 if(family===4)return !forbidden4.some(([base,bits])=>in4(ipv4(ip),base,bits));
 if(family!==6)return false;
 try{const a=v6(ip);return in6(a,'2000::',3)&&![['2001::',23],['2001:db8::',32],['2002::',16],['3fff::',20]].some(([base,bits])=>in6(a,base,bits));}catch{return false;}
}
export function sameAddress(a,b){const x=isIP(a),y=isIP(b);if(x!==y||!x)return false;return x===4?ipv4(a)===ipv4(b):v6(a)===v6(b);}
