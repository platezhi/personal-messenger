// Explicit SAS flow helper for Matrix UI integration. No automatic acceptance,
// confirmation, verification or cross-signing decisions.
import {VerificationPhase} from 'matrix-js-sdk/lib/crypto-api/index.js';
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
async function waitFor(check,label,timeout=60000){
 const end=Date.now()+timeout;
 while(Date.now()<end){const result=await check();if(result)return result;await sleep(150);}
 throw Error(label);
}
function pending(req){
 if(req.phase===VerificationPhase.Cancelled||req.phase===VerificationPhase.Done)throw Error('VerificationEnded');
}
export async function requestDeviceSas(client,userId,deviceId){
 if(userId===client.getUserId()&&deviceId===client.getDeviceId())throw Error('SameDevice');
 const crypto=client.getCrypto();if(!crypto)throw Error('CryptoUnavailable');
 const devices=await crypto.getUserDeviceInfo([userId],true);
 if(!devices.get(userId)?.has(deviceId))throw Error('UnknownDevice');
 return await crypto.requestDeviceVerification(userId,deviceId);
}
export async function acceptDeviceSas(request){pending(request);await request.accept();}
// Call on the initiator after explicit start; on recipient after explicit
// accept. Expose decimal/emoji and wait for human comparisons independently.
export async function beginDeviceSas(client,request,initiator){
 const verifier=initiator
  ? await (async()=>{await waitFor(()=>{pending(request);return request.phase===VerificationPhase.Ready;},'VerificationNotReady');return request.startVerification('m.sas.v1');})()
  : await waitFor(()=>{pending(request);return request.verifier;},'VerificationNotStarted');
 const done=verifier.verify();done.catch(()=>{});
 const callbacks=await waitFor(()=>{pending(request);return verifier.getShowSasCallbacks();},'SasUnavailable');
 let decided=false;
 return {
  sas:{decimal:callbacks.sas.decimal,emoji:callbacks.sas.emoji},
  async confirm(){if(decided)throw Error('VerificationAlreadyDecided');pending(request);decided=true;await callbacks.confirm();},
  mismatch(){if(!decided){decided=true;callbacks.mismatch();}},
  cancel(){if(!decided){decided=true;callbacks.cancel();}},
  async complete(){
   await done;
   const crypto=client.getCrypto();
   return await waitFor(async()=>{
    const status=await crypto.getUserVerificationStatus(request.otherUserId);
    return status.isCrossSigningVerified()&&!status.needsUserApproval;
   },'IdentityNotVerified');
  }
 };
}
