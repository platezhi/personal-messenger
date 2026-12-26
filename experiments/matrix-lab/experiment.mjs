import assert from 'node:assert/strict';
import * as sdk from 'matrix-js-sdk';
import fs from 'node:fs';
import { randomUUID } from 'node:crypto';
const roots=['http://127.0.0.1:18008','http://127.0.0.1:18009'];
const names=['alice','bob'];
const mark=randomUUID();
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
async function until(f,msg,ms=25000){let error;const end=Date.now()+ms;while(Date.now()<end){try{const x=await f();if(x)return x;}catch(e){error=e;}await sleep(200);}throw Error(msg+(error?' '+error.message:''));}
const clients=[];
async function login(i){let baseUrl=roots[i],pw=fs.readFileSync((i===0?'a':'b')+'/password','utf8').trim();const r=await fetch(baseUrl+'/_matrix/client/v3/login',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({type:'m.login.password',identifier:{type:'m.id.user',user:names[i]},password:pw,initial_device_display_name:'Synthetic test device'})});assert.equal(r.status,200);const reply=await r.json();const c=sdk.createClient({baseUrl,accessToken:reply.access_token,userId:reply.user_id,deviceId:reply.device_id});clients.push(c);await c.initRustCrypto({useIndexedDB:false});await c.startClient({initialSyncLimit:50});await until(()=>['PREPARED','SYNCING'].includes(c.getSyncState()),'initial sync');return c;}
const message=(c,room,body)=>c.sendTextMessage(room,body);
const content=(c,room,body)=>until(()=>c.getRoom(room)?.getLiveTimeline().getEvents().find(e=>e.getContent()?.body===body&&!e.isDecryptionFailure()),'receive '+body,45000);
async function room(a,b,encrypted){const r=await a.createRoom({name:'Synthetic lab '+(encrypted?'encrypted':'plain'),preset:'private_chat',invite:[b.getUserId()],...(encrypted?{initial_state:[{type:'m.room.encryption',state_key:'',content:{algorithm:'m.megolm.v1.aes-sha2'}}]}:{})});await until(()=>b.getRoom(r.room_id)?.getMyMembership()==='invite','remote invitation');await b.joinRoom(r.room_id);await until(()=>a.getRoom(r.room_id)?.getMember(b.getUserId())?.membership==='join','remote join');await until(()=>b.getRoom(r.room_id)?.getMyMembership()==='join','joined sync');return r.room_id;}
async function checkWire(c,e,r,expected){const response=await fetch(c.baseUrl+'/_matrix/client/v3/rooms/'+encodeURIComponent(r)+'/event/'+encodeURIComponent(e.getId()),{headers:{Authorization:'Bearer '+c.getAccessToken()}});assert.equal(response.status,200);let raw=await response.json();assert.equal(raw.type,'m.room.encrypted');assert(!JSON.stringify(raw).includes(expected));assert.ok(raw.content.ciphertext);return raw.event_id;}
try{
const [a,b]=await Promise.all([login(0),login(1)]);console.log('CHECKPOINT both synthetic clients authenticated; independent servers');
const plain=await room(a,b,false);
await message(a,plain,'Plain A '+mark);await content(b,plain,'Plain A '+mark);
await message(b,plain,'Plain B '+mark);await content(a,plain,'Plain B '+mark);
console.log('CHECKPOINT plaintext federation both directions; invite and join');
const secure=await room(a,b,true);
for(const [own,other] of [[a,b],[b,a]]){
 const map=await own.getCrypto().getUserDeviceInfo([other.getUserId()],true);
 const remote=map.get(other.getUserId())?.get(other.getDeviceId());
 assert.ok(remote);
 const local=await other.getCrypto().getOwnDeviceKeys();
 // compare the independent device fingerprint before explicitly marking trusted in this isolated test
 const key=remote.getFingerprint?.()??remote.keys?.get?.('ed25519:'+other.getDeviceId());
 assert.equal(key,local.ed25519);
 await own.getCrypto().setDeviceVerified(other.getUserId(),other.getDeviceId(),true);
}
console.log('CHECKPOINT direct comparison of synthetic device signing keys');
for(const [sender,receiver,label] of [[a,b,'Encrypted A '],[b,a,'Encrypted B ']]){
 const body=label+mark;
 await message(sender,secure,body);
 const e=await content(receiver,secure,body);
 assert.equal(e.getWireType(),'m.room.encrypted');
 await checkWire(sender,e,secure,body);await checkWire(receiver,e,secure,body);
}
fs.writeFileSync('evidence.json',JSON.stringify({result:'passed',plainRoom:plain,secureRoom:secure,marker:mark},null,2));
console.log('PASS two-way encrypted federation: clients decrypted; both homeserver event APIs contained ciphertext only.');
}catch(e){console.error(e);process.exitCode=1;}finally{for(const c of clients)c.stopClient();setTimeout(()=>process.exit(process.exitCode||0),500);}
