# Lightweight sync and adaptive polling (local MVP, not a release)

Integrated base public 1.9.7 (c73d992f63f63d30fcee603027009543ade0b5b7). Original measurement baseline 1.9.6; attachment/recording/gallery lifecycle kept. Migration 0022 is additive. Existing personal federation, retry fairness, cron, notifications, service-worker caching, CSP and run_worker_first remain unchanged. No deployment/production migration is part of this work.

Authenticated GET /api/sync?since=TOKEN (no-store) reads one metadata row. Response contains version, token, revision and unchanged; no profile, message, key or contact data. Token combines random DB generation, monotonic SQLite revision and random per-mutation nonce. Triggers advance them atomically with visible changes in settings, contacts, messages, attachment metadata, E2EE, deleted-message markers, invitations and calls. Retry bookkeeping, profile-check timestamps and staging part bytes are intentionally not tracked (not part of state/messages). Old APIs remain unchanged; missing revision metadata returns 503, not unchanged.

Client skips state/messages only after a complete refresh bounded by equal pre/post tokens, same active contact and current session. Racing mutations cannot certify snapshots. Generation change, revision regression or equal revision with different nonce discards session chat/avatar cache and loads current state. Unsupported, malformed, failed or missing probe falls back to full refresh; 404/405/503 capability reprobe after 60s. Periodic full recovery after 60s visible, subject to browser/network scheduling. A restored database advancing beyond a previously observed revision cannot always be distinguished from an ordinary mutation; server remains authoritative. No guarantee of recovering data deleted on server.

Recent activity (30s) uses 2.5s polls, quiet state 2.5/5/8/10s, failures 5–30s, hidden idle pauses; immediate full refresh on visibility resume/online. State requests coalesce and successful local mutation invalidates in-flight eligibility. Existing 12s retry request and server cron remain; call events stay separate 4s, active calls poll even when hidden (OS/browser suspension can delay execution). Fresh unknown-contact offers await state before ack. Storage and call usage retain existing TTL; E2EE remote readiness still checked. No cross-tab leader; each tab owns memory token.

No new persistent data or key storage. Existing memory cache retains 12 chats, inactive 400 rows per chat; deliberately loaded active history may be larger, no hidden truncation. Avatar cache capped 64. Session/contact/history/protection transitions and known rollback invalidate stale cache. Existing E2EE key storage/auth retained. No optimistic outbox/profile-coalescing rewrite, per-chat delta or broad index/query optimization claimed.

## Synthetic measurements

Reproduce with Node node:sqlite:
```sh
git show c73d992:src/worker.js > /tmp/svyaz-old.mjs
SYNC_BENCH_WORKER=/tmp/svyaz-old.mjs node tools/sync-benchmark.mjs
node tools/sync-benchmark.mjs --sync
SYNC_LEGACY_WORKER=/tmp/svyaz-old.mjs node --test test/sync-polling-mvp.test.js
npm test
```
Benchmark independently re-run on 1.9.7; deterministic counts match 1.9.6. Actual in-process Worker handlers/SQLite SQL; 1/10/25 fixture contacts, 120 messages each, one selected chat, 60-row latest page. Deterministic timer model, not device wakeups: new schedule uses source pollDelay, 0/12/24/36/48s retry, 4s calls, 30s storage, 60s usage. Baseline counts sequential work (real browser may coalesce overlaps). No actual D1, internet fetch, network metrics, billing, device or visual test. RowsReturned counts returned rows NOT scanned rows; SQLite total_changes counts writes incl trigger effects, not D1 rows_written. Host-dependent local timing is in JSONL output, not evidence of production latency.

| Warm visible idle 60s | 1 contact before/after | 10 | 25 |
| --- | ---: | ---: | ---: |
| Requests | 81 / 33 | 81 / 33 | 81 / 33 |
| SQL statements | 137 / 60 | 137 / 60 | 137 / 60 |
| Result rows | 1810 / 22 | 2089 / 40 | 2554 / 70 |
| JSON bytes | 309047 / 1737 | 407493 / 3575 | 572343 / 6605 |
| SQLite writes | 0 / 0 | 0 / 0 | 0 / 0 |

25 contacts: recently-active 81→41 requests; two idle tabs 162→66; hidden idle 0→0; hidden active call 16→16. First-load modeled state/messages/storage/usage/calls costs 5→7 requests (two boundary probes) and 7→9 statements; recovery and changes incur full reads. One actual offline send to stubbed peer used 10 SQL statements both; SQLite writes 7→8 (revision overhead), plus two probes. No savings asserted under heavy mutations. D1 meta rows_read/rows_written unavailable; measure real D1, CPU, battery, cold start, multi-tab and active calls on independent test deployment/device before release. Payload excludes avatars, push, update check, E2EE readiness and HTTP headers.
