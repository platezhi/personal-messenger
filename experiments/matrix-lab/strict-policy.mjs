import {OnlySignedDevicesIsolationMode, EventShieldColour} from 'matrix-js-sdk/lib/crypto-api/index.js';
export function enableStrictCrypto(client){
 const crypto=client.getCrypto();if(!crypto)throw Error('CryptoUnavailable');
 crypto.setDeviceIsolationMode(new OnlySignedDevicesIsolationMode());
}
// Fail closed for unknown / unverified users, including new group members.
// The SDK separately excludes devices that were not cross-signed.
export async function requireVerifiedRoom(client,roomId){
 const crypto=client.getCrypto(),room=client.getRoom(roomId);
 if(!crypto||!room||room.getMyMembership()!=='join'||!await crypto.isEncryptionEnabledInRoom(roomId))throw Error('UnprotectedRoom');
 const own=client.getUserId(),snapshot=async()=>[...new Set((await room.getEncryptionTargetMembers()).map(m=>m.userId))].sort();
 const members=await snapshot(),joined=room.getJoinedMembers().map(m=>m.userId);
 if(!joined.includes(own)||joined.length<2||!members.includes(own))throw Error('MemberUnavailable');
 const self=await crypto.getDeviceVerificationStatus(own,client.getDeviceId());
 if(!self?.signedByOwner||!self.crossSigningVerified||self.blocked)throw Error('UnverifiedOwnDevice');
 for(const uid of members){
  const s=await crypto.getUserVerificationStatus(uid);
  if(!s.isCrossSigningVerified()||s.needsUserApproval)throw Error('UnverifiedIdentity');
 }
 if(JSON.stringify(await snapshot())!==JSON.stringify(members))throw Error('MembershipChanged');
}
export async function sendVerifiedText(client,roomId,body,txnId){
 await requireVerifiedRoom(client,roomId);
 return client.sendTextMessage(roomId,body,txnId);
}
// A clear or inaccessible event never receives the protected verification label.
export async function verifiedEvent(client,event){
 if(event.status!=null||event.getWireType()!=='m.room.encrypted'||event.getType()!=='m.room.message'||event.isDecryptionFailure())return false;
 const crypto=client.getCrypto();if(!crypto)return false;
 const identity=await crypto.getUserVerificationStatus(event.getSender());
 if(!identity.isCrossSigningVerified()||identity.needsUserApproval)return false;
 const info=await crypto.getEncryptionInfoForEvent(event);
 return info?.shieldColour===EventShieldColour.NONE;
}
