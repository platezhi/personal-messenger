# Matrix 2.0 laboratory — explicit device unlock and recovery

Scope: isolated synthetic demo only, based on v2-lab 3bd6b3c. No change to
production 1.9, live users or servers. Official matrix-js-sdk 45.4.0 (Rust
crypto), Synapse 1.167.1. No custom cryptographic algorithms.

## Entry points

The existing copied Svyaz shell has three explicit login modes:

- **First login:** Matrix account password plus separate user-selected local
  storage phrase (12+ characters, never equal to account password). Creates a
  fresh device and cross-signing identity only if server has no existing
  identity/secret storage. Generates official SDK recovery key and encrypted
  server-side secret storage/backup; displays key only on explicit Show, then
  requires acknowledgement that the user saved it. Removes the field and raw
  application copy on acknowledgement. Closing browser before saving may lose
  that recovery key; no claim of automatic recovery.
- **Unlock this device:** same account and separate storage phrase. Official
  Rust SDK storagePassword unlocks encrypted IndexedDB and checks the saved
  public Ed25519 fingerprint **before HTTP login**. Existing device_id is
  reused on password login; no secret token persists across browser process
  stop. Before setting the new token on MatrixClient, exact server key record
  is queried and public device fingerprint, master identity and signature
  presence must match the saved device. Then SDK strict verification/sync
  checks own device. No new identity/bootstrap/reset on unlock.
- **Recover on new device:** Matrix password, new local storage phrase and
  previously saved recovery key. Official SDK decode and SSSS check; require
  existing master identity and all three stored cross-signing secrets before
  import. Reject wrong/missing recovery, refuse SDK's new-identity upload
  callback even if fallback is attempted; compare old and resulting master.
  Restore actual encrypted key backup. A historic message decrypted from a
  backup may carry GREY/AUTHENTICITY_NOT_GUARANTEED; display unconfirmed trust,
  never the checked lock. Independently verified new messages may show lock.

Web storage holds one record of *public* user/device/fingerprint/master only.
No recovery key, Matrix password, local passphrase, access token or decrypted
history is written by the app to plain localStorage/sessionStorage. The crypto
store is encrypted using SDK storagePassword; do not mistake public metadata
for private keys. Tokens and secrets exist in browser process memory only.
Browser password manager/OS behavior is outside the app's claim. Web Locks
provide single active client per account/origin/profile; if unavailable, fail
closed. Profile button explicitly locks session and clears displayed messages,
draft/open dialog, stops client and releases lock. Page exit closes; stale
pending login results are discarded. If SDK stop fails, hold lock until tab
exit rather than opening a second client into the same store. This is not a
guarantee of hostile-device secure memory erasure.

## Revocation boundary

A user with both the account password and local storage phrase is different
from a stolen/revoked access token. Synapse password login with an old same
device_id can create a bare server device record after revocation. The demo
checks the existing server key record immediately before SDK startup/key
upload; missing or mismatched record is blocked. It does not auto-logout a
saved device on a failed check, because that could revoke a still-valid one.
This is a trusted-homeserver lab gate, not cryptographic proof against a
malicious server; signature authenticity is checked by the SDK when valid
device startup proceeds. A bare record/token may exist server-side after the
password login. Production session authorization and durable revocation need
a reviewed design (e.g. revocable device enrollment independent of account
password, OS-bound session secrets). No promise of absolute recovery or
revocation if password+storage/recovery keys are compromised. Already-decrypted
copies cannot be revoked.

Failed newly created synthetic devices are logged out best-effort; temporary
encrypted local stores may be left behind. No destructive removal of previous
store or account identity is performed. Recovering another device in the same
browser replaces the public pointer after successful confirmation; recovery
does not silently migrate/delete old device storage.

## Reproduction

Fresh disposable isolated directory, pinned requirements from README. Use
setup-strict.sh, prepare-ui.sh ../../public, then run-recovery-ui.sh. Client
ports 18208/18209, federation 18648/18649 and browser 18308/18309. Private test
CA and only loopback; source-only patch never includes generated database,
password files, TLS/private keys, profiles, node_modules or logs.

The real Chromium test exercises actual visible login/recovery controls,
interactive SAS, old encrypted event/backup, full browser process close/open,
wrong local phrase (zero login requests), correct same-device unlock,
concurrent tab rejection, explicit lock and history clear, existing-identity
guard, wrong valid-format recovery key, correct recovery, GREY badge, new
verified messages, and saved revoked-device rejection before key upload.
The test uses synthetic secrets only in runner memory and does not log them.
Actual Matrix login limiter remains enabled (0.003/s, burst 5 in the tested
Synapse default). The runner keeps Bob to five explicit logins and exercises
first-mode existing-account protection on Alice's separate synthetic account.
No automatic retry or disabled rate limits. Old Bob is closed before new-device
recovery; the old client cannot supply keys during restoration.

This is a lab, not production authentication/key custody. Remaining:
independent audit, trusted client delivery/updates, passkey or OS keystore,
safe account/device renewal/recovery ceremony, backup progress/retention,
multi-tab fallback on other browsers, native iPhone/Safari, adversarial
membership races, external federation, calls/push. Existing 1.9 remains
untouched.
