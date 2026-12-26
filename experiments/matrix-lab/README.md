# Matrix transport experiment — «Связь» 2.0

**Local research only. Do not deploy these files.** Existing Svyaz servers, databases,
keys, updater, production PWA, calling, channels and version remain untouched.

## What was tested on 27 December 2026

- Synapse 1.167.1, official matrix-js-sdk 45.4.0, private CA with certificate verification;
  three separate loopback homeservers, separate databases, no public Matrix peers.
- Two-way text, invitation/join and encrypted messages. Independently compared test
  device fingerprints before marking them verified. Both homeserver event APIs
  contained encrypted payloads; the test markers were absent in encrypted room storage.
- Three separate servers A/B/C: group creator A stopped; B→C encrypted message was
  delivered; A restarted, synchronised and decrypted the missed message.
- A scripted agent account participated as a normal group member; no AI API was
  called. A real agent would need explicit membership consent; @mention alone
  does not restrict what a joined agent can decrypt. Do not add an agent invisibly.
- Copy of existing Svyaz HTML and CSS, official browser SDK and encrypted IndexedDB
  with an ephemeral laboratory storage key: real Chromium browser contexts created
  a private encrypted room, accepted an invitation and exchanged text both ways.
  The production application and browser identity/recovery were NOT migrated.

## Reproduce locally

Use a new disposable directory. No real accounts or keys. Ports 18008–18010 and
18448–18450 must be free; the optional UI uses 18108–18109.
Linux x86_64, Python 3.12, Node 24, OpenSSL. Dependencies are downloaded separately
during preparation. Only synthetic loopback traffic is used in the experiment.
Do not use SQLite as a Synapse production database.

```sh
python3 -m venv .venv
.venv/bin/python -m pip install --only-binary=:all: -r requirements.txt
npm ci --ignore-scripts
./setup-local.sh
./run-three.sh
./prepare-ui.sh ../../public
./run-ui.sh
```

Configuration is generated locally with randomly created synthetic secrets and a
short-lived private TLS CA. All listener binds are localhost. Public federation,
registration, URL previews, public key servers and reporting are disabled/restricted.
The IP blocklist permits only the loopback IPv4 address for outbound requests.
No credentials, TLS keys, generated databases, screenshots or logs should be committed.
These scripts deliberately stop and restart a synthetic local process; do not run them
against a real server or use production ports.

## Next gates (before considering migration)

1. Verify browser session persistence and encrypted key storage with a properly managed
   key, recovery on a fresh device, same-device reload, logout and revoke.
2. Strict device isolation: a manual fingerprint match alone does not configure
   a policy to refuse untrusted devices. Test unknown/replaced/revoked devices,
   cross-signing, key backup, and group membership changes. No automatic downgrade.
3. Implement a real transport adapter to the existing UI, preserve message history
   and native IDs, correct receipt semantics (homeserver ACK is not read/delivered).
   Existing personal channels and API receiver can remain local initially.
4. MatrixRTC/TURN and push have separate operational requirements; test iPhone and
   Android, server availability, quotas and costs. No claim that Matrix can run
   production-ready for free on the existing Workers/D1 stack.

Sources: https://matrix.org/docs/matrix-concepts/rooms_and_events/ ,
https://github.com/matrix-org/matrix-js-sdk ,
https://element-hq.github.io/synapse/latest/usage/configuration/config_documentation.html ,
https://matrix.org/ecosystem/servers/ , https://matrix.org/blog/2026/01/28/matrix-on-cloudflare-workers/
