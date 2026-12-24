import {generateRegistrationOptions,verifyRegistrationResponse,generateAuthenticationOptions,verifyAuthenticationResponse} from '@simplewebauthn/server';
import {newChallenge,sha256} from './passkeys.js';

const now=()=>Date.now();
const row=(db,sql,...args)=>db.prepare(sql).bind(...args).first();
const run=(db,sql,...args)=>db.prepare(sql).bind(...args).run();
const json=(body,status=200)=>Response.json(body,{status,headers:{'Cache-Control':'no-store','X-Content-Type-Options':'nosniff'}});
const bad=(error,status=400)=>json({error},status);
const rp=(url)=>{if(url.protocol!=='https:')throw Error('HTTPS required');return {rpID:url.hostname,origin:url.origin};};
const b64=(bytes)=>Buffer.from(bytes).toString('base64url');
const from64=(str)=>new Uint8Array(Buffer.from(str,'base64url'));
const clean=async(db)=>{await run(db,'DELETE FROM webauthn_challenges WHERE expires_at<?',now());await run(db,'DELETE FROM auth_sessions WHERE expires_at<?',now());};
const createChallenge=async(db,ceremony,challenge,binding=null)=>{
 await clean(db);
 await run(db,'INSERT INTO webauthn_challenges(challenge_hash,ceremony,session_binding_hash,expires_at,created_at) VALUES(?,?,?,?,?)',await sha256(challenge),ceremony,binding,now()+300000,now());
};
const consumeChallenge=async(db,ceremony,challenge,binding=null)=>{
 const hash=await sha256(challenge);
 const result=await db.prepare('DELETE FROM webauthn_challenges WHERE challenge_hash=? AND ceremony=? AND session_binding_hash IS ? AND expires_at>?').bind(hash,ceremony,binding,now()).run();
 return (result.meta?.changes||0)===1;
};
export async function verifySession(db,token){
 if(typeof token!=='string'||!/^[A-Za-z0-9_-]{43}$/.test(token))return false;
 const s=await row(db,'SELECT token_hash FROM auth_sessions WHERE token_hash=? AND revoked_at IS NULL AND expires_at>?',await sha256(token),now());
 return !!s;
}
export async function passkeyRoute(request,env,url,ownerAuthenticated){
 const db=env.DB, path=url.pathname,{rpID,origin}=rp(url);
 if(request.method!=='POST')return bad('Method not allowed',405);
 let body;try{body=await request.json();if(!body||typeof body!=='object'||Array.isArray(body)||JSON.stringify(body).length>24000)throw Error();}catch{return bad('Invalid request');}
 if(path==='/api/passkey/register-options'){
  if(!ownerAuthenticated)return bad('Owner key required',401);
  const existing=await db.prepare('SELECT credential_id FROM webauthn_credentials WHERE revoked_at IS NULL').all();
  const opts=await generateRegistrationOptions({rpName:'Связь',rpID,userName:'owner',userDisplayName:'Владелец',attestationType:'none',authenticatorSelection:{residentKey:'required',userVerification:'required'},excludeCredentials:existing.results.map(x=>({id:x.credential_id}))});
  await createChallenge(db,'registration',opts.challenge,await sha256(env.OWNER_KEY));
  return json(opts);
 }
 if(path==='/api/passkey/register-verify'){
  if(!ownerAuthenticated)return bad('Owner key required',401);
  const response=body.response,challenge=body.challenge;
  if(typeof challenge!=='string'||!response)return bad('Invalid credential');
  if(!await consumeChallenge(db,'registration',challenge,await sha256(env.OWNER_KEY)))return bad('Expired challenge',401);
  try{
   const result=await verifyRegistrationResponse({response,expectedChallenge:challenge,expectedOrigin:origin,expectedRPID:rpID,requireUserVerification:true});
   if(!result.verified||!result.registrationInfo)return bad('Verification failed',401);
   const {credential}=result.registrationInfo;
   await run(db,'INSERT INTO webauthn_credentials(credential_id,public_key,user_handle,sign_count,transports,label,created_at) VALUES(?,?,?,?,?,?,?)',credential.id,b64(credential.publicKey),'owner',credential.counter,JSON.stringify(credential.transports||[]),'iPhone',now());
   return json({ok:true});
  }catch{return bad('Registration verification failed',401);}
 }
 if(path==='/api/passkey/login-options'){
  const credentials=await db.prepare('SELECT credential_id FROM webauthn_credentials WHERE revoked_at IS NULL').all();
  if(!credentials.results.length)return bad('No passkeys registered',404);
  const opts=await generateAuthenticationOptions({rpID,userVerification:'required',allowCredentials:credentials.results.map(c=>({id:c.credential_id}))});
  await createChallenge(db,'authentication',opts.challenge);
  return json(opts);
 }
 if(path==='/api/passkey/login-verify'){
  const response=body.response,challenge=body.challenge;
  if(typeof challenge!=='string'||!response||typeof response.id!=='string')return bad('Invalid assertion');
  if(!await consumeChallenge(db,'authentication',challenge))return bad('Expired challenge',401);
  const saved=await row(db,'SELECT * FROM webauthn_credentials WHERE credential_id=? AND revoked_at IS NULL',response.id);
  if(!saved)return bad('Unknown passkey',401);
  try{
   const result=await verifyAuthenticationResponse({response,expectedChallenge:challenge,expectedOrigin:origin,expectedRPID:rpID,requireUserVerification:true,credential:{id:saved.credential_id,publicKey:from64(saved.public_key),counter:saved.sign_count,transports:JSON.parse(saved.transports||'[]')}});
   if(!result.verified)return bad('Invalid assertion',401);
   const raw=newChallenge(),hash=await sha256(raw);
   await run(db,'UPDATE webauthn_credentials SET sign_count=?,last_used_at=? WHERE credential_id=?',result.authenticationInfo.newCounter,now(),saved.credential_id);
   await run(db,'INSERT INTO auth_sessions(token_hash,credential_id,created_at,expires_at) VALUES(?,?,?,?)',hash,saved.credential_id,now(),now()+1800000);
   return json({token:raw,expiresIn:1800});
  }catch{return bad('Assertion verification failed',401);}
 }
 if(path==='/api/passkey/logout'){
  const auth=request.headers.get('authorization')?.replace(/^Bearer /,'')||'';
  if(await verifySession(db,auth))await run(db,'UPDATE auth_sessions SET revoked_at=? WHERE token_hash=?',now(),await sha256(auth));
  return json({ok:true});
 }
 return bad('Not found',404);
}
