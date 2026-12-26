import assert from 'node:assert/strict';
import {createRequire} from 'node:module';const {chromium}=createRequire(import.meta.url)('playwright');
import chromePackage from '@sparticuz/chromium';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {randomBytes,randomUUID} from 'node:crypto';
const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'svyaz-strict-browser-')),contexts=[];
const keys=[Array.from(randomBytes(32)),Array.from(randomBytes(32))];
const users=['a','b'].map(d=>fs.readFileSync(d+'/strict-user','utf8').trim());
const passwords=['a','b'].map(d=>fs.readFileSync(d+'/strict-password','utf8').trim());
const ports=[18308,18309],sessions=[];
async function launch(i){
 const ctx=await chromium.launchPersistentContext(path.join(tmp,String(i)),{executablePath:await chromePackage.executablePath(),headless:true,args:['--no-sandbox','--disable-dev-shm-usage'],viewport:{width:390,height:844}});
 contexts[i]=ctx;const p=ctx.pages()[0]||await ctx.newPage();p.on('response',r=>{if(!r.ok()&&r.url().includes('.wasm'))console.log('CHECKPOINT wasm status',r.status(),new URL(r.url()).pathname.split('/').at(-1));});
 await p.goto('http://127.0.0.1:'+ports[i],{waitUntil:'domcontentloaded'});await p.waitForFunction(()=>!!window.strictLab,{timeout:90000});return p;
}
const call=(p,method,...args)=>p.evaluate(async ({method,args})=>await window.strictLab[method](...args),{method,args});
try{
 let a=await launch(0),b=await launch(1);
 for(const [i,p] of [a,b].entries()){sessions[i]=await call(p,'newSession',users[i],passwords[i]);}
 const [fpA,fpB]=await Promise.all([call(a,'open',sessions[0],keys[0]),call(b,'open',sessions[1],keys[1])]);
 assert(await call(a,'bootstrap',passwords[0]));assert(await call(b,'bootstrap',passwords[1]));
 const room=await call(a,'create',sessions[1].userId);await call(b,'join',room);
 await call(a,'request',sessions[1].userId,room);await call(b,'accept');await call(a,'start');await call(b,'startReceiver');
 const [sa,sb]=await Promise.all([call(a,'sas'),call(b,'sas')]);assert.deepEqual(sa,sb);assert.equal(sa.length,3);
 await Promise.all([call(a,'confirm'),call(b,'confirm')]);await Promise.all([call(a,'finish',sessions[1].userId),call(b,'finish',sessions[0].userId)]);
 console.log('PASS real Chromium cross-signing and interactive SAS verified two devices');
 const message='persistent encrypted '+randomUUID();await call(a,'send',room,message,randomUUID());
 const before=await call(b,'receive',room,message);assert(before.encrypted&&before.verified);
 await call(b,'stop');await b.reload({waitUntil:'domcontentloaded'});await b.waitForFunction(()=>!!window.strictLab,{timeout:90000});
 assert.equal(await call(b,'open',sessions[1],keys[1]),fpB);
 const reload=await call(b,'receive',room,message);assert.deepEqual(reload,before);
 console.log('PASS browser reload same encrypted IndexedDB device fingerprint and old verified event');
 await call(b,'stop');await contexts[1].close();contexts[1]=null;
 b=await launch(1);
 await assert.rejects(call(b,'open',sessions[1],Array.from(randomBytes(32))));
 console.log('PASS wrong local crypto store key rejected after browser process restart');
 assert.equal(await call(b,'open',sessions[1],keys[1]),fpB);
 assert.deepEqual(await call(b,'receive',room,message),before);
 const reply='persistent reply '+randomUUID();await call(b,'send',room,reply,randomUUID());const after=await call(a,'receive',room,reply);assert(after.encrypted&&after.verified);
 console.log('PASS browser process restart, same protected store/key, old decrypt and new verified reply');
}catch(e){console.log('FAIL',e.name,String(e.message).split('\n')[0].slice(0,180));process.exitCode=1;}
finally{for(const c of contexts)if(c)await c.close().catch(()=>{});fs.rmSync(tmp,{recursive:true,force:true});}
