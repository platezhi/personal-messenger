# 25-member group load/recovery laboratory checkpoint

Exact starting point: v2-lab `3bd6b3c4ff8211c11c181b6009ce64796117edcf`. Test and documentation only: no runtime, schema, quota, configuration or release changes.

Run on Node 24 with built-in SQLite:

```sh
node --test linux-test/group-load-25.test.mjs
```

The test starts independently migrated, file-backed SQLite databases and actual application's Node HTTP servers on loopback. Each of 25 active members owns a distinct synthetic origin, database and owner credential; a 26th contender uses a further database. Pair establishment, invitation, acceptance, text send, explicit retry, sync/ACK and owner history use existing application handlers over real loopback HTTP. A strict in-process replacement for external fetch maps known synthetic origins to these loopback servers. Nothing connects to real peers, Cloudflare, DNS, TLS or AI; no real user data. The fault transport drops one successful host response after commit and simulates connectivity errors for one follower and the host. Faults are not machine crashes or data loss. The fixture removes temporary local databases in cleanup.

## Observed run

Node 24.24.0, one local process; representative measurement, not a latency SLA. Two concurrent waves (25 and 24 senders), plus host-outage resend and offline follower send. One deliberately lost ACK preserves a queued event and the same client ID deduplicates on retry. Host unreachable preserves local pending text and no host commit until explicit retry after reconnection. Repeating a committed ID with identical body returns the same sequence; changing the body rejects. All 24 follower histories match the exact host public transcript suffix permitted by their distinct join sequence; every follower sees all 51 messages, identical content/author/client ID/order/time, no prejoin history exposure. No pending rows remain. The 26th contender's group invitation is rejected; capacity remains 25.

| Measurement | Local run |
|---|---:|
| Committed text events | 51 |
| Host sequence | 76 (25 create/join + 51 text) |
| Host outbox records before/after final sync ACK | 1,524 / 0 |
| Follower catch-up RPCs | 792 total, 27–39 per follower incl final ACK |
| Federation attempts | 894 (25 pair accepts + 24 joins + 52 events + 793 sync; incl 2 offline faults, 1 committed ACK lost) |
| Federation request/response JSON bytes | 2,366,085 (not wire bytes) |
| Owner request/response JSON bytes | 739,569 |
| Setup / wave 1 / wave 2 / catch-up | 1,318 / 115 / 118 / 2,610 ms |
| Overall scenario elapsed | 4,454 ms |
| Logical SQLite DB bytes, host / all 26 | 876,544 / 16,211,968 |
| DB files incl WAL/SHM, all 26 | 67,327,384 |
| RSS snapshot, one process / delta | 157.59 / 115.75 MiB |
| Heap used snapshot | 40.55 MiB |

Counts include setup and owner-state verification; duration/memory/file sizes vary with scheduler and fixture runtime. The log is emitted as JSON diagnostics. RSS is aggregate process snapshot, not peak/per-node consumption. Byte totals exclude HTTP headers, framing, TLS, DNS, application retransmissions not executed in the lab.

## Limits and next experiment

Existing limit is 25 active/invited members including owner; ordinary group events max 2,000, body 2,000 UTF-8 bytes for ordinary text, total event bytes 4 MiB. Host inserts outbox rows per active nonowner member, so writes and storage are O(n) per event. Each current sync returns only two events and includes the roster; each member has a 60-RPC/min limit. One member's existing cron processes only one due group per scheduled tick, while foreground polling/retry has its own timing. This test uses explicit owner sync/retry to accelerate catch-up without changing limits or clocks; it does **not** establish automatic-minute recovery, real network throughput, native D1 capacity or background notification latency. With host inaccessible new sends queue locally (existing 50-pending/group cap); followers cannot obtain new commits until host returns. No independent host failover exists.

A workload of 100 or 1,000 active participants is currently forbidden by design. Do not simply remove the group cap or extrapolate local timing to 100,000. First model write amplification, cursor windows, repeated roster bytes, page size, per-member budgets and group outbox retention; benchmark an alternative lab-only delivery/storage design with 100 synthetic members then 1,000 (or separate groups). Require actual Workerd/D1 comparison, controlled delay and packet loss, realistic foreground/background cadence, sustained rate-limit and queue exhaustion behavior, process/restart/WAL and durable one-writer recovery, authz and privacy checks, independently hosted mixed nodes and real-device tests before production. Host per-group is a single availability point; no claim of group E2EE or automatic replication failover.
