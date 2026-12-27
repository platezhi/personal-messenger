import assert from 'node:assert/strict';
import * as sdk from 'matrix-js-sdk';
import {CryptoEvent,VerificationPhase} from 'matrix-js-sdk/lib/crypto-api/index.js';
import {logger} from 'matrix-js-sdk/lib/logger.js';
import fs from 'node:fs';
import {randomUUID,randomBytes} from 'node:crypto';
import {enableStrictCrypto,sendVerifiedText,verifiedEvent,requireVerifiedRoom} from './strict-policy.mjs';
import {requestDeviceSas,acceptDeviceSas,beginDeviceSas} from './strict-sas.mjs';
logger.setLevel('error');
const roots=['http://127.0.0.1:18208','http://127.0.0.1:18209','http://127.0.0.1:18210'],dirs=['a','b','c'];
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
try{
 const rec=[{},{},{}],people=await Promise.all(rec.map((key,i)=>login(i,key)));
 await Promise.all(people.map((c,i)=>bootstrap(c,i,rec[i])));
 const [a,b,c]=people;
 const {room_id:r}=await a.createRoom({name:'Strict group',preset:'private_chat',invite:[b.getUserId(),c.getUserId()],power_level_content_override:{invite:100},initial_state:[{type:'m.room.encryption',state_key:'',content:{algorithm:'m.megolm.v1.aes-sha2'}},{type:'m.room.history_visibility',state_key:'',content:{history_visibility:'joined'}}]});
 for(const p of [b,c]){await until(()=>p.getRoom(r)?.getMyMembership()==='invite','invite');await p.joinRoom(r);}
 await until(()=>people.every(p=>p.getRoom(r)?.getJoinedMemberCount()===3),'three joined');
 await assert.rejects(sendVerifiedText(a,r,'must not send '+marker),/UnverifiedIdentity/);
 await verify(a,b);
 await assert.rejects(sendVerifiedText(a,r,'still must not send '+marker),/UnverifiedIdentity/);
 await verify(a,c);await verify(b,c);
 for(const p of people)await requireVerifiedRoom(p,r);
 console.log('PASS all three cross-signed identities mutually verified through actual explicit to-device SAS; partial trust blocked');
 for(const [i,sender] of people.entries()){
  const text='Strict group participant '+i+' '+marker;
  await sendVerifiedText(sender,r,text);
  for(const recv of people.filter(p=>p!==sender)){
   const e=await until(()=>recv.getRoom(r)?.getLiveTimeline().getEvents().find(e=>e.getType()==='m.room.message'&&e.getContent()?.body===text&&!e.isDecryptionFailure()),'verified group event',45000);
   assert(await verifiedEvent(recv,e));assert.equal(e.getWireType(),'m.room.encrypted');
  }
 }
 console.log('PASS actual verified encrypted group messages among independent A/B/C homeservers');
 // Native SDK rotation after the observed membership change, without an app-level
 // forceDiscardSession call. Give the removed client the exact future wire event
 // as a negative cryptographic probe: a mere 403 would prove only authorization.
 const raw=async eventId=>{
  const response=await fetch(a.baseUrl+'/_matrix/client/v3/rooms/'+encodeURIComponent(r)+'/event/'+encodeURIComponent(eventId),{headers:{Authorization:'Bearer '+a.getAccessToken()}});
  assert.equal(response.status,200);const e=await response.json();assert.equal(e.type,'m.room.encrypted');return e;
 };
 const beforeText='before removal '+marker;
 const beforeSent=await sendVerifiedText(a,r,beforeText),beforeWire=await raw(beforeSent.event_id);
 const lookup=(client,text)=>client.getRoom(r)?.getLiveTimeline().getEvents().find(e=>e.getType()==='m.room.message'&&e.getContent()?.body===text&&!e.isDecryptionFailure());
 for(const peer of [b,c])assert(await verifiedEvent(peer,await until(()=>lookup(peer,beforeText),'pre-removal verified message',45000)));
 await a.kick(r,c.getUserId(),'synthetic removal');
 await until(()=>a.getRoom(r)?.getMember(c.getUserId())?.membership==='leave'&&b.getRoom(r)?.getMember(c.getUserId())?.membership==='leave'&&c.getRoom(r)?.getMyMembership()==='leave','leave propagated',45000);
 const afterText='after removal '+marker,afterSent=await sendVerifiedText(a,r,afterText),afterWire=await raw(afterSent.event_id);
 assert.notEqual(beforeWire.content.session_id,afterWire.content.session_id,'outbound group session must rotate');
 assert(await verifiedEvent(b,await until(()=>lookup(b,afterText),'remaining recipient',45000)));
 const old=new sdk.MatrixEvent(beforeWire);await c.decryptEventIfNeeded(old);assert.equal(old.getContent()?.body,beforeText);
 const probe=new sdk.MatrixEvent(afterWire);await c.decryptEventIfNeeded(probe);assert(probe.isDecryptionFailure()||probe.getType()==='m.room.encrypted');
 assert.notEqual(probe.getContent()?.body,afterText);assert(!JSON.stringify(afterWire).includes(afterText));assert(!await verifiedEvent(c,probe));
 console.log('PASS SDK automatic rotation after member removal; remaining member decrypts, removed member with old key cannot');

}catch(e){console.log('FAIL',e.name,String(e.message).slice(0,180),String(e.stack||'').split('\n').filter(x=>x.includes('strict-three')).slice(0,2).join(' '));process.exitCode=1;}
finally{for(const c of clients)c.stopClient();setTimeout(()=>process.exit(process.exitCode||0),1000).unref();}
