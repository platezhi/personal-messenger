import {test} from 'node:test';
import assert from 'node:assert/strict';
import {webcrypto} from 'node:crypto';
import {newChallenge, sha256, expectedRp, base64url, decodeBase64url, validateClientData, validateAuthenticatorFlags} from '../src/passkeys.js';
if (!globalThis.crypto) globalThis.crypto = webcrypto;

test('challenge is random and 256 bits', () => {
  const a = newChallenge(), b = newChallenge();
  assert.equal(decodeBase64url(a).length, 32);
  assert.notEqual(a,b);
});
test('challenge hashes are deterministic', async () => {
  assert.equal(await sha256('hello'), await sha256('hello'));
  assert.notEqual(await sha256('hello'), await sha256('world'));
});
test('RP uses HTTPS hostname, rejects unsafe origins', () => {
  assert.deepEqual(expectedRp('https://alice.example.workers.dev/'), {origin:'https://alice.example.workers.dev',rpId:'alice.example.workers.dev'});
  assert.throws(() => expectedRp('http://alice.example.workers.dev/'));
  assert.throws(() => expectedRp('https://alice.example.workers.dev:444/'));
});
test('client data requires exact challenge, origin, ceremony', () => {
  const value = base64url(new TextEncoder().encode(JSON.stringify({type:'webauthn.get',challenge:'abc',origin:'https://alice.example.workers.dev'})));
  const options = {challenge:'abc',origin:'https://alice.example.workers.dev',type:'webauthn.get'};
  assert.equal(validateClientData(value,options).challenge,'abc');
  assert.throws(() => validateClientData(value,{...options,challenge:'wrong'}));
  assert.throws(() => validateClientData(value,{...options,origin:'https://evil.example'}));
  assert.throws(() => validateClientData(value,{...options,type:'webauthn.create'}));
  const crossOrigin = base64url(new TextEncoder().encode(JSON.stringify({...options,crossOrigin:true})));
  assert.throws(() => validateClientData(crossOrigin,options));
});
test('authenticator requires user presence and verification', () => {
  const raw = new Uint8Array(37);
  assert.throws(() => validateAuthenticatorFlags(base64url(raw)));
  raw[32] = 1;
  assert.throws(() => validateAuthenticatorFlags(base64url(raw)));
  raw[32] = 5;
  raw[36] = 3;
  assert.equal(validateAuthenticatorFlags(base64url(raw)).signCount,3);
});
test('base64url rejects malformed and non-canonical encodings', () => {
  assert.throws(() => decodeBase64url('a'));
  assert.throws(() => decodeBase64url('%%%'));
});
