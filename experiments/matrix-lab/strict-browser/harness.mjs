import * as sdk from 'matrix-js-sdk';
import {CryptoEvent,VerificationPhase} from 'matrix-js-sdk/lib/crypto-api/index.js';
import {logger} from 'matrix-js-sdk/lib/logger.js';
import {enableStrictCrypto,verifiedEvent,sendVerifiedText} from '../strict-policy.mjs';
logger.setLevel('error');
let client=null,req=null,verifier=null,verifying=null,recovery=null;
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
async function until(f,label,timeout=45000){const end=Date.now()+timeout;while(Date.now()<end){const v=await f();if(v)return v;await sleep(150);}throw Error('Timeout: '+label);}
function auth(password,userId){return async make=>{try{return await make(null);}catch(e){if(e.httpStatus!==401||!e.data?.session)throw e;return make({type:'m.login.password',identifier:{type:'m.id.user',user:userId},password,session:e.data.session});}};}
const ui=state=>document.getElementById('status').textContent=state;
window.strictLab={
 async newSession(user,password){const reply=await fetch('/_matrix/client/v3/login',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({type:'m.login.password',identifier:{type:'m.id.user',user},password,initial_device_display_name:'Svyaz browser fixture'})});if(!reply.ok)throw Error('Fixture login failed');const s=await reply.json();return {userId:s.user_id,deviceId:s.device_id,accessToken:s.access_token};},
 async open(session,storageKey){
  if(client)throw Error('Single device crypto store already open');
  if(!Array.isArray(storageKey)||storageKey.length!==32)throw Error('Explicit fixture storage key required');
  const c=sdk.createClient({baseUrl:location.origin,...session,verificationMethods:['m.sas.v1'],cryptoCallbacks:{getSecretStorageKey:async({keys})=>{if(!recovery)return null;return [Object.keys(keys)[0],recovery];}}});
  try{await c.initRustCrypto({useIndexedDB:true,cryptoDatabasePrefix:'svyaz-strict-'+session.deviceId,storageKey:new Uint8Array(storageKey)});enableStrictCrypto(c);client=c;c.on(CryptoEvent.VerificationRequestReceived,r=>{req=r;});await c.startClient({initialSyncLimit:50});await until(()=>['PREPARED','SYNCING'].includes(c.getSyncState()),'browser sync');ui('Secure store ready');return await c.getCrypto().getOwnDeviceKeys().then(k=>k.ed25519);}catch(e){try{c.stopClient();}catch{}client=null;throw e;}
 },
 async bootstrap(password){const c=client.getCrypto(),generated=await c.createRecoveryKeyFromPassphrase();recovery=generated.privateKey;await c.bootstrapSecretStorage({createSecretStorageKey:async()=>generated,setupNewKeyBackup:true});await c.bootstrapCrossSigning({authUploadDeviceSigningKeys:auth(password,client.getUserId())});await c.bootstrapSecretStorage({createSecretStorageKey:async()=>generated});return await c.isCrossSigningReady();},
 async create(peer){const {room_id}=await client.createRoom({name:'Browser fixture',preset:'private_chat',invite:[peer],initial_state:[{type:'m.room.encryption',state_key:'',content:{algorithm:'m.megolm.v1.aes-sha2'}}]});return room_id;},
 async join(room){await until(()=>client.getRoom(room)?.getMyMembership()==='invite','invite');await client.joinRoom(room);await until(()=>client.getRoom(room)?.getMyMembership()==='join','join');},
 async request(peer,room){req=await client.getCrypto().requestVerificationDM(peer,room);},
 async accept(){await until(()=>req,'incoming verification');await req.accept();},
 async start(){await until(()=>req.phase===VerificationPhase.Ready,'ready');verifier=await req.startVerification('m.sas.v1');verifying=verifier.verify();verifying.catch(()=>{});},
 async startReceiver(){verifier=await until(()=>req.verifier,'receiver verification');verifying=verifier.verify();verifying.catch(()=>{});},
 async sas(){return (await until(()=>verifier.getShowSasCallbacks(),'SAS')).sas.decimal;},
 async confirm(){await verifier.getShowSasCallbacks().confirm();},
 async finish(peer){await verifying;await until(async()=> (await client.getCrypto().getUserVerificationStatus(peer)).isCrossSigningVerified(),'identity trust');},
 async send(room,text,id){return await sendVerifiedText(client,room,text,id);},
 async receive(room,text){const e=await until(()=>client.getRoom(room)?.getLiveTimeline().getEvents().find(e=>e.getType()==='m.room.message'&&e.getContent()?.body===text&&!e.isDecryptionFailure()),'decrypted event');return {id:e.getId(),verified:await verifiedEvent(client,e),encrypted:e.getWireType()==='m.room.encrypted'};},
 async stop(){if(client){client.stopClient();client=null;}req=null;verifier=null;verifying=null;recovery=null;ui('Client stopped');}
};
