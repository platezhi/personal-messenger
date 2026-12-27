import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import {createServer} from 'node:http';
import {createHash,randomBytes} from 'node:crypto';
import {fileURLToPath} from 'node:url';
import {dirname,join} from 'node:path';
import {chromium} from 'playwright';
import chromePackage from '@sparticuz/chromium';
import {encryptAttachment,decryptAttachment} from 'matrix-encrypt-attachment';
const ab=b=>b.buffer.slice(b.byteOffset,b.byteOffset+b.byteLength);
const digest=b=>createHash('sha256').update(b).digest('hex');
const root=dirname(fileURLToPath(import.meta.url));
const lib=await fs.readFile(join(root,'node_modules/matrix-encrypt-attachment/lib/browser-encrypt-attachment.js'));
const jpg=await fs.readFile(join(root,'synthetic.jpg'));assert.equal(jpg[0],255);assert.equal(jpg[1],216);
const bin=randomBytes(1024*1024),enc=await encryptAttachment(ab(bin)),cipher=Buffer.from(enc.data);
assert.notEqual(digest(bin),digest(cipher));
const pages=new Map([['/', ['text/html',Buffer.from('<!doctype html><meta charset=utf-8><title>Attachment crypto lab</title><script src="/library.js"></script>')]],['/library.js',['text/javascript',lib]],['/synthetic.jpg',['image/jpeg',jpg]],['/cipher.bin',['application/octet-stream',cipher]]]);
const server=createServer((req,res)=>{
 const entry=req.method==='GET'&&pages.get(req.url);
 if(!entry){res.writeHead(404);res.end();return}
 res.writeHead(200,{'content-type':entry[0],'cache-control':'no-store','content-security-policy':"default-src 'self'; script-src 'self'; connect-src 'self'; img-src blob:; object-src 'none'; base-uri 'none'"});res.end(entry[1])
});
await new Promise(r=>server.listen(0,'127.0.0.1',r));
let browser;
try{
 browser=await chromium.launch({executablePath:process.env.CHROMIUM||await chromePackage.executablePath(),headless:true,args:['--no-sandbox','--disable-dev-shm-usage']});
 const p=await browser.newPage();
 await p.goto('http://127.0.0.1:'+server.address().port);
 const result=await p.evaluate(async()=>{
  const api=window.MatrixEncryptAttachment;
  if(!api?.encryptAttachment||!api?.decryptAttachment)throw Error('Official browser bundle missing');
  const jpeg=await (await fetch('/synthetic.jpg')).arrayBuffer();
  const encrypted=await api.encryptAttachment(jpeg);
  const decrypted=await api.decryptAttachment(encrypted.data,encrypted.info);
  const hash=async v=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',v)),x=>x.toString(16).padStart(2,'0')).join('');
  // The only decoded image is an explicitly generated solid-colour JPEG.
  const url=URL.createObjectURL(new Blob([decrypted],{type:'image/jpeg'}));
  let w,h;
  try{const img=new Image();img.src=url;await img.decode();w=img.naturalWidth;h=img.naturalHeight}finally{URL.revokeObjectURL(url)}
  return {cipher:Array.from(new Uint8Array(encrypted.data)),info:encrypted.info,clearDigest:await hash(decrypted),w,h}
 });
 assert.equal(result.clearDigest,digest(jpg));assert.equal(result.w,48);assert.equal(result.h,32);
 assert.notEqual(digest(Buffer.from(result.cipher)),digest(jpg));
 const nodeClear=Buffer.from(await decryptAttachment(ab(Buffer.from(result.cipher)),result.info));assert.deepEqual(nodeClear,jpg);
 console.log('PASS actual Chromium official WebCrypto encrypt/decrypt synthetic JPEG, image decode, Node library interop');
 const persisted=await p.evaluate(async({info})=>{
  const h=async v=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',v)),x=>x.toString(16).padStart(2,'0')).join('');
  const cipher=await (await fetch('/cipher.bin')).arrayBuffer();
  const dir=await navigator.storage.getDirectory(),handle=await dir.getFileHandle('encrypted-fixture.bin',{create:true});
  const writer=await handle.createWritable();await writer.write(cipher);await writer.close();
  const fromDisk=await (await handle.getFile()).arrayBuffer();
  const clear=await window.MatrixEncryptAttachment.decryptAttachment(fromDisk,info);
  const corrupt=new Uint8Array(fromDisk.slice(0));corrupt[0]^=1;let reject=false;
  try{await window.MatrixEncryptAttachment.decryptAttachment(corrupt.buffer,info)}catch{reject=true}
  const names=[];for await(const [name] of dir.entries())names.push(name);
  await dir.removeEntry('encrypted-fixture.bin');
  const after=[];for await(const [name] of dir.entries())after.push(name);
  return{cipherDigest:await h(fromDisk),clearDigest:await h(clear),bytes:fromDisk.byteLength,reject,names,after}
 },{info:enc.info});
 assert.equal(persisted.bytes,bin.length);assert.equal(persisted.cipherDigest,digest(cipher));assert.equal(persisted.clearDigest,digest(bin));assert(!persisted.names.includes('plaintext'));assert.deepEqual(persisted.names,['encrypted-fixture.bin']);assert.deepEqual(persisted.after,[]);assert(persisted.reject);
 console.log('PASS actual Chromium Node encrypted 1 MiB binary: OPFS only ciphertext persisted and reread, browser decrypt SHA-256 exact; tamper rejected; cache removed');
 console.log('UI-less browser crypto/storage checkpoint only, no mobile or Matrix browser federation tested');
}catch(e){console.log('FAIL browser attachment checkpoint',e.name);process.exitCode=1}
finally{await browser?.close();await new Promise(r=>server.close(r))}
