import test from 'node:test';import assert from 'node:assert/strict';import {EventEmitter} from 'node:events';import {Readable} from 'node:stream';
import {canonicalPeer,createPeerPolicy,isGlobalAddress} from '../linux/peer-policy.mjs';
import {resolvePinned,pinnedLookup,createPinnedFetch} from '../linux/pinned-fetch.mjs';
const origin='https://linux.synthetic.example',policy=createPeerPolicy([origin]),good={address:'93.184.216.34',family:4},good6={address:'2606:2800:220:1:248:1893:25c8:1946',family:6};
test('canonical HTTPS origin, exact allowlist, ambiguous URLs and special networks fail closed',()=>{
 assert.equal(canonicalPeer(origin),origin);assert.equal(policy.safe(origin+'/'),origin);
 for(const value of ['http://linux.synthetic.example','https://linux.synthetic.example:443','https://linux.synthetic.example:8443','https://linux.synthetic.example@evil.example','https://linux.synthetic.example.evil.example','https://linux.synthetic.example/abc','https://linux.synthetic.example/?q=1','https://linux.synthetic.example/#x','https://linux.synthetic.example.','https://127.0.0.1','https://2130706433','https://0x7f000001','https://[::1]','https://[::ffff:127.0.0.1]',' https://linux.synthetic.example','https://LINUX.synthetic.example'])assert.equal(policy.safe(value),null,value);
 for(const ip of ['0.0.0.0','10.0.0.8','100.100.100.100','127.0.0.1','169.254.169.254','172.16.1.1','192.0.0.1','192.0.2.1','192.168.1.1','198.18.0.1','198.51.100.1','203.0.113.1','224.0.0.2','240.1.2.3','::','::1','::ffff:127.0.0.1','::ffff:8.8.8.8','64:ff9b::a00:1','fc00::1','fe80::1','2001:db8::1','2001::1','2002:7f00:1::','3fff::1','ff02::1'])assert.equal(isGlobalAddress(ip),false,ip);
 assert.equal(isGlobalAddress(good.address),true);assert.equal(isGlobalAddress(good6.address),true);
});
test('DNS all-address validation, exact socket lookup pins first checked public endpoint',async()=>{
 let calls=0;const resolver=async(host,options)=>{calls++;assert.equal(host,'linux.synthetic.example.');assert.equal(options.all,true);return [good,good6];};
 const pin=await resolvePinned('linux.synthetic.example',resolver);assert.deepEqual(pin,good);assert.equal(calls,1);
 const p=pinnedLookup('linux.synthetic.example',pin);await new Promise((resolve,reject)=>p('linux.synthetic.example',{all:true},(err,list)=>{if(err)return reject(err);assert.deepEqual(list,[good]);resolve();}));
 await new Promise(resolve=>p('wrong.synthetic.example',{},err=>{assert.ok(err);resolve();}));assert.equal(calls,1);
 for(const bad of [[good,{address:'127.0.0.1',family:4}],[good6,{address:'::ffff:10.0.0.1',family:6}],[],[{address:'8.8.8.8',family:6}]])await assert.rejects(resolvePinned('linux.synthetic.example',async()=>bad));
});
test('pinned transport retains TLS SNI/cert validation, denies redirect and unapproved paths; no real network',async()=>{
 let connects=0,resolveCalls=0,redirect=false;
 function mockRequest(options,callback){connects++;assert.equal(options.hostname,'linux.synthetic.example');assert.equal(options.servername,'linux.synthetic.example');assert.equal(options.rejectUnauthorized,true);assert.equal(options.agent,false);assert.equal(options.autoSelectFamily,false);assert.equal(options.headers.host,'linux.synthetic.example');assert.equal(options.headers.cookie,undefined);assert.equal(options.headers['proxy-authorization'],undefined);
 const req=new EventEmitter();req.destroy=()=>{};req.end=body=>{assert.ok(body.length);options.lookup(options.hostname,{},(err,address,family)=>{assert.equal(err,null);assert.equal(address,good.address);assert.equal(family,4);});const response=Readable.from([Buffer.from('{"ok":true}')]);response.statusCode=redirect?302:200;response.headers={'content-type':'application/json',location:'https://127.0.0.1/'};callback(response);};return req;}
 const fetch=createPinnedFetch(policy,{resolve:async()=>{resolveCalls++;return resolveCalls===1?[good]:[{address:'127.0.0.1',family:4}];},request:mockRequest});
 const init={method:'POST',headers:{authorization:'Bearer '+'a'.repeat(64),'content-type':'application/json',cookie:'forbidden','proxy-authorization':'forbidden'},body:'{}'};
 assert.equal((await (await fetch(origin+'/federation/message',init)).json()).ok,true);assert.equal(resolveCalls,1);assert.equal(connects,1);
 // A subsequent request resolves again and fails before opening a socket.
 await assert.rejects(fetch(origin+'/federation/message',init),/not globally/);assert.equal(connects,1);
 for(const url of [origin+'/api/state',origin+'/federation/unknown',origin+'/federation/message?x=1','https://other.synthetic.example/federation/message','https://127.0.0.1/federation/message'])await assert.rejects(fetch(url,init),/denied/);
 redirect=true;const f=createPinnedFetch(policy,{resolve:async()=>[good],request:mockRequest});await assert.rejects(f(origin+'/federation/message',init),/Redirect denied/);
});
