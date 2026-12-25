# API receiver (MVP, local preview only)

**Flag off by default.** Independent patch based on exact test 1.9.28 / 61f3977aebfafbdde2035436b210006e49be6be3. Migration 0026 creates only receiver_sources / receiver_events; after existing 0024 groups P2 and 0025 owner AI histories. No Cloudflare resource, deployment, real source, API key, external provider or subscription is needed. Set ENABLE_API_RECEIVER=1 only in a disposable local test configuration after applying the migration. Existing state omits receiver_enabled while off; personal sync/federation, messages, E2EE, storage, AI and push are unchanged. No inbound data is executed, automatically forwarded, sent to an AI, or added to a personal chat. No mail connector, attachment or outgoing API is implemented.

## Owner controls and key handling

Settings → API-приёмник (only if the authenticated state advertises the flag). A source category appears in Chats only after a valid signed event has actually been received; an unused issued key is shown in settings only. It extends the existing All/Personal/AI filters without treating API sources as AI or ordinary contacts. With AI dialogs disabled, a receiver-only supplemental bar is shown; when AI is enabled, exactly one combined existing bar is used. Revoking removes the source category but leaves former data accessible through the separate owner feed. Owner can create, configure, view, rotate, revoke and explicitly remove revoked sources, view a separate feed and explicitly clear visible text. A source can allow messages, notifications or both and block up to ten case-insensitive NFKC literal phrases (40 characters each, no regex). Filtered events are never displayed but count toward the quota and receive idempotent tombstones. The sender receives the same success receipt whether the event was shown or filtered, so it cannot probe moderation settings. Only the owner can see the number filtered.

The 256-bit signing secret is shown once when a source is created or rotated. It is derived by HMAC-SHA256 from the high-entropy personal server OWNER_KEY, random 256-bit server-only generation and source ID with a separate domain separator. No plaintext source secret or signing key is stored in D1, passed in an URL or put in localStorage. Treat it as a password. Use **only the source secret**, never OWNER_KEY, in the sending integration. Rotate a source to invalidate the old key; revoke it to stop reception. Changing OWNER_KEY invalidates all existing source signing keys; rotate authorized sources separately. The keyed receipt digest is stable across source rotations but not OWNER_KEY changes; old IDs must not be reused for different events. A compromised sender can sign only for its own source, and cannot read the feed or manage other sources.

## Sender contract

Exact endpoint shown in owner UI: POST /ingress/v1/<sourceId> on the recipient's origin. HTTPS for any real deployment. No query, no compression, no CORS or browser client integration. Content-Type: application/json (optional charset=utf-8). Body is UTF-8 JSON, at most 16 KiB, strictly the flat fields below; duplicate keys, malformed payloads, unknown fields, nested values, invalid Unicode or control characters are rejected. title is optional (≤120 UTF-16 code units). text is required and nonempty (≤2000 code units), v must equal 1; kind is message or notification. Text is displayed as text, never interpreted as HTML, commands or links.

    {"v":1,"kind":"notification","title":"Example","text":"A synthetic event"}

Request headers:
- X-Svyaz-Time: Unix seconds (10 decimal digits), within ±300 seconds of the receiver.
- X-Svyaz-Event: random 128-bit event ID, encoded as 32 lowercase hexadecimal characters; persist in sender's own queue until receipt.
- X-Svyaz-Signature: HMAC-SHA256 encoded as 64 lowercase hexadecimal characters.

The key returned in the profile is 64 hex characters (decode to 32 raw bytes). Form the canonical input as seven UTF-8 lines, joined by a single LF (no trailing LF):

    svyaz-api-receiver-v1
    POST
    https://recipient.example
    /ingress/v1/<sourceId>
    <X-Svyaz-Time>
    <X-Svyaz-Event>
    <lowercase SHA-256 hex of exact body bytes>

Use the actual URL origin and exact path (no trailing slash). Including the origin prevents replay to another origin with a copied worker/database. Example local signing helper (do not share real secret or run against a real user without authorization):

```js
import {createHash,createHmac,randomBytes} from 'node:crypto';
const body = JSON.stringify({v:1,kind:'notification',title:'Example',text:'Synthetic'});
const endpoint = new URL(process.env.SOURCE_ENDPOINT);
const stamp = String(Math.floor(Date.now()/1000));
const event = randomBytes(16).toString('hex'); // persist the same ID and bytes on retry
const digest = createHash('sha256').update(body,'utf8').digest('hex');
const canonical = ['svyaz-api-receiver-v1','POST',endpoint.origin,endpoint.pathname,stamp,event,digest].join('\n');
const signature = createHmac('sha256',Buffer.from(process.env.SOURCE_SECRET,'hex')).update(canonical).digest('hex');
// A separately authorized sender would POST body and these headers to endpoint:
// Content-Type: application/json; X-Svyaz-Time: stamp; X-Svyaz-Event: event; X-Svyaz-Signature: signature.
```

A new admitted event returns 202 {ok:true,duplicate:false}; an identical repeat returns 200 {ok:true,duplicate:true}, including if cleared or filtered. Same source/ID with different raw bytes is 409. If delivery is uncertain, retry the exact original bytes with the same event ID and a fresh valid timestamp/signature; do not auto-generate a new ID. 403 covers invalid source/signature/timestamp/revocation; 400 malformed event; 413 body cap; 415 format; 408 time limit; 429 quota; 503 service unavailable. No credentials, raw request or body are echoed in error messages. On 409 or revoked/invalid key, correct or stop; no automatic blind retries or fallback.

## Limits and lifecycle

10 configured sources including revoked (explicitly remove a revoked source to free a slot). 60 admitted/filtered events per rolling hour and 200/day per source, 500/day globally and hard 2000 receipt rows total. Every limit, unique (source,event) and current generation/revision/active flag are checked atomically by the same INSERT statement. Only valid signed ingress requests can prune or insert through the ingress route; the owner can explicitly clear data, and daily maintenance prunes expired rows. Limit rejection is safe without increasing storage. Authenticated owner clear deletes text/title only, retaining ID, outcome and server-keyed receipt digest through the retention window. Events and dedup receipts expire after 7 days; feed excludes old rows immediately; pruning on valid requests and the existing daily UTC midnight cron only if flag on. No separate scheduled resource or paid edge rules; anonymous request floods cannot be fully prevented by this MVP. Deleting a revoked source removes its receipt rows; a new source gets a different ID. Recreating a source requires a new explicit signing key.

## Future company mode (design only)

Separate opt-in per sending organization and recipient, purpose and expiry; show sender identity and unsubscribe/revoke/mute. The organization's own authorized subscriber roster is private from other subscribers; each recipient gets a separate opt-in channel; no public subscriber list, imported phone/address bulk messaging, automatic consent or recipient enumeration. Rate limits and abuse review on both sides; one send per valid subscriber token, no general mass broadcast option. Revoking a subscriber token rejects subsequent requests, prior local copies follow the local owner's policy. No real contacts or bulk send are included in this MVP.

## Verification

- npm test: preexisting personal federation/owner/E2EE/AI/sync regressions plus receiver tests (signature, exact bytes/ID/origin/time, duplicate keys, streaming cap, unknown fields, filter and receipt, source rotation/revoke/config race, concurrent quotas, cleanup/replay, no outbound API).
- Optional local actual Workerd/D1: node tools/receiver-workerd-smoke.mjs; if Miniflare is installed externally, set SVYAZ_MINIFLARE to its index.js. Uses a populated local database and late 0026 after 0024/0025, checks actual concurrent dedup/quotas, clear, rotation/deletion, personal sync/history and absence of outbound traffic/secret logs. No cloud setup.
- Optional Chromium: SVYAZ_CHROMIUM=/path/to/chromium node tools/test-receiver-browser.cjs. Loopback server and actual Worker with an isolated SQLite adapter; 390×844, gate off/on, source form, one-time key/reveal, signed event text, blocked event, clear/replay, rotate/revoke, no personal send/AI/push. Physical iPhone/Android testing is separate. RU/EN labels are integrated into the existing language dictionary, including notification/receiver kind, buttons, hints, filters, dates, known API errors and one-time key controls. The entered source name, received title/body and key are kept exactly as received; no translation invocation or provider disclosure. Locale switching is blocked during an active receiver mutation. Browser smoke switches RU→EN and verifies that a source named Чаты and a message Сообщение remain literal Russian, with translated controls and known errors.
