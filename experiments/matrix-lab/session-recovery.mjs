// Local laboratory only. All cryptographic operations are implemented by
// the pinned official Matrix SDK. No token, recovery key or passphrase is
// written to localStorage. A user must explicitly unlock each browser run.
import * as sdk from 'matrix-js-sdk';
import {decodeRecoveryKey} from 'matrix-js-sdk/lib/crypto-api/recovery-key.js';
import {enableStrictCrypto} from './strict-policy.mjs';
const DEVICE_KEY='svyaz-matrix-lab-device-v1:';
const err=code=>Object.assign(new Error(code),{labCode:code});
const deviceIdOk=s=>typeof s==='string'&&/^[A-Za-z0-9._=-]{1,255}$/.test(s);
const validPublic=s=>typeof s==='string'&&/^[A-Za-z0-9+/=_-]{16,128}$/.test(s);
const keyFor=id=>DEVICE_KEY+id;
export function savedDevice(userId,storage=localStorage){
 const raw=storage.getItem(keyFor(userId));if(raw===null)return null;
 let r;try{r=JSON.parse(raw);}catch{throw err('SavedDeviceInvalid');}
 if(!r||Object.keys(r).sort().join(',')!=='deviceId,fingerprint,master,userId,v'||r.v!==1||r.userId!==userId||!deviceIdOk(r.deviceId)||!validPublic(r.fingerprint)||!validPublic(r.master))throw err('SavedDeviceInvalid');
 return r;
}
function saveDevice(record,storage=localStorage){storage.setItem(keyFor(record.userId),JSON.stringify({v:1,userId:record.userId,deviceId:record.deviceId,fingerprint:record.fingerprint,master:record.master}));}
async function accountLock(userId){
 if(!navigator.locks?.request)throw err('StoreLockUnavailable');
 let release,settled=false;
 return await new Promise((resolve,reject)=>{
  navigator.locks.request('svyaz-matrix-lab:'+userId,{mode:'exclusive',ifAvailable:true},async lock=>{
   if(!lock){settled=true;reject(err('DeviceInUse'));return;}
   let unlock;const wait=new Promise(r=>unlock=r);release=()=>{if(unlock){const r=unlock;unlock=null;r();}};
   settled=true;resolve(release);await wait;
  }).catch(()=>{if(!settled)reject(err('StoreLockUnavailable'));else release?.();});
 });
}
async function login(baseUrl,userId,password,deviceId){
 let reply;try{reply=await fetch(baseUrl+'/_matrix/client/v3/login',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({type:'m.login.password',identifier:{type:'m.id.user',user:userId},password,initial_device_display_name:'Svyaz laboratory browser',...(deviceId?{device_id:deviceId}:{})})});}catch{throw err('LoginFailed');}
 if(reply.status===429)throw err('LoginRateLimited');
 if(!reply.ok)throw err('LoginFailed');
 const d=await reply.json();
 if(d.user_id!==userId||!deviceIdOk(d.device_id)||deviceId&&d.device_id!==deviceId||typeof d.access_token!=='string'||!d.access_token)throw err('UnexpectedDevice');
 return d;
}
// Password login can re-create a deleted device ID in Synapse. Before
// attaching its token to the persisted crypto engine or uploading any keys,
// require the server's existing signed key record to match the saved one.
// The trusted lab server may create a bare ID on login; this gate does not
// authenticate a malicious server and does not claim token-only revocation is
// sufficient against a holder of both the account and storage secrets.
async function requireExistingServerDevice(baseUrl,token,record){
 let response;try{response=await fetch(baseUrl+'/_matrix/client/v3/keys/query',{method:'POST',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},body:JSON.stringify({device_keys:{[record.userId]:[record.deviceId]}})});}catch{throw err('DeviceRecordUnavailable');}
 if(!response.ok)throw err('DeviceRecordUnavailable');
 const data=await response.json(),uid=record.userId,id=record.deviceId;
 const device=data.device_keys?.[uid]?.[id],master=data.master_keys?.[uid],self=data.self_signing_keys?.[uid];
 const m=Object.entries(master?.keys||{}),ss=Object.entries(self?.keys||{});
 if(device?.user_id!==uid||device.device_id!==id||device.keys?.['ed25519:'+id]!==record.fingerprint||
 m.length!==1||m[0][1]!==record.master||ss.length!==1||!validPublic(ss[0][1])||
 typeof self.signatures?.[uid]?.[m[0][0]]!=='string'||!self.signatures[uid][m[0][0]]||
 typeof device.signatures?.[uid]?.[ss[0][0]]!=='string'||!device.signatures[uid][ss[0][0]])throw err('SavedDeviceRevoked');
}
async function retireFailedDevice(baseUrl,token){
 if(!token)return;
 // Best effort only for a newly created unsuccessful synthetic device.
 // Never revoke the saved existing device on a failed local unlock.
 try{await fetch(baseUrl+'/_matrix/client/v3/logout',{method:'POST',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},body:'{}'});}catch{}
}
const wait=ms=>new Promise(r=>setTimeout(r,ms));
async function syncReady(client){
 await client.startClient({initialSyncLimit:50});
 for(let i=0;i<300&&!['PREPARED','SYNCING'].includes(client.getSyncState());i++)await wait(150);
 if(!['PREPARED','SYNCING'].includes(client.getSyncState()))throw err('SyncUnavailable');
}
function uia(password,userId){return async make=>{try{return await make(null);}catch(e){if(e.httpStatus!==401||!e.data?.session)throw e;return make({type:'m.login.password',identifier:{type:'m.id.user',user:userId},password,session:e.data.session});}};}
async function currentMaster(client){
 const ks=await client.getCrypto().getUserCrossSigningKeys(client.getUserId());
 const values=Object.values(ks?.master_key?.keys||{});
 return values.length===1&&validPublic(values[0])?values[0]:null;
}
async function ownDeviceVerified(client){
 const crypto=client.getCrypto();
 for(let i=0;i<75;i++){
  const v=await crypto.getDeviceVerificationStatus(client.getUserId(),client.getDeviceId());
  if(v?.signedByOwner&&v.crossSigningVerified&&!v.blocked)return true;
  await wait(150);
 }
 return false;
}
function createClient(baseUrl,userId,deviceId,accessToken,recoveryState){
 return sdk.createClient({baseUrl,userId,deviceId,...(accessToken?{accessToken}:{}),verificationMethods:['m.sas.v1'],cryptoCallbacks:{getSecretStorageKey:async ({keys})=>{
  if(!recoveryState.key)return null;
  const id=await recoveryState.client.secretStorage.getDefaultKeyId();
  return id&&Object.hasOwn(keys,id)?[id,recoveryState.key]:null;
 }}});
}
async function openStore(client,passphrase){
 try{
  await client.initRustCrypto({useIndexedDB:true,cryptoDatabasePrefix:'svyaz-matrix-lab-v2-'+encodeURIComponent(client.getUserId())+'-'+client.getDeviceId(),storagePassword:passphrase});
 }catch{throw err('StoreUnlockFailed');}
 enableStrictCrypto(client);
}
export async function openLabSession({baseUrl,userId,password,storePassphrase,mode,recoveryKey,onSync=()=>{},storage=localStorage}){
 if(baseUrl!==location.origin||location.hostname!=='127.0.0.1'||!['18108','18109','18110','18308','18309','18310','18518','18519'].includes(location.port))throw err('LabOriginRequired');
 if(!['first','unlock','recover'].includes(mode)||typeof userId!=='string'||typeof password!=='string'||!password||
 typeof storePassphrase!=='string'||storePassphrase.length<12||storePassphrase.length>200||storePassphrase===password)throw err('StorePassphraseRequired');
 const record=savedDevice(userId,storage);
 if(mode==='unlock'&&!record)throw err('SavedDeviceMissing');
 if(mode==='first'&&record)throw err('DeviceAlreadySaved');
 let recoveryBytes=null;
 if(mode==='recover'){
  try{recoveryBytes=decodeRecoveryKey(recoveryKey.trim());}catch{throw err('RecoveryKeyInvalid');}
 }
 const release=await accountLock(userId);
 let client=null,newToken=null,recovery={key:recoveryBytes,client:null},generatedKey=null;
 let successful=false;
 let closed=false;
 const close=()=>{
  if(closed)return false;closed=true;let stopped=true;
  try{client?.stopClient();}catch{stopped=false;}
  recovery.key?.fill?.(0);recovery.key=null;generatedKey=null;newToken=null;
  // Fail closed if the crypto backend itself cannot stop: do not admit
  // another client into its store until this page exits and releases locks.
  if(stopped){client=null;release();}
  return stopped;
 };
 try{
  if(mode==='unlock'){
   // Local store + fingerprint are checked before any password/login
   // request. Never generate a fresh identity under the saved device ID.
   client=createClient(baseUrl,userId,record.deviceId,null,recovery);recovery.client=client;
   await openStore(client,storePassphrase);
   if((await client.getCrypto().getOwnDeviceKeys()).ed25519!==record.fingerprint)throw err('StoreIdentityMismatch');
   const data=await login(baseUrl,userId,password,record.deviceId);
   await requireExistingServerDevice(baseUrl,data.access_token,record);
   client.setAccessToken(data.access_token);
  }else{
   const data=await login(baseUrl,userId,password,null);newToken=data.access_token;
   client=createClient(baseUrl,userId,data.device_id,data.access_token,recovery);recovery.client=client;
   await openStore(client,storePassphrase);
  }
  client.on('sync',onSync);
  await syncReady(client);
  const crypto=client.getCrypto();
  const hasIdentity=await crypto.userHasCrossSigningKeys(userId,true);
  const before=await currentMaster(client);
  if(mode==='first'){
   // New identity only; even partial server-side key state fails closed.
   if(hasIdentity||before||await client.secretStorage.hasKey()||await crypto.isCrossSigningReady())throw err('RecoveryRequired');
   const generated=await crypto.createRecoveryKeyFromPassphrase();
   if(typeof generated.encodedPrivateKey!=='string'||!generated.encodedPrivateKey)throw err('RecoveryUnavailable');
   recovery.key=generated.privateKey;
   generatedKey=generated.encodedPrivateKey;
   await crypto.bootstrapSecretStorage({createSecretStorageKey:async()=>generated,setupNewKeyBackup:true});
   await crypto.bootstrapCrossSigning({authUploadDeviceSigningKeys:uia(password,userId)});
   await crypto.bootstrapSecretStorage({createSecretStorageKey:async()=>generated});
  }else if(mode==='recover'){
   // Safeguard against SDK's automatic new-identity fallback. Require an
   // existing identity, authenticated SSSS and all 3 stored signing secrets.
   // The upload callback refuses even an unauthenticated reset request.
   if(!hasIdentity||!before)throw err('NoRecoveryIdentity');
   const info=await client.secretStorage.getKey();
   if(!info||info[1].algorithm!=='m.secret_storage.v1.aes-hmac-sha2'||!await client.secretStorage.checkKey(recovery.key,info[1]))throw err('RecoveryKeyInvalid');
   try{
    if(!await crypto.isSecretStorageReady())throw err('RecoveryUnavailable');
    for(const name of ['m.cross_signing.master','m.cross_signing.self_signing','m.cross_signing.user_signing']){
     if(!await client.secretStorage.get(name))throw err('RecoveryUnavailable');
    }
    await crypto.loadSessionBackupPrivateKeyFromSecretStorage();
   }catch{throw err('RecoveryUnavailable');}
   await crypto.bootstrapCrossSigning({authUploadDeviceSigningKeys:async()=>{throw err('IdentityResetForbidden');}});
   if(await currentMaster(client)!==before)throw err('IdentityResetForbidden');
   await crypto.restoreKeyBackup();
  }else{
   // Existing browser store must already possess the original identity.
   // No recovery, reset or creation of cross-signing keys on unlock.
   if(!hasIdentity||before!==record.master)throw err('StoreIdentityMismatch');
  }
  if(!await crypto.isCrossSigningReady()||!await ownDeviceVerified(client))throw err('DeviceNotVerified');
  const master=await currentMaster(client),fingerprint=(await crypto.getOwnDeviceKeys()).ed25519;
  if(!master||!validPublic(fingerprint))throw err('DeviceNotVerified');
  if(mode==='unlock'&&(master!==record.master||fingerprint!==record.fingerprint))throw err('StoreIdentityMismatch');
  saveDevice({userId,deviceId:client.getDeviceId(),fingerprint,master},storage);
  successful=true;newToken=null;
  return {
   client,mode,
   recoveryNeeded:mode==='first',
   revealRecovery(){return generatedKey;},
   acknowledgeRecovery(){generatedKey=null;recovery.key?.fill?.(0);recovery.key=null;},
   close
  };
 }catch(e){
  if(newToken&&!successful)await retireFailedDevice(baseUrl,newToken);
  close();
  if(e?.labCode)throw e;throw err('SessionFailed');
 }finally{
  // Existing/recovered sessions keep no raw recovery key in application memory.
  if(mode!=='first'||!successful){recovery.key?.fill?.(0);recovery.key=null;}
 }
}
