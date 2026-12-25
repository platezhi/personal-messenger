# Local Office artifacts — optional gated MVP

**Status:** isolated module on test 1.9.25, commit
`1df13515d597c8d7634db65e54be45a40f158ac4`. Not wired to the
composer, worker, provider or release; no migration or network request. The
artifact builder cannot perform upload/share/download or fetch any content. It
accepts only an explicitly selected bounded JSON document, never HTML, OOXML,
CSV, ZIP, paths, URLs, JavaScript, formulas, or executable commands.

## JSON contract (draft)

Only exact keys are accepted. Every string value is literal text.

Word:
```json
{"v":1,"type":"docx","title":"Отчёт","paragraphs":["Первый абзац.","Второй абзац."]}
```

Excel:
```json
{"v":1,"type":"xlsx","sheet":"Таблица","rows":[["Наименование","Количество","ID"],["Образец",2,"000123"]]}
```

- One DOCX document with optional title (empty string allowed if actual
  paragraphs exist), up to 256 paragraphs. Line breaks and tabs are rendered
  as actual Word breaks/tabs, title in bold. Word text CR/CRLF normalize to LF.
- One XLSX sheet with 1–256 rows, 1–32 columns, <=4096 cells and equal row
  lengths. Cells can be strings (always OOXML **inline strings**, never
  formulas), finite bounded numbers (<=15 significant digits, magnitude
  between 1e-15 and 1e15 or zero), booleans and null (empty). Encode IDs, exact
  decimals beyond the precision cap, dates and other labels as strings.
  No macro, function, formula, hyperlink relationship, external reference or
  embedding. Special OOXML escape-looking strings and CR are encoded using
  ST_Xstring escapes to preserve values in Excel-compatible applications;
  some third-party parsers (e.g. openpyxl) expose the escaped text literally.
  Simple bounded column widths and wrapped text.
- Input JSON <=256 KiB UTF-8; text <=4096 UTF-16 units per paragraph/cell;
  title <=120; sheet name <=31 and conventional Excel reserved character/name
  restrictions. Only XML 1.0 legal characters accepted (no lone surrogate,
  control or invalid codepoint). Malformed/oversized/unsupported data rejects
  with generic error and no data excerpt. Output <=2 MiB (below current media
  max 4 MiB), fixed safe Russian filenames, OOXML MIME types. A local ZIP32
  STORED container with CRC32 contains only hardcoded paths and metadata.
  No compression, decompression, dynamic code or dependency.

## Integration design (next separately reviewed change)

Do **not** evaluate model-supplied code. Do **not** auto-detect an artifact in
arbitrary chat text or scan other histories. Only after an owner's explicit
"Generate Word" or "Generate Excel" action, send a separate provider request
with the narrow matching schema and existing provider quota/cost/privacy
disclosure. Model output is untrusted; reject anything outside the schema.
Do not implicitly include unrelated chat history, decrypted messages or other
attachments. On unsupported response or schema error, offer a concise local
error, not content conversion or another billed retry. Treat JSON as data
and never feed tool directives or inferred commands back to a provider.

The current public/client module has no side effects:
```js
import { buildOfficeArtifact } from './office-artifacts.js';

// Only from an explicit owner-controlled, session-bound UI action, after
// receiving/reviewing the structured response. rawJson is text, not code.
const artifact = buildOfficeArtifact(rawJson, { ownerRequested: true });
const file = new File([artifact.bytes], artifact.name, { type: artifact.mime });
```

The boolean is a caller contract, **not** authorization. The real UI must:
1. Capture session/user, target and request IDs, and check the current owner
   session before request, after every awaited response and before any next
   action. Never put owner secrets into prompts or artifact output. Use the
   existing auth, diagnostics and explicit AI request/response isolation.
2. Show a private preview (format, title/content using textContent, row/count,
   size, filename) and a decision: **download privately**, **prepare
   attachment for this chat**, **discard**. No automatic sharing, no auto
   download, no generated artifact inserted into the assistant's public reply
   until owner chooses where to share. Never publish raw JSON to a peer.
   Abort/discard on logout or different target. Do not store in plaintext
   localStorage; clean temporary Blob URLs and draft buffers on discard/logout.
3. For explicit sharing to the **same** current ordinary connected personal
   contact, use existing `showMediaPreview(file, contact)` in
   `public/app.js` (the module does not export/modify it). It reuses
   `checkMediaAllowed`, media draft limits and explicit attachment Send;
   `attemptMediaUploadDraft` uses authenticated part upload and verified
   digests. Existing attachment scope and non-E2EE warning **must** remain.
   Protected or archived chats cannot be downgraded: no share when
   `checkMediaAllowed` refuses. Private AI dialogues may offer private
   download only. The existing media allowlist serves general documents as
   `application/octet-stream` with safe filename; no inline rendering of
   Office files or new MIME allowlisting needed. The receiver must be able to
   verify/digest and download. A new typed document preview must not open
   arbitrary embedded OOXML or third-party URLs.
4. Gate this feature OFF until owner-only UI and private vs shared behavior
   are end-to-end tested. Existing user-facing app/Worker is unchanged by
   this patch. Keep old normal text, emoji, attachment, E2EE, provider and
   federated protocol behavior intact.

## Verification

Local unit tests use an independent ZIP record/CRC reader (Node zlib.crc32),
validate limits, exact schema, fixed part names, XML escaping and invalid
characters, rejection of code/formula objects, typed cells, Unicode and
explicit opt-in. Synthetic fixtures only; actual Office file parsing is
separately tested with unzip, XML parser, python-docx/openpyxl and LibreOffice
when available. No live provider, owner credentials, real contact or chat
history used. This is a generator module and integration plan, not an enabled
user-facing feature.

## Private AI dialog prototype (test baseline 1.9.26)

Enable only in an isolated test Worker with **both** `SVYAZ_AI_DIALOGS=1` and
`SVYAZ_AI_OFFICE_ARTIFACTS=1`. Neither the repository configuration nor release
metadata has been changed; default remains disabled. No database migration.
The private authenticated history response advertises the Office capability
explicitly. The regular Send button is unchanged; Word and Excel buttons are
explicit requests, and the current text field is the only user data sent in
the artifact request. The existing configured provider, shared per-day quota,
request idempotence and 600 output-token cap remain in force. The additional
artifact mode has a distinct digest, never creates another provider request,
does not retry and never invokes code or other tools.

Worker accepts only the requested file schema and return a one-time transient
`artifactJson` in that response; D1 stores the private prompt and outcome only,
not the raw artifact payload. Malformed, oversized, incomplete, wrong-format
or tool-like output becomes an error without retry. Request duplication returns
the previous outcome only, not the transient file; if the network response is
lost, the owner must explicitly request a new file and may incur another charge.
The fixed 600-token provider cap deliberately limits this to short documents
and small tables. No model limits/pricing, live endpoints, or keys were exercised.

The local browser module defensively validates the payload again and builds the
file at the owner's explicit request. The preview is plain DOM text/table, not
HTML injection, embedded Office rendering, remote content or executable code.
The file is not sent automatically or persisted in application storage. The owner
can save it (existing blob download, session-bound and time-limited), or close
the preview. No model text/formula becomes executable Excel content.

**Scope remains intentionally download-only for this first integration.** To
share, explicitly save the file, open the chosen personal conversation, and
attach it using the existing attachment control. Existing verified preview,
per-chat byte limits, upload confirmation, archive checks and E2EE restrictions
remain unchanged. A future direct share button must use the same verified
pipeline only after the owner explicitly selects a destination. It must not
switch contact or bypass existing session/E2EE/media checks by itself. Group
sharing and automated destination selection are out of scope.

Tested with mock provider responses, not live APIs. Test baseline commit
`ef1bec665417cf72b44bb9871405a39589a26707`. Existing 227 tests retained,
five local file tests and two private integration tests added.

## RU/EN rebase (local 1.9.28 working-tree snapshot)

Rebased on exact copy of the staged 1.9.26 + RU/EN interface tree, without
altering that checkout or release/configuration. All labels, costs/disclosures,
preview/download/destruction/error states use the existing interface-only
translation map. Generated document titles/paragraphs, sheet names/cells and
normal AI messages are never translated, even if identical to UI vocabulary.
The server supplies a fixed artifact_type derived from its own namespaced
request digest (ordinary text request digests remain unchanged). Only known
artifact outcomes are localized in history; no new database column/migration,
no digest or raw artifact JSON in history. Local fixed filenames are localized
at download time, never chosen by the model. Test count 238 untouched plus
7 Office integration/unit tests; the UI test exercises both locales, normal
model text matching a status, stale preview buttons and invalid JSON.

## Combined receiver + Office integration on test 1.9.28

Combined exact base 61f3977aebfafbdde2035436b210006e49be6be3, with the
previously reviewed 0026 receiver patch and Office RU/EN patch. No release
metadata, config or flags changed; both features remain gated OFF. Imports
and isolated local Workerd smoke module manifests carry all three modules.
Office remains limited to temporary owner-only previews and download; receiver
cannot trigger an AI request. Joint mock Workerd/D1 smoke enables both gates,
accepts a signed source event, verifies no provider request was triggered, runs
Word/Excel and checks receiver event unchanged and no secret/event leakage into
AI histories or provider bodies. Independent receiver and group Workerd mocks
also pass. All 255 unit tests (238+10+7) are retained.

## Upstream main 1.9.29 rebase

Exact main base a41647c17c789a4bc858e666d4a7e933e025f4ff, 240 existing
unit tests plus 10 receiver and 7 Office tests (257 total). Kept main
private-AI lifecycle/reset, stale 404/405 gate handling, group visibility,
and existing call-history production logic and migrations unchanged. Receiver
catalog, modal history, and one-time key UI are destroyed on owner/gate reset.
Both new feature flags stay default OFF. No config/release/papa settings changed.
Local Workerd/D1 checks: joint Office+receiver, independent receiver, groups
(including mixed test/main), and exact old-main↔new-main call history all passed;
only synthetic provider/federation responses, no real API or live media.

## Upstream main 1.9.31 hotfix rebase

Exact published base 370d63638e414856e0bd6546f004ff7fb74b2661, tree
8b23688c461040db38cfab5aacafd4b4561e60c8 (matching the isolated staged copy).
The earlier main combined patch applies cleanly by 3-way merge. Kept cold-login
help button refresh (loginAboutButton), refreshInlineGptLabels and the exact
call-tab optical icon unchanged. No changes to the hotfix tests, index.html,
release metadata, configuration, or call migrations. Both new capabilities
remain gated OFF. 242 existing unit tests + 10 receiver + 7 Office = 259.
