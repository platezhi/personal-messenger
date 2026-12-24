# Passkeys implementation plan (not yet enabled)

Status: storage-only scaffolding. The migration does **not** enable Face ID, create sessions, or alter existing authentication.

## Trust boundaries
- OWNER_KEY is a recovery/bootstrap secret. Never send it to a peer, persist it in a client-side store, or expose it in logs.
- A passkey authenticates a human owner to their own Worker. It is not a federation credential.
- A passkey private key stays in the authenticator. The Worker stores only credential ID, public key, counters, and revocation metadata.
- RP ID is the exact hostname of the deployed Worker. Registration/authentication origin must equal the request's expected HTTPS origin. Changing Worker hostname requires new credentials.
- Require WebAuthn user verification; system may use biometric or device PIN.

## Planned flow
1. Authenticate with OWNER_KEY once and request a short-lived, single-use registration challenge bound to that authenticated context.
2. Browser invokes navigator.credentials.create with resident/discoverable passkey and userVerification=required.
3. Server validates clientDataJSON, challenge, type, origin, RP ID hash, authenticator data, attestation format, and user verification using a vetted WebAuthn library. Persist verified public key and credential ID only.
4. For login, server issues an unguessable, expiring, single-use challenge. Browser invokes navigator.credentials.get.
5. Server verifies the signed assertion, challenge, origin, RP ID, UV and signature; updates sign counter safely. Then issues a random opaque session token, storing only its hash.
6. Session TTL, revocation, logout, passkey removal, and recovery must be supported. Keep owner-only APIs distinct from federation endpoints.
7. Replace client localStorage svyaz-key only after all owner API calls support session auth and migration is tested. Do not silently invalidate existing users.

## Test gates
- Registration and login happy paths with two credentials.
- Wrong origin, wrong RP ID, missing UV, wrong signature, expired/replayed challenge, counter regression.
- Expired/revoked session, session isolation and recovery.
- Existing federation, messaging, uploads, push and AI API compatibility.
- Actual Safari iOS home-screen passkey flow.

## Security caveats
No claim of Face ID support until server-side validation, client UI, and integration tests are complete. The schema is a prerequisite only.
