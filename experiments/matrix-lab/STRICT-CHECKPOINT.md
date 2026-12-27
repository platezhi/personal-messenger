# Связь Matrix 2.0: strict identity, recovery and browser restart checkpoint

Independent laboratory work based on exact v2-lab
94d6f727bf7f3a3d37112e20e205fc933f536547. No modification of v1.9,
production, external homeservers, live contacts, paid APIs or release branch.
All accounts, rooms, device keys and passwords are synthetic, newly generated.
Synapse 1.167.1, matrix-js-sdk 45.4.0, Playwright 1.62.1, bundled Chromium
package 158.0.1. Bind loopback only. The private lab CA is not an Internet PKI.

## Reproduce

In a fresh isolated checkout of this candidate, follow the existing README
for the pinned Python/Node dependencies. This checkpoint can use an existing
public dependency installation but must never copy existing account data.
Run:

    ./setup-strict.sh
    ./run-strict.sh
    ./run-strict-three.sh
    ./run-strict-browser.sh

Each run creates fresh synthetic non-admin accounts. Setup refuses existing
a/b/c/tls state; the runner can reuse its own test HS and creates new users.
Dedicated client ports 18208/18209/18210, federation TLS 18648/18649/18650,
browser Vite 18308/18309. No parent/demo ports. Private test CA validates TLS,
client loopback HTTP. Registration disabled outside the trusted setup helper,
external federation/IP destinations disabled. The browser fixture restricts
Vite filesystem serving to public SDK dependencies and harness files.
Never stage a/b/c, tls, DB, config/passwords, generated logs, dependency
symlinks, profiles or keys. Only the named source files belong in the candidate.

## Real results

- strict-devices.mjs: two independent HS, cross-signing and encrypted server
  secret storage, actual interactive SAS (match decimal before confirm).
  Unverified user blocked before send. Verified text decrypts on recipient and
  both HS raw event APIs expose only ciphertext.
- New unsigned device of the same Bob account is discovered, receives raw
  encrypted event but fails decryption; verified Bob continues. Strict event
  badge is false on unavailable/unsigned events. Wrong recovery key rejected.
- Correct recovery key via SDK SSSS loads session backup private key,
  restoreKeyBackup imports actual prior encrypted room keys, decrypts old
  history. **Backup-imported event in observed run has GREY shield / reason
  AUTHENTICITY_NOT_GUARANTEED; do not label it verified.** A freshly recovered
  cross-signed device decrypts new verified events. No public plaintext/key
  export, no automatic key reset.
- Revocation: unsigned device removed, access token returns 401. Previously
  verified recovery device then revoked, token 401 and absent from SDK device
  list; forceDiscardSession gives new outbound Megolm session. Handed actual
  post-revoke ciphertext to still-live old crypto store in a synthetic negative
  test: old event decrypts, new fails. This tests more than auth rejection;
  rotation is explicitly invoked. Existing plaintext/keys cannot be revoked.
- strict-three-trust.mjs: three independent HS, all 3 accounts cross-sign;
  actual to-device SAS A↔B, A↔C, B↔C. Initial and partial trust sends blocked.
  Every participant sends an encrypted event verified by the other two.
  Strict private room invites admin-only, history joined.
- test-strict-browser.mjs: two real persistent Chromium profiles, interactive
  SAS and E2EE; page reload same Ed25519 device fingerprint and prior verified
  event; close browser process, reopen same profile; incorrect IndexedDB
  32-byte storage key fails; correct original key unlocks the same fingerprint
  and old verified event, new verified reply succeeds. Profiles deleted after
  test. Synthetic access token and storage key retained only in the external
  Playwright harness memory and provided explicitly on reopening. This proves
  encrypted IndexedDB persistence, NOT production secure session/key escrow,
  passkey/OS keychain UX or browser unattended login. Browser UI harness is not
  the original Svyaz screen/production client.

## Small integration API (no visual changes needed)

strict-policy.mjs:
- enableStrictCrypto(client) sets SDK OnlySignedDevicesIsolationMode after
  initRustCrypto. Use exact SDK crypto-api module, not the deprecated legacy
  global flag. A signed device is not enough: user identity also verified.
- requireVerifiedRoom(client,roomId) requires encrypted joined room, two+
  joined members, own device signed and cross-verified, all SDK encryption
  target members (including invitees when history policy allows) cross-verified
  and stable target snapshot. This is a preflight, not an atomic guarantee
  against arbitrary concurrent group membership changes; keep private invite
  policy, restrict invitation power, enforce explicit member consent.
- sendVerifiedText(client,roomId,body,txnId) invokes preflight then SDK send;
  failed preflight leaves composer/draft unchanged.
- verifiedEvent(client,event) only true when a settled actual encrypted
  message decrypted and identity is verified with SDK shield NONE. Render
  pending/plaintext/undecryptable/authenticity warning separately. Don't call
  an SDK shield GREY verified even if historical plaintext is recoverable.

strict-sas.mjs:
- On explicitly tapped Verify, list actual devices via
  crypto.getUserDeviceInfo([peerUserId],true), select expected device. Call
  requestDeviceSas(client,peerUserId,deviceId), not setDeviceVerified.
- Listen CryptoEvent.VerificationRequestReceived (official crypto-api import).
  Check otherUserId/deviceId against selected room, offer accept/refuse.
  On recipient's explicit Accept call acceptDeviceSas(req).
- beginDeviceSas(client,req,true on initiator/false on receiver) yields
  {sas:{decimal,emoji}, confirm(), mismatch(), cancel(), complete()}. Show
  decimal or emoji; require two humans to compare across separate UI views.
  Confirm separately, never auto-match in product. Await complete() to show
  proof. In the lab only, fixture automation compares actual output then
  confirms both. On mismatch/cancel, keep send blocked.
- For 3-member room repeat pairwise A↔B, A↔C, B↔C (or verify each identity
  along its trusted device cross-signing chain; do not equate self-signed with
  owner-verified). Tested actual to-device SAS, no private DM verification
  event placed in a group.

Cross-signing and secret storage setup is exercised in strict-browser/harness.mjs
and strict-devices.mjs. Initialize MatrixClient with cryptoCallbacks
getSecretStorageKey; bootstrapSecretStorage with generated random recovery key
and setupNewKeyBackup:true, then bootstrapCrossSigning with UIAA callback,
then ensure SSSS includes new keys. Production must prompt to save/unlock
recovery key, prevent reset of existing identity, and ask for login password
only when UIAA demands it. Browser token/store key should be unlocked by an
independently reviewed secure session design; current demo must not promise
automatic secure restoration.

## Scope limits and next step

No outside federation, Matrix server implementation audit, compromise/FS
guarantee, adversarial membership race proof, iPhone/Safari, calls or push.
Megolm partial forward secrecy; a member's already-decrypted history cannot
be removed. Revocation used explicit sender-side session discard; verify
automatic rotation on real membership changes separately. Only test-generated
keys/data. Backup and persistent crypto tests do not imply agreement with
arbitrary homeserver/SDK versions.

Next: integrate strict user-visible SAS/authenticity states in the copied Svyaz
UI with new account bootstrap and a clearly labeled recovery flow; preserve
normal UI and drafts on failed verification. Test invite/remove race, strict
agent permission and key rotation in group with no paid API; separately
design device session/key unlock before production/iPhone acceptance. Legacy
1.9 servers/history remain untouched.

## Automatic SDK rotation checkpoint — 27 December 2026

The device test now has a separate native mode, in which the application **never**
calls `forceDiscardSession`:

```sh
# Fresh disposable lab; setup-strict.sh has already run.
SVYAZ_NATIVE_ROTATION=1 ./run-strict.sh
./run-strict-three.sh
```

The three-server runner additionally removes an already verified member. With
real synced membership state on A, B and C, A's next protected message changes
its wire Megolm session ID; B decrypts and verifies it. The removed C still
decrypts a synthetic copy of the old message, but even when explicitly given
the new ciphertext and retaining its old local crypto state, it cannot decrypt it.
The two-server native mode exercises the equivalent negative probe after
revocation of a previously verified device; the account's other verified device
continues to receive. Recovery from backup is separately gated by the SDK shield
(`GREY` cannot receive a verified badge), including a wrong-key rejection.
These are synthetic local tests using the pinned SDK and Synapse versions above;
the prior explicit-discard mode remains a diagnostic baseline.

This tests **after** the sender observes the change through federation/sync and
the device query resolves. It does not establish a globally instantaneous
revocation boundary, atomic membership preflight versus actual key sharing, loss
of a previously shared key, erasure of existing messages, or behavior with a
malicious server, partitioned sender, gappy history, or all device types. A sender
can still have stale membership/device state before it sees a remote change.
Do not add application-layer key generation or force rotation for every message
as a replacement for the official SDK. See the SDK
[crypto API](https://matrix-org.github.io/matrix-js-sdk/interfaces/crypto-api.CryptoApi.html)
(`forceDiscardSession` is documented as a diagnostic-only operation) and
[device isolation](https://matrix-org.github.io/matrix-js-sdk/classes/crypto-api.OnlySignedDevicesIsolationMode.html).
Production acceptance still needs independent review and real-device tests.
