# Gated private AI attachment-analysis beta
Exact base e5d743bad45e3356f3e24f8a4cb89c9620e96e08 (test 1.9.36). Gate SVYAZ_AI_ATTACHMENT_ANALYSIS=1 and SVYAZ_AI_DIALOGS=1, default off. One explicit selected local attachment + question; preview before send. No contact/history reads, file upload API, extra calls, storage of original file, automatic retry, model fallback or remote URLs. Per-turn persistent idempotency and existing daily provider quotas. Questions and replies may remain in private history but analysis turns are excluded from later automatic context. Image bytes may contain metadata; preview shows a warning. Plain text is redacted using existing key-redaction rules.

Verified official documentation 2026-12-25 (API request shapes tested using synthetic mocked responses only):

| Saved model | JPEG/PNG ≤1MiB | UTF-8 TXT ≤12,000 bytes |
| --- | --- | --- |
| gpt-6-luna, gpt-6.2-sol, gpt-6.3-astra | Responses inline image_url | yes |
| grok-4.7 | Responses inline image_url | yes |
| claude-haiku-5-5, claude-sonnet-5-6, claude-opus-5-6 | Messages image base64 source | yes |
| gemini-helium, gemini-4-neon, gemini-4-carbon | Interactions inline image data and mime_type | yes |
| deepseek-flash | Chat Completions inline image_url.url | yes |
| deepseek-v4-pro | no | yes |

Sources: [GPT images](https://developers.openai.com/api/docs/guides/images-vision), [Luna](https://developers.openai.com/api/docs/models/gpt-6-luna), [Sol](https://developers.openai.com/api/docs/models/gpt-6.2-sol), [Astra](https://developers.openai.com/api/docs/models/gpt-6.3-astra), [Grok images](https://docs.grok.com/developers/model-capabilities/images/understanding), [Claude models](https://platform.claude.com/docs/en/models/overview), [Claude vision](https://platform.claude.com/docs/en/build-with-claude/vision), [Gemini models](https://aistudio.google.com/docs/models), [Gemini image](https://aistudio.google.com/docs/image-understanding), [DeepSeek vision](https://api-docs.deepseek.com/guides/vision/), [DeepSeek pricing/capability](https://api-docs.deepseek.com/quick_start/pricing/).

POST /api/ai-dialogs/analyze requires owner authorization, supported provider, selected exact model, prompt, id, consent:true, analysisConsent:true and attachment of exactly mime/base64. Strict canonical base64, decoded byte cap, JPEG/PNG magic/dimensions, fatal UTF-8/control/encrypted-envelope rejection before quota. No user-provided URL, other contact ID or history. Text/Office routes reject attachment fields. Existing config/key check repeats immediately before provider call. A timeout may be billed; no automatic retry. No migration.

## Later PDF/audio/video specification (not implemented)
Small inline [Gemini PDF/Office](https://aistudio.google.com/docs/document-processing) is documented, but enforce page count/complexity and parser security before shipping a PDF/Office input contract; TXT is not full document understanding. [Gemini audio](https://aistudio.google.com/docs/audio) and [Gemini video](https://aistudio.google.com/docs/video-understanding) support direct short inline media; future work needs validated container/codec, size, duration, metadata handling. [GPT-6.3 Astra](https://developers.openai.com/api/docs/models/gpt-6.3-astra) supports native audio; video-understanding tool cost/call semantics need separate validation. Luna/Sol do not accept native audio/video. [Grok transcription](https://docs.grok.com/developers/model-capabilities/audio/speech-to-text) is a separate single speech-to-text endpoint, but arbitrary answer about transcript implies a separate model call. For providers lacking direct verified modality, offer separately labeled transcription-only action or separately approved multiple calls, never an implicit switch or hidden additional call. No native audio/video support is claimed for Claude or DeepSeek here.

No actual provider accounts, private files, billing, iPhone live UI, config, infrastructure or deployment touched.

## Independent hardening on test 1.9.38
The browser requires a bounded image header and successful Image.decode before showing an image as sendable. The Worker additionally verifies PNG chunk structure, CRC, nonempty IDAT and terminal IEND, or JPEG frame/scan structure and bounded dimensions; it does not decode all pixel or entropy data on server. Invalid files, model changes, decode failures and transport errors block ordinary history-bearing text fallback until the owner explicitly reselects or removes the file. Only the unsent text and a non-file intent marker survive navigating away; raw selected bytes do not. Local Workerd smoke uses synthetic JPEG and a structurally valid PNG >24 KiB, all five fixed provider mocks with every other outbound denied, and verifies quota, owner gate, no other-context input, no stored raw file and idempotency. Provider availability/entitlement and actual iOS/Android decoder behavior remain unverified.


## Receipt privacy and provider minimum
New attachment receipts use a per-owner, domain-separated HMAC over the legacy digest plus provider and turn ID. A matching old receipt is upgraded by CAS on explicit duplicate, returning the existing turn without another quota/provider call. Non-retried legacy receipts may remain in D1; any separate bulk cleanup must be operator-authorized. Grok images must be at least 8 pixels on each side and 512 pixels total ([official limits](https://docs.grok.com/developers/model-capabilities/images/understanding)); rejection occurs before quota. Provider retention is subject to its policies; the answer may include parts of the selected file and is retained in the owner's private chat.
