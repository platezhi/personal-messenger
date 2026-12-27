import assert from 'node:assert/strict';
import * as sdk from 'matrix-js-sdk';
import {CryptoEvent,VerificationPhase,EventShieldColour} from 'matrix-js-sdk/lib/crypto-api/index.js';
import {logger} from 'matrix-js-sdk/lib/logger.js';
import fs from 'node:fs';
import {randomUUID,randomBytes} from 'node:crypto';
import {enableStrictCrypto,sendVerifiedText,verifiedEvent,requireVerifiedRoom} from './strict-policy.mjs';
logger.setLevel('error');
const roots=['http://127.0.0.1:18208','http://127.0.0.1:18209'],dirs=['a','b'];
const names=dirs.map(n=>fs.readFileSync(n+'/strict-user','utf8').trim());
const passwords=dirs.map(n=>fs.readFileSync(n+'/strict-password','utf8').trim());
const clients=[],marker=randomUUID();
const nativeRotation=process.env.SVYAZ_NATIVE_ROTATION==='1';
console.log('CHECKPOINT rotation mode:',nativeRotation?'SDK automatic (no forceDiscardSession calls)':'explicit discard baseline');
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
async function sas(a,b,room){
 const incoming=new Promise(resolve=>{b.once(CryptoEvent.VerificationRequestReceived,resolve);});
 const ra=await a.getCrypto().requestVerificationDM(b.getUserId(),room);
 const rb=await incoming;
 await rb.accept();
 await until(()=>ra.phase===VerificationPhase.Ready,'verification ready');
 const va=await ra.startVerification('m.sas.v1');
 const pa=va.verify();
 const vb=await until(()=>rb.verifier,'SAS receiver verifier');
 const pb=vb.verify();
 const [sa,sb]=await Promise.all([until(()=>va.getShowSasCallbacks(),'A SAS'),until(()=>vb.getShowSasCallbacks(),'B SAS')]);
 assert.deepEqual(sa.sas.decimal,sb.sas.decimal);assert.ok(sa.sas.decimal?.length===3);
 await Promise.all([sa.confirm(),sb.confirm()]);await Promise.all([pa,pb]);
 await until(async()=> (await a.getCrypto().getUserVerificationStatus(b.getUserId())).isCrossSigningVerified()&&(await b.getCrypto().getUserVerificationStatus(a.getUserId())).isCrossSigningVerified(),'cross-signed identities');
}
const event=(c,r,body)=>c.getRoom(r)?.getLiveTimeline().getEvents().find(e=>e.getType()==='m.room.message'&&e.getContent()?.body===body&&!e.isDecryptionFailure());
const receive=(c,r,body)=>until(()=>event(c,r,body),'encrypted message receipt',45000);
async function wire(c,r,eventId,body){const response=await fetch(c.baseUrl+'/_matrix/client/v3/rooms/'+encodeURIComponent(r)+'/event/'+encodeURIComponent(eventId),{headers:{Authorization:'Bearer '+c.getAccessToken()}});assert.equal(response.status,200);const raw=await response.json();assert.equal(raw.type,'m.room.encrypted');assert(!JSON.stringify(raw).includes(body));assert(raw.content.ciphertext);return raw;}
try{
 const recoveryA={},recoveryB={};
 const [a,b]=await Promise.all([login(0,recoveryA),login(1,recoveryB)]);
 await Promise.all([bootstrap(a,0,recoveryA),bootstrap(b,1,recoveryB)]);
 console.log('CHECKPOINT cross-signing and secret storage bootstrapped on each independent HS');
 const {room_id:r}=await a.createRoom({name:'Strict lab',preset:'private_chat',invite:[b.getUserId()],initial_state:[{type:'m.room.encryption',state_key:'',content:{algorithm:'m.megolm.v1.aes-sha2'}},{type:'m.room.history_visibility',state_key:'',content:{history_visibility:'joined'}}]});
 await until(()=>b.getRoom(r)?.getMyMembership()==='invite','invite');await b.joinRoom(r);await until(()=>a.getRoom(r)?.getMember(b.getUserId())?.membership==='join','join');
 await assert.rejects(sendVerifiedText(a,r,'should not be sent '+marker),/UnverifiedIdentity/);
 console.log('PASS unverified identity is blocked before send');
 await sas(a,b,r);
 console.log('CHECKPOINT interactive SAS matched; cross-signed user identities verified');
 const first='verified first '+marker;
 await sendVerifiedText(a,r,first);const got=await receive(b,r,first);assert(await verifiedEvent(b,got));await wire(a,r,got.getId(),first);await wire(b,r,got.getId(),first);
 console.log('PASS verified encrypted message decrypted and strict UI proof, both HS ciphertext');
 await b.getCrypto().checkKeyBackupAndEnable();
 await until(async()=>{const response=await fetch(b.baseUrl+'/_matrix/client/v3/room_keys/version',{headers:{Authorization:'Bearer '+b.getAccessToken()}});if(!response.ok)return false;return (await response.json()).count>=1;},'encrypted room key backup',60000);
 console.log('PASS recipient has encrypted server-side key backup');
 const rogue=await login(1);
 await until(async()=>{const devices=await a.getCrypto().getUserDeviceInfo([b.getUserId()],true);return devices.get(b.getUserId())?.has(rogue.getDeviceId());},'unsigned new device discovered');
 const rogueStatus=await a.getCrypto().getDeviceVerificationStatus(b.getUserId(),rogue.getDeviceId());assert(rogueStatus&&!rogueStatus.signedByOwner);
 if(!nativeRotation)await a.getCrypto().forceDiscardSession(r);
 const second='unsigned denied '+marker;const sent=await sendVerifiedText(a,r,second);const good=await receive(b,r,second);assert(await verifiedEvent(b,good));
 const blocked=await until(()=>rogue.getRoom(r)?.getLiveTimeline().getEvents().find(e=>e.getId()===sent.event_id),'unsigned sees encrypted envelope');
 await sleep(4000);assert.equal(blocked.getWireType(),'m.room.encrypted');assert(blocked.isDecryptionFailure()||blocked.getType()==='m.room.encrypted');assert(!event(rogue,r,second));assert(!await verifiedEvent(rogue,blocked));
 console.log('PASS unsigned new device receives ciphertext but cannot decrypt; verified recipient still works');
 // Recover certified fresh device via explicit recovery key, not the user's
 // account password. Don’t reset the identity or create a new recovery key.
 const freshRecovery={key:new Uint8Array(randomBytes(32))};
 const fresh=await login(1,freshRecovery);
 await assert.rejects(fresh.getCrypto().loadSessionBackupPrivateKeyFromSecretStorage());
 freshRecovery.key=recoveryB.key;
 console.log('PASS wrong recovery key rejected');
 await fresh.getCrypto().bootstrapCrossSigning({authUploadDeviceSigningKeys:uia(passwords[1],fresh.getUserId())});
 assert(await fresh.getCrypto().isCrossSigningReady(),'fresh cross signing');assert(await fresh.getCrypto().isSecretStorageReady(),'fresh SSSS');
 await fresh.getCrypto().loadSessionBackupPrivateKeyFromSecretStorage();
 const restored=await fresh.getCrypto().restoreKeyBackup();console.log('CHECKPOINT restore counts',restored.total,restored.imported);assert(restored.total>=1);
 const historical=await receive(fresh,r,first);assert.equal(historical.getWireType(),'m.room.encrypted');
 const historicalStatus=await fresh.getCrypto().getEncryptionInfoForEvent(historical);
 const historicalVerified=await verifiedEvent(fresh,historical);
 if(historicalStatus?.shieldColour===EventShieldColour.GREY)assert(!historicalVerified,'GREY is not verified');
 if(historicalStatus?.shieldColour!==EventShieldColour.NONE)assert(!historicalVerified,'backup authenticity warning must not be shown as verified');
 console.log('PASS historical encrypted event restored from backup; verified badge gated by SDK, shield=',historicalStatus?.shieldColour,'reason=',historicalStatus?.shieldReason);
 await until(async()=>{await a.getCrypto().getUserDeviceInfo([b.getUserId()],true);return (await a.getCrypto().getDeviceVerificationStatus(b.getUserId(),fresh.getDeviceId()))?.signedByOwner;},'recovered device recognized');
 if(!nativeRotation)await a.getCrypto().forceDiscardSession(r);
 const third='recovered certified '+marker;await sendVerifiedText(a,r,third);
 const fg=await receive(fresh,r,third);assert(await verifiedEvent(fresh,fg));
 console.log('PASS new device verified via existing secret storage recovery; future encrypted message works');
 // Revoke the unsigned device; inspect its credentials and the observed list.
 await fresh.deleteDevice(rogue.getDeviceId(),{type:'m.login.password',identifier:{type:'m.id.user',user:fresh.getUserId()},password:passwords[1]});
 await until(async()=>!(await a.getCrypto().getUserDeviceInfo([b.getUserId()],true)).get(b.getUserId())?.has(rogue.getDeviceId()),'revoked device disappeared');
 const check=await fetch(roots[1]+'/_matrix/client/v3/devices',{headers:{Authorization:'Bearer '+rogue.getAccessToken()}});assert.equal(check.status,401);
 console.log('PASS revoked unsigned device access token rejected and device absent');
 // Revoke a previously trusted device and check sender session rotation. Keep
 // its old crypto store only long enough to test an actual new wire event.
 await b.deleteDevice(fresh.getDeviceId(),{type:'m.login.password',identifier:{type:'m.id.user',user:b.getUserId()},password:passwords[1]});
 await until(async()=>!(await a.getCrypto().getUserDeviceInfo([b.getUserId()],true)).get(b.getUserId())?.has(fresh.getDeviceId()),'previously verified device revoked');
 const signedTokenCheck=await fetch(roots[1]+'/_matrix/client/v3/devices',{headers:{Authorization:'Bearer '+fresh.getAccessToken()}});assert.equal(signedTokenCheck.status,401);
 if(!nativeRotation)await a.getCrypto().forceDiscardSession(r);
 const fourth='after verified device revoked '+marker;
 const sent4=await sendVerifiedText(a,r,fourth);const good4=await receive(b,r,fourth);assert(await verifiedEvent(b,good4));
 const raw4=await wire(a,r,sent4.event_id,fourth);
 const raw3=await wire(a,r,fg.getId(),third);assert.notEqual(raw3.content.session_id,raw4.content.session_id);
 // The local pre-revocation crypto store still knows the old key. Hand it
 // the new raw event only as a synthetic negative cryptographic probe.
 const old=new sdk.MatrixEvent(raw3);await fresh.decryptEventIfNeeded(old);assert.equal(old.getContent()?.body,third);
 const probe=new sdk.MatrixEvent(raw4);await fresh.decryptEventIfNeeded(probe);assert(probe.isDecryptionFailure()||probe.getType()==='m.room.encrypted');assert.notEqual(probe.getContent()?.body,fourth);
 console.log('PASS revoked previously verified device cannot decrypt post-rotation event even with its old crypto store',nativeRotation?'(SDK automatic)':'(explicit discard)');
}catch(e){console.log('FAIL',e.name,String(e.message).slice(0,180),String(e.stack||'').split('\n').filter(x=>x.includes('strict-devices.mjs')).slice(0,2).join(' '));process.exitCode=1;}
finally{for(const c of clients)c.stopClient();setTimeout(()=>process.exit(process.exitCode||0),1000).unref();}
