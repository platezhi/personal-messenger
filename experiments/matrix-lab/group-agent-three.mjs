import assert from 'node:assert/strict';
import * as sdk from 'matrix-js-sdk';
import fs from 'node:fs';
import {spawn} from 'node:child_process';
import {createConnection} from 'node:net';
import { randomUUID } from 'node:crypto';
const roots=['http://127.0.0.1:18008','http://127.0.0.1:18009','http://127.0.0.1:18010'];
const names=['alice','bob','labagent'];
const mark=randomUUID();
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
async function until(f,msg,ms=25000){let error;const end=Date.now()+ms;while(Date.now()<end){try{const x=await f();if(x)return x;}catch(e){error=e;}await sleep(200);}throw Error(msg+(error?' '+error.message:''));}
const clients=[];
async function login(i){let baseUrl=roots[i],pw=fs.readFileSync((i===0?'a/password':i===1?'b/password':'c/password'),'utf8').trim();const r=await fetch(baseUrl+'/_matrix/client/v3/login',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({type:'m.login.password',identifier:{type:'m.id.user',user:names[i]},password:pw,initial_device_display_name:'Synthetic test device'})});assert.equal(r.status,200);const reply=await r.json();const c=sdk.createClient({baseUrl,accessToken:reply.access_token,userId:reply.user_id,deviceId:reply.device_id});clients.push(c);await c.initRustCrypto({useIndexedDB:false});await c.startClient({initialSyncLimit:50});await until(()=>['PREPARED','SYNCING'].includes(c.getSyncState()),'initial sync');return c;}
const message=(c,room,body)=>c.sendTextMessage(room,body);
const content=(c,room,body)=>until(()=>c.getRoom(room)?.getLiveTimeline().getEvents().find(e=>e.getContent()?.body===body&&!e.isDecryptionFailure()),'receive '+body,45000);
async function room(a,b,encrypted){const r=await a.createRoom({name:'Synthetic lab '+(encrypted?'encrypted':'plain'),preset:'private_chat',invite:[b.getUserId()],...(encrypted?{initial_state:[{type:'m.room.encryption',state_key:'',content:{algorithm:'m.megolm.v1.aes-sha2'}}]}:{})});await until(()=>b.getRoom(r.room_id)?.getMyMembership()==='invite','remote invitation');await b.joinRoom(r.room_id);await until(()=>a.getRoom(r.room_id)?.getMember(b.getUserId())?.membership==='join','remote join');await until(()=>b.getRoom(r.room_id)?.getMyMembership()==='join','joined sync');return r.room_id;}
async function checkWire(c,e,r,expected){const response=await fetch(c.baseUrl+'/_matrix/client/v3/rooms/'+encodeURIComponent(r)+'/event/'+encodeURIComponent(e.getId()),{headers:{Authorization:'Bearer '+c.getAccessToken()}});assert.equal(response.status,200);let raw=await response.json();assert.equal(raw.type,'m.room.encrypted');assert(!JSON.stringify(raw).includes(expected));assert.ok(raw.content.ciphertext);return raw.event_id;}
let restarted=null;
try{
const [a,b,agent]=await Promise.all([login(0),login(1),login(2)]);
const secure=await room(a,b,true);
await a.invite(secure,agent.getUserId());await until(()=>agent.getRoom(secure)?.getMyMembership()==='invite','agent invitation');await agent.joinRoom(secure);
await until(()=>[a,b,agent].every(c=>c.getRoom(secure)?.getMember(agent.getUserId())?.membership==='join'),'agent membership');
for(const own of [a,b,agent])for(const other of [a,b,agent].filter(x=>x!==own)){
 const devices=await own.getCrypto().getUserDeviceInfo([other.getUserId()],true);
 const remote=devices.get(other.getUserId())?.get(other.getDeviceId());
 assert.equal(remote?.getFingerprint?.()??remote?.keys?.get?.('ed25519:'+other.getDeviceId()),(await other.getCrypto().getOwnDeviceKeys()).ed25519);
 await own.getCrypto().setDeviceVerified(other.getUserId(),other.getDeviceId(),true);
}
console.log('CHECKPOINT three independently authenticated group participants, including synthetic agent');
await message(b,secure,'@labagent Ping '+mark);
const ping=await content(agent,secure,'@labagent Ping '+mark);assert.equal(ping.getWireType(),'m.room.encrypted');
await message(agent,secure,'Synthetic agent response '+mark);
await content(a,secure,'Synthetic agent response '+mark);
await content(b,secure,'Synthetic agent response '+mark);
console.log('PASS synthetic agent participated in encrypted federated group; no AI API');
const pid=Number(process.env.LAB_A_PID);assert(pid>1);
process.kill(pid,'SIGTERM');
await until(()=>{try{process.kill(pid,0);return false;}catch(e){return e.code==='ESRCH';}},'A process exit',20000);
await until(async()=>{try{await fetch(roots[0]+'/_matrix/client/versions',{signal:AbortSignal.timeout(300)});return false;}catch{return true;}},'A shutdown',12000);
await until(()=>new Promise(resolve=>{const socket=createConnection({host:'127.0.0.1',port:18448});socket.on('connect',()=>{socket.destroy();resolve(false)});socket.on('error',()=>resolve(true));socket.setTimeout(1000,()=>{socket.destroy();resolve(false)});}), 'A federation port down',12000);
const offlineBody='Host A offline, B still sends '+mark;
await message(b,secure,offlineBody);
const received=await content(agent,secure,offlineBody);assert.equal(received.getWireType(),'m.room.encrypted');
console.log('PASS group exchange continued while its creator homeserver was shut down');
const out=fs.openSync('a/restarted.log','w');
restarted=spawn('.venv/bin/python',['-m','synapse.app.homeserver','--config-path','a/homeserver.yaml'],{stdio:['ignore',out,out]});
await until(async()=>{try{return (await fetch(roots[0]+'/_matrix/client/versions',{signal:AbortSignal.timeout(500)})).ok;}catch{return false;}},'A restart',25000);
const caught=await content(a,secure,offlineBody);
assert.equal(caught.getWireType(),'m.room.encrypted');
console.log('PASS creator homeserver caught up and decrypted the missed event after restart');
fs.writeFileSync('group-evidence.json',JSON.stringify({result:'passed',room:secure,marker:mark},null,2));
}catch(e){console.error(e);process.exitCode=1;}finally{for(const c of clients)c.stopClient();if(restarted)restarted.kill('SIGTERM');setTimeout(()=>process.exit(process.exitCode||0),700);}
