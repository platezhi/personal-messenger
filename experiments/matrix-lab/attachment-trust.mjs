import assert from 'node:assert/strict';
import * as sdk from 'matrix-js-sdk';
import {CryptoEvent,VerificationPhase} from 'matrix-js-sdk/lib/crypto-api/index.js';
import {logger} from 'matrix-js-sdk/lib/logger.js';
import fs from 'node:fs';
import {randomUUID,randomBytes,createHash} from 'node:crypto';
import {encryptAttachment,decryptAttachment} from 'matrix-encrypt-attachment';
import path from 'node:path';
import {enableStrictCrypto,verifiedEvent,requireVerifiedRoom} from './strict-policy.mjs';
import {requestDeviceSas,acceptDeviceSas,beginDeviceSas} from './strict-sas.mjs';
logger.setLevel('error');
const roots=['http://127.0.0.1:18408','http://127.0.0.1:18409','http://127.0.0.1:18410'],dirs=['a','b','c'];
const names=dirs.map(n=>fs.readFileSync(n+'/strict-user','utf8').trim());
const passwords=dirs.map(n=>fs.readFileSync(n+'/strict-password','utf8').trim());
const clients=[],marker=randomUUID();
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
async function until(f,label,timeout=30000){const end=Date.now()+timeout;while(Date.now()<end){const v=await f();if(v)return v;await sleep(200);}throw Error('Timeout: '+label);}
function uia(password,userId){return async make=>{try{return await make(null);}catch(e){if(e.httpStatus!==401||!e.data?.session)throw e;return make({type:'m.login.password',identifier:{type:'m.id.user',user:userId},password,session:e.data.session});}};}
async function login(i,recovery=null){
 const login=await fetch(roots[i]+'/_matrix/client/v3/login',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({type:'m.login.password',identifier:{type:'m.id.user',user:names[i]},password:passwords[i],initial_device_display_name:'Svyaz strict synthetic'})});
 assert.equal(login.status,200);const d=await login.json();
 const c=sdk.createClient({baseUrl:roots[i],userId:d.user_id,deviceId:d.device_id,accessToken:d.access_token,verificationMethods:['m.sas.v1'],cryptoCallbacks:{getSecretStorageKey:async ({keys})=>{if(!recovery?.key)return null;const ids=Object.keys(keys);assert.equal(ids.length,1);return [ids[0],recovery.key];}}});
 clients.push(c);
 await c.initRustCrypto({useIndexedDB:false});enableStrictCrypto(c);
 await c.startClient({initialSyncLimit:50});
 await until(()=>['PREPARED','SYNCING'].includes(c.getSyncState()),'sync');return c;
}
async function bootstrap(c,i,rec){
 const crypto=c.getCrypto();
 const key=await crypto.createRecoveryKeyFromPassphrase();rec.key=key.privateKey;
 await crypto.bootstrapSecretStorage({createSecretStorageKey:async()=>key,setupNewKeyBackup:true});
 await crypto.bootstrapCrossSigning({authUploadDeviceSigningKeys:uia(passwords[i],c.getUserId())});
 // Ensure newly generated cross-signing secrets are stored and a backup
 // signed by the verified identity is available.
 await crypto.bootstrapSecretStorage({createSecretStorageKey:async()=>key});
 assert(await crypto.isCrossSigningReady());assert(await crypto.isSecretStorageReady());
}

async function verify(a,b){
 const incoming=new Promise(resolve=>b.once(CryptoEvent.VerificationRequestReceived,resolve));
 const ra=await requestDeviceSas(a,b.getUserId(),b.getDeviceId()),rb=await incoming;
 assert.equal(rb.otherUserId,a.getUserId());assert.equal(rb.otherDeviceId,a.getDeviceId());
 await acceptDeviceSas(rb);
 const [sa,sb]=await Promise.all([beginDeviceSas(a,ra,true),beginDeviceSas(b,rb,false)]);
 assert.deepEqual(sa.sas.decimal,sb.sas.decimal);assert.equal(sa.sas.decimal?.length,3);
 await Promise.all([sa.confirm(),sb.confirm()]);assert.deepEqual(await Promise.all([sa.complete(),sb.complete()]),[true,true]);
}
const digest=bytes=>createHash('sha256').update(bytes).digest('hex');
const arrayBuffer=bytes=>bytes.buffer.slice(bytes.byteOffset,bytes.byteOffset+bytes.byteLength);
const cap=2*1024*1024; // Lab-only bounded whole-buffer library.
const route=(mxc)=>{
 const m=/^mxc:\/\/(127\.0\.0\.1:188(?:48|49|50))\/([A-Za-z0-9_-]{8,128})$/.exec(mxc);
 if(!m)throw Error('Unexpected lab MXC');return [m[1],m[2]]
};
async function download(c,mxc,authenticated=true){
 const [server,id]=route(mxc);
 const url=c.baseUrl+'/_matrix/client/v1/media/download/'+encodeURIComponent(server)+'/'+encodeURIComponent(id);
 const response=await fetch(url,{headers:authenticated?{Authorization:'Bearer '+c.getAccessToken()}:{}});
 if(!authenticated){assert.equal(response.status,401);return null}
 assert.equal(response.status,200,'authenticated media download');
 assert.equal(response.headers.get('content-type')?.split(';')[0],'application/octet-stream');
 const reader=response.body.getReader(),parts=[];let bytes=0;
 try{for(;;){const {done,value}=await reader.read();if(done)break;bytes+=value.length;if(bytes>cap)throw Error('Media too large');parts.push(Buffer.from(value))}}finally{await reader.cancel().catch(()=>{})}
 return Buffer.concat(parts,bytes)
}
async function wire(c,r,eventId){
 const response=await fetch(c.baseUrl+'/_matrix/client/v3/rooms/'+encodeURIComponent(r)+'/event/'+encodeURIComponent(eventId),{headers:{Authorization:'Bearer '+c.getAccessToken()}});
 assert.equal(response.status,200);const e=await response.json();assert.equal(e.type,'m.room.encrypted');assert(e.content.ciphertext);return e
}
async function post(c,r,bytes,mime){
 assert(bytes.length>0&&bytes.length<=cap);
 await requireVerifiedRoom(c,r);
 const enc=await encryptAttachment(arrayBuffer(bytes)),cipher=Buffer.from(enc.data);
 assert.equal(enc.info.v,'v2');assert.equal(cipher.length,bytes.length);
 assert.notEqual(digest(cipher),digest(bytes));
 const {content_uri:mxc}=await c.uploadContent(new Blob([cipher],{type:'application/octet-stream'}),{includeFilename:false,type:'application/octet-stream'});
 const [server,id]=route(mxc);
 assert.equal(server,'127.0.0.1:18848');
 const disk=fs.readFileSync(path.join('a','media','local_content',id.slice(0,2),id.slice(2,4),id.slice(4)));
 assert.deepEqual(disk,cipher,'origin media storage exact ciphertext');
 const name='synthetic-'+randomUUID()+(mime==='image/jpeg'?'.jpg':'.bin');
 const file={...enc.info,url:mxc};
 const content={msgtype:mime==='image/jpeg'?'m.image':'m.file',body:name,file,info:{mimetype:mime,size:bytes.length,...(mime==='image/jpeg'?{w:48,h:32}:{})}};
 // Recheck current membership/trust after encryption/upload before sending keys.
 // Not an atomic guarantee; orphan ciphertext can exist if send fails.
 await requireVerifiedRoom(c,r);
 const sent=await c.sendMessage(r,content);
 const raw=await wire(c,r,sent.event_id);
 const serialized=JSON.stringify(raw);
 for(const secret of [name,mxc,enc.info.key.k,enc.info.iv,enc.info.hashes.sha256,mime])assert(!serialized.includes(secret),'plaintext attachment metadata on wire');
 return {sent,raw,bytes,cipher,file,name,mime}
}
function lookup(c,r,eventId){return c.getRoom(r)?.getLiveTimeline().getEvents().find(e=>e.getId()===eventId)}
async function receive(c,r,record){
 const event=await until(()=>{const e=lookup(c,r,record.sent.event_id);return e?.getType()==='m.room.message'&&!e.isDecryptionFailure()&&e},'decrypted attachment event',45000);
 assert(await verifiedEvent(c,event));
 const body=event.getContent();assert.equal(body.body,record.name);assert.equal(body.info.mimetype,record.mime);assert.equal(body.info.size,record.bytes.length);
 assert.equal(body.msgtype,record.mime==='image/jpeg'?'m.image':'m.file');assert(!body.url);assert(!body.info.thumbnail_url&&!body.info.thumbnail_file);
 assert.deepEqual(body.file,record.file);assert.equal(body.file.v,'v2');
 const cipher=await download(c,body.file.url);
 assert.deepEqual(cipher,record.cipher,'federated media is exact ciphertext');
 const clear=Buffer.from(await decryptAttachment(arrayBuffer(cipher),body.file));
 assert.equal(digest(clear),digest(record.bytes));assert.deepEqual(clear,record.bytes);
 return {event,cipher,content:body}
}
async function cannotDecrypt(client,record,label){
 // Negative cryptographic probe deliberately hands exact server wire to client's old store.
 // No access-denied response is mistaken for cryptographic proof.
 const probe=new sdk.MatrixEvent(record.raw);await client.decryptEventIfNeeded(probe);
 assert(probe.isDecryptionFailure()||probe.getType()==='m.room.encrypted',label);
 assert.notEqual(probe.getContent()?.file?.key?.k,record.file.key.k);assert(!await verifiedEvent(client,probe));
}
try{
 const rec=[{},{},{}],people=await Promise.all(rec.map((key,i)=>login(i,key)));
 await Promise.all(people.map((c,i)=>bootstrap(c,i,rec[i])));
 const [a,b,c]=people;
 const {room_id:r}=await a.createRoom({name:'Synthetic media group',preset:'private_chat',invite:[b.getUserId(),c.getUserId()],power_level_content_override:{invite:100},initial_state:[{type:'m.room.encryption',state_key:'',content:{algorithm:'m.megolm.v1.aes-sha2'}},{type:'m.room.history_visibility',state_key:'',content:{history_visibility:'joined'}}]});
 for(const p of [b,c]){await until(()=>p.getRoom(r)?.getMyMembership()==='invite','invite');await p.joinRoom(r)}
 await until(()=>people.every(p=>p.getRoom(r)?.getJoinedMemberCount()===3),'three joined');
 await assert.rejects(requireVerifiedRoom(a,r),/UnverifiedIdentity/);
 await verify(a,b);await verify(a,c);await verify(b,c);
 for(const p of people)await requireVerifiedRoom(p,r);
 console.log('PASS three independent homeservers, explicit actual SAS/cross-signing; unverified room blocked');
 const jpg=fs.readFileSync('synthetic.jpg');assert(jpg[0]===255&&jpg[1]===216);
 const bin=randomBytes(1024*1024);
 const image=await post(a,r,jpg,'image/jpeg');
 for(const p of [b,c])await receive(p,r,image);
 await download(a,image.file.url,false);
 console.log('PASS encrypted synthetic JPEG, origin media disk ciphertext, both foreign recipients authenticated download and exact SHA-256; unauthenticated media rejected');
 const binary=await post(a,r,bin,'application/octet-stream');
 for(const p of [b,c])await receive(p,r,binary);
 // Actual tampering of ciphertext fails library digest check; ciphertext hash is not plaintext hash.
 const tampered=Buffer.from(binary.cipher);tampered[0]^=1;
 await assert.rejects(async()=>decryptAttachment(arrayBuffer(tampered),binary.file),/digest|hash/i);
 await assert.rejects(async()=>decryptAttachment(arrayBuffer(binary.cipher),{...binary.file,key:undefined}),/missing|invalid/i);
 const distinct=await post(a,r,bin,'application/octet-stream');
 await receive(b,r,distinct);
 assert.notEqual(distinct.file.key.k,binary.file.key.k);assert.notEqual(distinct.file.iv,binary.file.iv);assert.notEqual(digest(distinct.cipher),digest(binary.cipher));
 console.log('PASS encrypted 1 MiB binary and repeated plaintext use fresh key/IV/ciphertext; tamper and missing key rejected');
 // A signed-in but unsigned device in the joined account sees raw event and may
 // be able to fetch blob if it learns MXC. It cannot get file keys from event.
 const rogue=await login(1);
 await until(async()=>{const ds=await a.getCrypto().getUserDeviceInfo([b.getUserId()],true);return ds.get(b.getUserId())?.has(rogue.getDeviceId())},'unsigned device discovered');
 assert(!(await a.getCrypto().getDeviceVerificationStatus(b.getUserId(),rogue.getDeviceId()))?.signedByOwner);
 const unsigned=await post(a,r,randomBytes(128*1024),'application/octet-stream');
 await receive(b,r,unsigned);
 const observed=await until(()=>lookup(rogue,r,unsigned.sent.event_id),'unsigned receives encrypted envelope');await sleep(3000);
 assert.equal(observed.getWireType(),'m.room.encrypted');assert(observed.isDecryptionFailure()||observed.getType()==='m.room.encrypted');
 await cannotDecrypt(rogue,unsigned,'unsigned cannot decrypt exact new attachment envelope');
 const opaque=await download(rogue,unsigned.file.url);assert.deepEqual(opaque,unsigned.cipher);
 // Give a wrong independent key with correct IV and ciphertext hash: AES-CTR
 // cannot authenticate an independently substituted key, so compare to external expected SHA.
 const fake={...unsigned.file,key:{...unsigned.file.key,k:randomBytes(32).toString('base64url')}};
 const wrong=Buffer.from(await decryptAttachment(arrayBuffer(opaque),fake));assert.notEqual(digest(wrong),digest(unsigned.bytes));
 console.log('PASS unsigned joined-account device can retrieve opaque blob if told MXC, but cannot obtain key from encrypted event; wrong independent key does not recover plaintext');
 // Recover another B device via existing user-held synthetic recovery secret,
 // then revoke the previously verified B device, preserve its old key store.
 const recovered=await login(1,rec[1]);
 await recovered.getCrypto().bootstrapCrossSigning({authUploadDeviceSigningKeys:uia(passwords[1],recovered.getUserId())});
 await until(async()=>{await a.getCrypto().getUserDeviceInfo([b.getUserId()],true);return(await a.getCrypto().getDeviceVerificationStatus(b.getUserId(),recovered.getDeviceId()))?.signedByOwner},'new signed device recognized');
 const prior=await post(a,r,randomBytes(128*1024),'application/octet-stream');
 await receive(b,r,prior);await receive(recovered,r,prior);
 await recovered.deleteDevice(b.getDeviceId(),{type:'m.login.password',identifier:{type:'m.id.user',user:recovered.getUserId()},password:passwords[1]});
 await until(async()=>!(await a.getCrypto().getUserDeviceInfo([b.getUserId()],true)).get(b.getUserId())?.has(b.getDeviceId()),'revoked prior signed device disappeared');
 const token=await fetch(roots[1]+'/_matrix/client/v3/devices',{headers:{Authorization:'Bearer '+b.getAccessToken()}});assert.equal(token.status,401);
 const later=await post(a,r,randomBytes(128*1024),'application/octet-stream');
 assert.notEqual(later.raw.content.session_id,prior.raw.content.session_id,'SDK native session rotation');
 await receive(recovered,r,later);await receive(c,r,later);
 const old=new sdk.MatrixEvent(prior.raw);await b.decryptEventIfNeeded(old);assert.deepEqual(old.getContent()?.file,prior.file);
 assert.equal(digest(Buffer.from(await decryptAttachment(arrayBuffer(prior.cipher),old.getContent().file))),digest(prior.bytes));
 await cannotDecrypt(b,later,'revoked prior verified device new ciphertext');
 console.log('PASS previously signed B device revoked: token 401 and SDK native session rotation, can decrypt old file but cannot decrypt new file envelope; recovered B and C still work');
 // Remove a separate homeserver participant; it still has old attachment key.
 await a.kick(r,c.getUserId(),'synthetic removal');
 await until(()=>a.getRoom(r)?.getMember(c.getUserId())?.membership==='leave'&&recovered.getRoom(r)?.getMember(c.getUserId())?.membership==='leave'&&c.getRoom(r)?.getMyMembership()==='leave','participant removal propagated',45000);
 const newer=await post(a,r,randomBytes(128*1024),'application/octet-stream');
 assert.notEqual(newer.raw.content.session_id,later.raw.content.session_id);await receive(recovered,r,newer);
 const cOld=new sdk.MatrixEvent(later.raw);await c.decryptEventIfNeeded(cOld);assert.deepEqual(cOld.getContent().file,later.file);
 await cannotDecrypt(c,newer,'removed former member cannot get new attachment key');
 console.log('PASS removal of independent C homeserver member rotates session natively; old attachment key remains usable, new descriptor not decryptable');
}catch(e){console.log('FAIL',e.name, String(e.message).slice(0,160),String(e.stack||'').split('\n').filter(x=>x.includes('attachment-trust')).slice(0,2).join(' '));process.exitCode=1}
finally{for(const c of clients)c.stopClient();setTimeout(()=>process.exit(process.exitCode||0),1000).unref()}
