// WebAuthn support utilities. NOT wired to production routes until assertion verification is complete.
const enc = new TextEncoder();
export const PASSKEY_CHALLENGE_TTL_MS = 5 * 60 * 1000;
export const PASSKEY_SESSION_TTL_MS = 30 * 60 * 1000;

export function base64url(input) {
  const data = input instanceof Uint8Array ? input : new Uint8Array(input);
  let binary = '';
  for (const byte of data) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

export function decodeBase64url(value) {
  if (typeof value !== 'string' || !/^[A-Za-z0-9_-]+$/.test(value) || value.length > 4096) throw Error('Invalid base64url');
  const binary = atob(value.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - value.length % 4) % 4));
  const result = Uint8Array.from(binary, c => c.charCodeAt(0));
  if (base64url(result) !== value) throw Error('Non-canonical base64url');
  return result;
}

export function newChallenge() {
  return base64url(crypto.getRandomValues(new Uint8Array(32)));
}

export async function sha256(value) {
  return base64url(await crypto.subtle.digest('SHA-256', enc.encode(value)));
}

export function expectedRp(requestUrl) {
  const url = new URL(requestUrl);
  if (url.protocol !== 'https:' || url.username || url.password || url.port || url.pathname !== '/' || url.search || url.hash) throw Error('Invalid WebAuthn origin');
  return {origin: url.origin, rpId: url.hostname};
}

export function validateClientData(clientDataJSON, {challenge, origin, type}) {
  const raw = decodeBase64url(clientDataJSON);
  if (raw.byteLength > 8192) throw Error('Client data too large');
  let data;
  try { data = JSON.parse(new TextDecoder('utf-8', {fatal:true}).decode(raw)); } catch { throw Error('Invalid client data'); }
  if (!data || typeof data !== 'object' || Array.isArray(data) || data.type !== type || data.challenge !== challenge || data.origin !== origin || data.crossOrigin === true) throw Error('WebAuthn client data mismatch');
  return data;
}

export function validateAuthenticatorFlags(authenticatorData, {requireUserVerification = true} = {}) {
  const raw = decodeBase64url(authenticatorData);
  if (raw.length < 37) throw Error('Invalid authenticator data');
  const flags = raw[32];
  if (!(flags & 0x01)) throw Error('User presence required');
  if (requireUserVerification && !(flags & 0x04)) throw Error('User verification required');
  return {rpIdHash:raw.slice(0,32),flags,signCount:new DataView(raw.buffer,raw.byteOffset + 33,4).getUint32(0,false)};
}
