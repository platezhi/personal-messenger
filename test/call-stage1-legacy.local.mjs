// Optional exact-base compatibility check, without network or remote writes.
// Requires the selected public baseline git object in this checkout (default 1.9.9).
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {execFileSync} from 'node:child_process';
import {readFileSync,readdirSync} from 'node:fs';
import current from '../src/worker.js';
const base=process.argv[2]||'d9c5fa5ea7fb2beaeff73ed6e538e8f296908d92';
assert.match(base,/^[0-9a-f]{40}$/);
const oldSource=execFileSync('git',['show',base+':src/worker.js']);
const old=(await import('data:text/javascript;base64,'+oldSource.toString('base64'))).default;
const dir=new URL('../migrations/',import.meta.url),files=readdirSync(dir).sort(),schema=files.map(f=>readFileSync(new URL(f,dir),'utf8')).join('\n');
const oldFiles=execFileSync('git',['ls-tree','-r','--name-only',base,'migrations/'],{encoding:'utf8'}).trim().split('\n').filter(f=>f.endsWith('.sql')).sort();
const oldSchema=oldFiles.map(f=>execFileSync('git',['show',base+':'+f],{encoding:'utf8'})).join('\n');
function make(label,impl,legacy=false){
 const local=new DatabaseSync(':memory:');local.exec(legacy?oldSchema:schema);
 const db={prepare(q){let args=[];const stmt=local.prepare(q);const s={bind(...a){args=a;return s;},first:async()=>stmt.get(...args),all:async()=>({results:stmt.all(...args)}),run:async()=>stmt.run(...args),sync:()=>stmt.run(...args)};return s;},batch:async stmts=>{local.exec('BEGIN');try{const out=stmts.map(s=>s.sync());local.exec('COMMIT');return out;}catch(e){local.exec('ROLLBACK');throw e;}}};
 return {local,impl,origin:'https://'+label+'.legacycall.workers.dev',key:label.repeat(32),env:{OWNER_KEY:label.repeat(32),DB:db}};
}
const a=make('a',current),b=make('b',old,true),nodes=new Map([[a.origin,a],[b.origin,b]]);
const previous=globalThis.fetch;
globalThis.fetch=async(url,init)=>{const n=nodes.get(new URL(url).origin);if(!n)throw Error('isolated network');return n.impl.fetch(new Request(url,init),n.env);};
const call=(n,path,data)=>n.impl.fetch(new Request(n.origin+path,{method:data===undefined?'GET':'POST',headers:{authorization:'Bearer '+n.key,'content-type':'application/json'},body:data===undefined?undefined:JSON.stringify(data)}),n.env);
const ok=async r=>{assert.equal(r.status,200,await r.clone().text());return r.json();};
const cid=n=>n.toString(16).padStart(32,'0');
try{
 await ok(await call(a,'/api/profile',{name:'A'}));await ok(await call(b,'/api/profile',{name:'B'}));
 const invitation=await ok(await call(a,'/api/invite',{})),contact=(await ok(await call(b,'/api/connect',{link:invitation.link}))).id;
 const signal=(n,callId,kind)=>call(n,'/api/call-send',{contact,callId,mode:'video',kind,sdp:kind==='hangup'?'':'v=0\r\na=candidate:synthetic'});
 const events=async n=>(await ok(await call(n,'/api/call-events'))).events;
 const ack=(n,callId,kind)=>call(n,'/api/call-ack',{contact,callId,kind});
 assert.equal(b.local.prepare("SELECT count(*) n FROM sqlite_master WHERE type='table' AND name='call_event_markers'").get().n,0);
 const id=cid(1);
 await ok(await signal(a,id,'offer'));assert.equal((await events(b))[0].kind,'offer');await ok(await ack(b,id,'offer'));
 await ok(await signal(b,id,'answer'));assert.equal((await events(a))[0].kind,'answer');await ok(await ack(a,id,'answer'));await ok(await signal(b,id,'answer'));assert.equal((await events(a)).length,0);
 await ok(await signal(b,id,'hangup'));assert.equal((await events(a))[0].kind,'hangup');await ok(await ack(a,id,'hangup'));
 // Rollback the new node's worker, retaining its migrated schema.
 a.impl=old;assert.equal((await events(a)).length,0);
 await ok(await signal(b,cid(2),'offer'));assert.equal((await events(a))[0].kind,'offer');await ok(await ack(a,cid(2),'offer'));assert.equal((await events(a)).length,0);
 assert.ok(a.local.prepare('SELECT count(*) n FROM call_event_markers').get().n>0);
 console.log('PASS actual '+base+' worker ↔ current worker, old worker on migrated schema after rollback; original offer/answer/hangup unchanged, no acknowledged SDP.');
}finally{globalThis.fetch=previous;a.local.close();b.local.close();}
