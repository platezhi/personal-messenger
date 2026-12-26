# «Связь» 2.0: независимый Linux/SQLite runtime — исследовательский прототип

**Base:** upstream 1.9.193, release commit `fdd0f74887ecac3efaa2e0912a447809c69632b0`. Local source only. No rollout, real D1 export, provider calls, credentials, production traffic or remote account changes. **Not a production installer.**

## 1. What is portable now

The current business logic is already a Web-API Worker module. Keep the existing UI, routes, SQL, message IDs, queue, groups, current handshake and encryption rules. Replace infrastructure, not the data model.

| Current binding | Linux adapter |
|---|---|
| D1 `prepare().bind().first/all/run`, `DB.batch` | Node.js 24 `node:sqlite`, one owner process, one serialized connection, prepared SQL, atomic synchronous batch, normalized BLOBs and D1-shaped results |
| 37 checked-in migration files (highest 0044) | filename+SHA manifest/ledger, one transaction per file, foreign keys, WAL/FULL synchronous, integrity and FK checks; fail if an applied file changes or an unadopted existing database exists |
| Worker `fetch(Request,env,ctx)` | loopback Node HTTP adapter, canonical configured HTTPS origin, strict Host and origin-form request target, fixed bounded body/concurrency; no trusting X-Forwarded-Host or CF IP headers |
| `ASSETS.fetch` | only regular known-name files inside immutable public directory; MIME, Worker security headers retained |
| `waitUntil`, minute cron | tracked background promises and non-overlapping local tick; drain on shutdown |
| outbound global fetch | prototype federation-only explicit allowlist, DNS/IP-pinned HTTPS connector; other provider/push/update/Telegram destinations are denied until reviewed |

`src/worker.js` has just the minimal import/old safePeer replacement to demonstrate policy injection. The default remains the original workers.dev predicate. `src/portable-peer.js` is one-shot process-level configuration for this single-owner prototype; production shared Worker code should make admission an explicit deployment-scoped dependency, not rely on mutable global state or a caller-supplied list.

`linux/serve.mjs` is a local loopback launcher, not an internet-ready service. To try a **fresh synthetic** database, supply your own test key and exact synthetic origin list in the local environment. It does not log the key. Use only a private file/directory, not a production export. Test commands below use isolated temporary databases and do not connect to outside hosts.

The browser still contains workers.dev-only validation in `workerOrigin`, invite parsing, onboarding, group picker and handoff. Custom-domain browser registration is not implemented here. Future UI should parse canonical origins (no IP literals, credentials, unusual ports or arbitrary redirects) and obtain authenticated deployment admission policy; an invitation URL never auto-admits a destination. Existing workers.dev UX is unchanged.

## 2. Peer admission and DNS rebinding

For Linux, allow only an explicit exact canonical HTTPS origin list (including self for identity validation; exclude self from actual egress). No wildcard custom domains, automatic owner invite enrollment, redirects, proxy environment or IP literals. Admission policy is separate from the protocol's authorization. The transport accepts only known federation routes + existing method/credential shape; never forwards the owner key to a peer or permits arbitrary URLs, integrations or user-provided HTTP paths.

For every outbound request: resolve all A/AAAA via trusted resolver, reject an empty/oversized set or any non-global address (private, loopback, link-local, CGNAT, multicast, documentation, mapped IPv6, NAT64/6to4/transition and reserved ranges); choose a validated address, give Node TLS a single pinned lookup result for connection, preserve original Host/SNI, validate certificate chain/name, no agent reuse, verify connected address, timeout and response size cap, no redirect. On a new request resolve and validate again. Add a host firewall/egress policy as a second layer; IP classification cannot prove kernel routes, public management services or a trusted host's behavior. Production DNS policy requires threat-model review of current IANA special-purpose ranges and resolver behavior.

**Cloudflare limitation:** Workers' `global_fetch_strictly_public` and `redirect:"error"` already protect the old path; official docs describe direct IP and private/reserved targets blocked. This is not proof of independent address pinning against all DNS changes. Raw Worker sockets do not support `startTls({expectedServerHostname})` and are not the documented path for HTTP 443. Do not use an IP URL and disable TLS verification, do not expose a generic proxy, do not accept a DNS check followed by unrelated unpinned fetch as equivalent to a pinned connection.

Three compatibility stages:

1. **Linux behind a per-owner compatibility ingress** retaining the existing workers.dev logical origin (or an existing owner-controlled HTTPS domain). Same identity and database, CF peer sees same v1 path and bearer. Ingress must be fixed to the owner's Linux endpoint, authenticated to Linux, no arbitrary forwarding/redirect, strip untrusted proxy headers, preserve configured public origin. This is an ingress compatibility design, not built/deployed here. It still depends on that ingress provider; it is not full Cloudflare independence.
2. **Two upgraded nodes, exact owner-approved HTTPS origins**: portable protocol test demonstrates message/group compatibility in-process. Linux pinning unit tests check connector invariants. Real Cloudflare direct egress must undergo a controlled private-IP/DNS-rebinding/certificate/redirect test and independent review before any arbitrary custom host can be enabled. If strict pinning cannot be achieved within the approved platform, keep CF peers on vetted compatibility ingress or use a separately reviewed fixed authenticated per-owner service binding. No central relay and no paid service assumed/created.
3. **Native Linux↔Linux**: both use independent pinned connectors with explicit owner admission; actual public TLS, router/NAT/firewall and uptime must be tested separately.

The existing pair/member bearer and `from` equality remain enforced. Group invite handoff already authenticates transcript and member-secret hashes. Existing direct invitation acceptance authenticates the bearer but binds the claimed `from` on first acceptance; a stolen invite alone is not proof of recipient domain control. For new arbitrary-domain admission propose a separate reviewed v2 handshake: invitation bound to intended approved origin, one-time short TTL, both nodes stage an identity/transcript with fresh nonces, reciprocal challenge over pinned HTTPS, proof HMAC scoped to exact two origins and invite ID (do not send a permanent bearer to an unverified endpoint), atomic commit and replay-safe finalize. Continue existing legacy flows for approved legacy peers; no crypto protocol changes in this adapter.

## 3. Database transfer and identity (critical)

Do **not** bulk UPDATE peer/origin columns, rotate OWNER_KEY, or migrate an active node while it is sending. Exact origins are part of direct peer authorization, group invite transcripts and active memberships. If URL changes, old peers reject new from; browser IndexedDB E2EE private keys, local encrypted address book, service-worker registration and Web Push subscription are origin-bound and not contained in D1. The OWNER_KEY derives encrypted AI key storage; losing/changing it may make the vault unreadable. Preserve canonical URL, key and browser data for transparent cutover, or use a separately reviewed authenticated address-transfer/reconnect/key-backup flow. Reconnect is not a stealth global identity rewrite.

D1 uses FTS5. Cloudflare's Nov 12, 2026 changelog documents `sqlite3_cli_only` export for virtual tables; the dump format cannot be imported back to D1. Plan distinct rollback state on CF. No live export in this work. Export is sensitive (pair credentials, group credentials, AI key ciphertext and user data); only owner-approved, encrypted storage/transport, mode 0600, no logs/previews or public URL, no untrusted SQL execution.

Acceptance sequence for a real authorized migration:

1. Capture exact release SHA and D1 migration ledger. Freeze writes, inbound, outgoing queues and cron on the old node while retaining an independently recoverable Cloudflare snapshot/bookmark. Do not run both nodes with same identity.
2. Export owner-authorized consistent D1 database using supported FTS-compatible format; verify SHA/size, preserve private backup. Restore into disposable isolated SQLite with extensions and external network disabled. Review export schema against exact migrations; never blindly execute arbitrary third-party SQL. Verify FTS index and rebuild if necessary, `PRAGMA integrity_check`, `foreign_key_check`, counts/hash samples (including BLOB chunks and IDs), read markers, archive flags, group roster/seq/event boundaries, pending/retry queue and crypto/vault key compatibility.
3. **Explicit adoption** of the verified source migration ledger into the Linux ledger is a separate tool/approval step. The prototype refuses an existing DB without its own ledger; it does not infer adoption from table names. After adoption, apply only verified missing additive migrations. Force client sync invalidation via a new sync generation only if necessary; never reset message IDs, E2EE confirmation, unread or retry state.
4. Start isolated staging with providers and external integrations disabled. Verify PWA static assets, owner login, read-only historical search, file checksum, groups, and synthetic handshake/retry. Use same logical public origin only after routing switch. Ensure secure contact still rejects plaintext.
5. Quiesce CF; switch approved ingress once. Confirm only one active writer; verify receipt, queue and FTS. Rollback means stopping Linux first and restoring old CF snapshot; don't re-import incompatible sqlite3_cli_only dump; reconcile any post-cutover writes explicitly to avoid loss. Keep CF snapshot encrypted until acceptance.

For ongoing Linux backups, use SQLite backup API (not copying only the live WAL database file); quiesce/verify, encrypt, rotate copies, test restoration. Node adapter backup/reopen is tested on synthetic messages/media; real D1 import/adoption/rollback is not implemented or verified.

## 4. Evidence, costs and open gaps

Test runtime Node 24.24.0, native SQLite via node:sqlite. Tests create synthetic throwaway databases; no real messages/keys, no provider requests or public deployment.

```sh
node --test linux-test/*.test.mjs
# Optional exact legacy worker path is another local checkout of unmodified 1.9.193:
SVYAZ_LEGACY_WORKER=/absolute/path/to/unmodified/src/worker.js node --test linux-test/runtime.test.mjs
SVYAZ_LEGACY_WORKER=/absolute/path/to/unmodified/src/worker.js node --test test/*.test.js linux-test/*.test.mjs
```

- Real local loopback Node HTTP request path: static UI asset, owner state/login authorization, canonical Host gate, profile, invitations, text messages/retry, Cyrillic FTS, 550KB multipart BLOB, group creation/invite/membership/message; backup/reopen with migrations and contents.
- The opposing "Worker-shaped" nodes use the same application handler and D1-shaped SQLite adapter, connected by mocked in-process fetch, **not hosted Cloudflare or real D1 Workerd**. Optional exact original Worker rejects a custom Linux origin and works with a workers.dev-compatible logical origin. This proves protocol gate compatibility, not public network/TLS.
- DNS rebind/redirect/forbidden IP/Host/SNI checks run with mocked DNS and request transport. No real TLS certificate handshake, public DNS or external route was exercised. Physical browser/phone, push, AI calls, Telegram, E2EE key migration, call media, public-domain onboarding and production workload still require acceptance.
- Existing full test suite remains a regression, not new validation of all Linux D1 edge semantics; compare adapter and native Workerd/D1 on mixed legacy SQL, transaction changes(), limits, and FTS. Stress concurrency, process crash, WAL recovery, backups, disk-full, malformed large requests, rate limits and long media.
- Deployment requires dedicated non-root service account, private data directory, immutable signed release, TLS reverse proxy (public endpoint or tunnel/DDNS), firewall/egress, trusted proxy rate limits, CPU/RAM/disk quotas, restart policy and monitored health; no central server, paid relay, DNS domain or VPS is assumed. A phone with sleeping/offline constraints is not a dependable publicly reachable server. Linux host behind NAT may need public IPv6/port forward or tunnel, separately approved.

## Primary documentation checked

- [Cloudflare global fetch & public/IP restrictions](https://developers.cloudflare.com/workers/runtime-apis/fetch/)
- [Cloudflare compatibility flags](https://developers.cloudflare.com/workers/configuration/compatibility-flags/)
- [Cloudflare TCP sockets and TLS limitations](https://developers.cloudflare.com/workers/runtime-apis/tcp-sockets/)
- [D1 export API and dump format](https://developers.cloudflare.com/api/d1/methods/export/)
- [D1 virtual-table export changelog, 2026-11-12](https://developers.cloudflare.com/changelog/post/2026-11-12-d1-export-virtual-tables/)
- [D1 Time Travel](https://developers.cloudflare.com/d1/reference/time-travel/)
- [Node.js SQLite APIs and backup](https://nodejs.org/api/sqlite.html)

This prototype is independent of rollout and module extraction. Keep its two-line Worker import change isolated; if the shared federation module is extracted first, inject the portable policy at that boundary instead of reintroducing a second safePeer implementation.
