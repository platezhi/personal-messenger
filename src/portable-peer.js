// POC only: one owner process, configured once before serving requests.
// Production Cloudflare adapter must scope policy to trusted deployment config.
let allow=null;
function canonical(v){if(typeof v!=='string'||v.length>265||v.trim()!==v)return null;try{const u=new URL(v),h=u.hostname,labels=h.split('.');if(u.protocol!=='https:'||u.port||u.username||u.password||u.pathname!=='/'||u.search||u.hash||h.endsWith('.')||labels.length<2||!labels.every(x=>/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(x))||!/[a-z]/.test(labels.at(-1))||v!==u.origin&&v!==u.origin+'/')return null;return u.origin;}catch{return null;}}
export function configurePortablePeers(origins){
 if(allow!==null||!Array.isArray(origins)||!origins.length||origins.length>256)throw Error('Peer policy already set or invalid');
 const next=new Set();for(const v of origins){const p=canonical(v);if(!p||p!==v)throw Error('Invalid peer');next.add(p);}allow=next;
}
export const safePeer=x=>{if(allow!==null){const p=canonical(x);return p&&allow.has(p)?p:null;}try{const u=new URL(x);return u.protocol==='https:'&&u.hostname.endsWith('.workers.dev')&&u.hostname.split('.').length>=4&&!u.port&&!u.username&&!u.password&&u.href===u.origin+'/'?u.origin:null;}catch{return null;}};
