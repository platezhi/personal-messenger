import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createCipheriv,hkdfSync} from 'node:crypto';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync,readdirSync} from 'node:fs';
import worker,{encryptPush} from '../src/worker.js';

const owner='o'.repeat(32),cid='a'.repeat(32),peer='https://peer.vault.workers.dev';
const id=n=>n.toString(16).padStart(32,'0');
const messagesOut={output:[{type:'message',content:[{type:'output_text',text:'stub answer'}]}]};
const providers={
 gpt:{prefix:'sk-',min:19,max:298,model:'gpt-6-luna',url:'https://api.openai.com/v1/responses',header:'authorization',bearer:true,reply:messagesOut},
 grok:{prefix:'xai-',min:16,max:350,model:'grok-4.7',url:'https://api.grok.com/v1/responses',header:'authorization',bearer:true,reply:messagesOut},
 claude:{prefix:'sk-ant-',min:16,max:350,model:'claude-haiku-5-5',url:'https://api.anthropic.com/v1/messages',header:'x-api-key',reply:{content:[{type:'text',text:'stub answer'}]}},
 gemini:{prefix:'fixture-',min:16,max:350,model:'gemini-helium',url:'https://generativelanguage.googleapis.com/v1beta/interactions',header:'x-goog-api-key',reply:{steps:[{type:'model_output',content:[{type:'text',text:'stub answer'}]}]}},
 deepseek:{prefix:'sk-',min:16,max:350,model:'deepseek-flash',url:'https://api.deepseek.com/chat/completions',header:'authorization',bearer:true,reply:{choices:[{message:{content:'stub answer'}}]}}
};
const fakeKey=(p,n)=>providers[p].prefix+'0'.repeat(n-providers[p].prefix.length);
const body=async(r,status=200)=>{assert.equal(r.status,status,await r.clone().text());return r.json();};
const table=p=>p==='gpt'?'gpt_config':'agent_configs';
const filter=p=>p==='gpt'?'id=1':'provider=?';
const args=p=>p==='gpt'?[]:[p];
function fixture(t){
 const local=new DatabaseSync(':memory:');t.after(()=>local.close());
 const dir=new URL('../migrations/',import.meta.url);
 for(const name of readdirSync(dir).filter(x=>x.endsWith('.sql')).sort())local.exec(readFileSync(new URL(name,dir),'utf8'));
 local.prepare('INSERT INTO contacts(id,secret,peer,name,created) VALUES (?,?,?,?,?)').run(cid,'b'.repeat(64),peer,'Peer',1);
 const DB={prepare(q){const stmt=local.prepare(q);return {bind(...args){return {first:async()=>stmt.get(...args),all:async()=>({results:stmt.all(...args)}),run:async()=>stmt.run(...args)};}}},batch:async statements=>Promise.all(statements.map(s=>s.run()))};
 const env={OWNER_KEY:owner,DB};
 const call=(path,data=undefined)=>worker.fetch(new Request('https://self.vault.workers.dev'+path,{method:data===undefined?'GET':'POST',headers:{authorization:'Bearer '+owner,'content-type':'application/json'},body:data===undefined?undefined:JSON.stringify(data)}),env);
 const config=(p,secret)=>call(p==='gpt'?'/api/gpt-config':'/api/agent-config',{...(p==='gpt'?{}:{provider:p}),model:providers[p].model,instructions:'test',limit:10,key:secret});
 const get=p=>call(p==='gpt'?'/api/gpt-config':'/api/agent-config?provider='+p);
 const ask=(p,n=1)=>call(p==='gpt'?'/api/gpt':'/api/agent',{...(p==='gpt'?{}:{provider:p}),contact:cid,id:id(n),prompt:'local stub only'});
 const vault=p=>local.prepare('SELECT key_salt,key_iv,key_cipher FROM '+table(p)+' WHERE '+filter(p)).get(...args(p));
 const replaceVault=(p,v)=>local.prepare('UPDATE '+table(p)+' SET key_salt=?,key_iv=?,key_cipher=? WHERE '+filter(p)).run(v.key_salt,v.key_iv,v.key_cipher,...args(p));
 return {config,get,ask,call,vault,replaceVault};
}
function stubNetwork(t,expected){
 const original=globalThis.fetch,calls=[];
 globalThis.fetch=async(url,init)=>{
  const p=Object.keys(expected).find(p=>providers[p].url===String(url));
  assert.ok(p,'External request must match a synthetic provider: '+url);
  const info=providers[p],headers=new Headers(init.headers);
  assert.equal(headers.get(info.header),(info.bearer?'Bearer ':'')+expected[p]);
  assert.equal(JSON.parse(init.body).model,info.model);
  calls.push(p);return Response.json(info.reply);
 };
 t.after(()=>{globalThis.fetch=original;});return calls;
}
// Independent implementation of the previous v1 encrypted key format. No migration or reseal required.
function legacyVault(secret,password=owner){
 const salt=Buffer.alloc(16,8),iv=Buffer.alloc(12,4);
 const k=Buffer.from(hkdfSync('sha256',Buffer.from(password),salt,Buffer.from('svyaz-agent-key-v1'),32));
 const cipher=createCipheriv('aes-256-gcm',k,iv);
 const encrypted=Buffer.concat([cipher.update(secret,'utf8'),cipher.final(),cipher.getAuthTag()]);
 return {key_salt:salt.toString('base64url'),key_iv:iv.toString('base64url'),key_cipher:encrypted.toString('base64url')};
}

test('P2 vault: maximum accepted key round-trips through all five real worker routes',async t=>{
 const f=fixture(t),expected=Object.fromEntries(Object.keys(providers).map(p=>[p,fakeKey(p,providers[p].max)]));
 const calls=stubNetwork(t,expected);
 for(const [p,secret] of Object.entries(expected)){
  const saved=await body(await f.config(p,secret));
  assert.equal(saved.configured,true);
  assert.equal(JSON.stringify(saved).includes(secret),false);
  assert.equal(JSON.stringify(await body(await f.get(p))).includes(secret),false);
  const sealed=f.vault(p);
  assert.notEqual(sealed.key_cipher,secret);assert.equal(sealed.key_cipher.length,Math.ceil((secret.length+16)*4/3));
  assert.equal((await body(await f.ask(p))).answer,'stub answer');
 }
 assert.deepEqual(calls,Object.keys(providers));
});

test('P2 vault: previously stored 223-character GPT key can be used without re-entering it',async t=>{
 const f=fixture(t),secret=fakeKey('gpt',223),calls=stubNetwork(t,{gpt:secret});
 await body(await f.config('gpt',fakeKey('gpt',19)));const old=legacyVault(secret);
 assert.ok(old.key_cipher.length>256);f.replaceVault('gpt',old);
 assert.equal((await body(await f.get('gpt'))).configured,true);
 assert.equal((await body(await f.ask('gpt'))).answer,'stub answer');
 assert.deepEqual({...f.vault('gpt')},old);assert.deepEqual(calls,['gpt']);
});

test('P2 vault: minimum-size keys encrypted by v1 implementation remain compatible',async t=>{
 const f=fixture(t),expected=Object.fromEntries(Object.keys(providers).map(p=>[p,fakeKey(p,providers[p].min)]));
 const calls=stubNetwork(t,expected);
 for(const [p,secret] of Object.entries(expected)){
  await body(await f.config(p,secret));
  const old=legacyVault(secret);f.replaceVault(p,old);
  assert.equal((await body(await f.ask(p))).answer,'stub answer');
  assert.deepEqual({...f.vault(p)},old);
 }
 assert.deepEqual(calls,Object.keys(providers));
});

test('P2 vault: oversized and invalid configuration keys do not replace previously saved valid keys',async t=>{
 const f=fixture(t),expected=Object.fromEntries(Object.keys(providers).map(p=>[p,fakeKey(p,providers[p].max)]));
 const calls=stubNetwork(t,expected);
 for(const [p,secret] of Object.entries(expected)){
  await body(await f.config(p,secret));const before=f.vault(p);
  await body(await f.config(p,secret+'0'),400);
  await body(await f.config(p,secret.slice(0,-1)+'!'),400);
  assert.deepEqual(f.vault(p),before);
  assert.equal((await body(await f.ask(p))).answer,'stub answer');
 }
 assert.deepEqual(calls,Object.keys(providers));
});

test('P2 vault: malformed, oversized or unauthentic fields fail closed with no provider call',async t=>{
 const f=fixture(t),expected={gpt:fakeKey('gpt',223),claude:fakeKey('claude',350)},calls=stubNetwork(t,expected);
 for(const [p,secret] of Object.entries(expected)){
  await body(await f.config(p,secret));const before=f.vault(p);
  const tampered=Buffer.from(before.key_cipher,'base64url');tampered[0]^=1;
  // Flip only unused trailing base64 bits (same decoded salt, noncanonical representation).
  const alphabet='ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789_-';
  const noncanonicalSalt=before.key_salt.slice(0,-1)+alphabet[alphabet.indexOf(before.key_salt.at(-1))^1];
  assert.deepEqual(Buffer.from(noncanonicalSalt,'base64url'),Buffer.from(before.key_salt,'base64url'));
  const corrupt=[
   {...before,key_salt:Buffer.alloc(15).toString('base64url')},
   {...before,key_salt:noncanonicalSalt},
   {...before,key_iv:Buffer.alloc(13).toString('base64url')},
   {...before,key_cipher:before.key_cipher+'='},
   {...before,key_cipher:Buffer.alloc(31).toString('base64url')},
   {...before,key_cipher:Buffer.alloc(367).toString('base64url')},
   {...before,key_cipher:tampered.toString('base64url')},
   legacyVault(secret,'not-the-owner'),
   legacyVault('invalid!credential')
  ];
  for(const v of corrupt){
   f.replaceVault(p,v);
   const error=await body(await f.ask(p),409);
   assert.match(error.error,/Ключ недоступен/);
   assert.equal(calls.includes(p),false);
  }
  f.replaceVault(p,before);
  assert.equal((await body(await f.ask(p))).answer,'stub answer');
 }
 assert.deepEqual(calls,Object.keys(expected));
});

test('P2 vault: larger vault allowance does not widen push or federation key validation',async t=>{
 const f=fixture(t),calls=stubNetwork(t,{});
 const kp=await crypto.subtle.generateKey({name:'ECDH',namedCurve:'P-256'},true,['deriveBits']);
 const publicKey=Buffer.from(await crypto.subtle.exportKey('raw',kp.publicKey)).toString('base64url');
 await assert.rejects(encryptPush({p256dh:publicKey,auth:'A'.repeat(488)},{count:1}),/bad key/);
 await body(await f.call('/api/e2ee-announce',{contact:cid,publicKey:'A'.repeat(488)}),400);
 assert.deepEqual(calls,[]);
});
