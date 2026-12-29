# Sarvam Integration

> This is an early design from the start of the project, and the app changed while we built it. For how DoneLoop works today, read the [technical overview](TECHNICAL_OVERVIEW.md).

Verified against official Sarvam documentation on **2026-12-25**, by reading it. No API key was available, so **no authenticated call has been made**. Section 9 lists what must be tested with a key.

Documentation: [docs.sarvam.ai](https://docs.sarvam.ai), index at [llms.txt](https://docs.sarvam.ai/llms.txt).

## 1. Capability map

| Need | API | Model |
|---|---|---|
| Reasoning, generation, evaluation | `POST /v2/chat/completions` | `sarvam-105b` |
| Interviewer turns | same | `sarvam-105b-conversations` (32K context, reasoning off, made for real-time dialogue) |
| Questions about images and diagrams | same | `gemma4`, provisional |
| Embeddings | `POST /v2/embeddings` | `embeddinggemma-2`, 768 dimensions |
| Live speech to text | WebSocket `/speech-to-text-realtime/ws` | `saaras:v4` |
| Voice questions up to 30 s | `POST /speech-to-text` | `saaras:v4` |
| Spoken notes as clean text, up to 30 s at a time | `POST /v2/dictate` | `dictate-v1` |
| Text to speech | WebSocket `/text-to-speech/ws` | `bulbul:v4-flash` |
| Document parsing | `POST /doc-ai/v1/job/parse` | `sarvam-vision-v1` |

Base URL is `https://api.sarvam.ai`. Older identifiers `sarvam-m` and `sarvam-30b` have been removed, and `saarika:v2.5`, `saaras:v2.5` and `/doc-digitization/job/v1` are deprecated. None may be used.

**`sarvam-105b` accepts text only.** Image questions need a different model, although it is hosted on the same API and uses the same key.

## 2. Authentication and clients

- Header `api-subscription-key`. Bearer tokens do not work for Document AI, so the header is used everywhere.
- SDK `sarvamai`: npm 1.1.25, PyPI 0.1.52. Neither covers embeddings, so embeddings use plain HTTP.
- TypeScript calls chat, embeddings and speech. Python calls only Document AI. No capability has two implementations.

## 3. Chat

- 128K context for `sarvam-105b`.
- **Output limit depends on plan:** 4,096 tokens on Starter, 16,384 on Pro. Reasoning tokens count toward it. `max_tokens` is always set, since the documented defaults conflict.
- Because of that limit, long outputs such as a syllabus are generated in parts.
- Structured output uses `response_format: json_schema` with `strict: true`. Output is still validated with Zod.
- Streaming uses server-sent events. `stream_options.include_usage` gives token counts.
- Reasoning text (`reasoning_content`) is discarded. It is not stored or shown.
- Images are sent as base64 data URIs. Web URLs are rejected. `gemma4` requests are limited to 10 MiB.

**Fallback:** `glm5.3-flash`, subject to testing its structured output. It is hosted by the same provider, so it covers a model failure but **not a Sarvam outage**. During an outage, AI features state that they are unavailable.

**Measured on this account, 25 December 2026:**

- `response_format: json_schema` switches reasoning off, whatever `reasoning_effort` says.
- The enforced format sometimes writes blank lines until `max_tokens` (8 of 30 calls in one test). So the first try is enforced, and later tries put the schema in the prompt. Zod checks every reply.
- With `reasoning_effort: low`, 4,096 tokens were often not enough and the reply was cut off. 12,000 are accepted and work.
- Used for: the syllabus outline, and the second look before "not found". Everything else runs without reasoning.

## 4. Embeddings

- 768 dimensions, unit length. Maximum about 8,192 tokens per text. One text over the limit fails the whole request, so length is checked first.
- Required prefixes: `title: none | text: ` for passages and `task: search result | query: ` for queries. They live in one adapter, because mixing them up lowers quality without an error.
- Quality in Indian languages is not published. It is measured in Stage 5.

## 5. Speech

**Realtime speech to text**

- Mono `linear16` at 16 kHz, in frames of about 100 ms.
- Server events used: `vad.speech_start`, `vad.speech_end`, `transcript.partial`, `transcript.final`, `error`.
- Default end-of-speech silence is 1,000 ms. This is the largest fixed part of the turn delay and will be tuned; candidates often pause to think.
- `keyterms` (up to 50) carries technical vocabulary for the selected topics.
- Closes after 60 s without audio, so the server sends `ping` and reconnects when needed.

**Text to speech**

- The `config` message comes first. Text is sent per sentence, up to 2,500 characters.
- There is **no server-side cancel**. When the learner interrupts, the browser stops playback at once, the server discards remaining audio and the connection is reopened.
- `bulbul:v4-flash` and `bulbul:v3` use different voice ids.

## 6. Document AI

Submit → poll `/status` → read `/results`.

- Accepts PDF, PNG, JPEG, TIFF, DOCX and ZIP of images. **PPTX is only "when enabled" on an account, so it is treated as unsupported.**
- **20 pages maximum per parse job.** Longer files are split and page offsets restored.
- Returns page number, blocks, reading order, coordinates and tables as HTML, which supports page citations.
- `content_type` is set to `handwritten` or `mixed` where relevant. `language=en-IN` is sent for English, because the default favours Indic scripts.
- A `partially_completed` job keeps its good pages, and failed pages are shown to the learner.

Pipeline: [DOCUMENT_INTELLIGENCE.md](DOCUMENT_INTELLIGENCE.md).

## 7. Limits, errors and cost

| | Pay as you go |
|---|---|
| `sarvam-105b` | 60 requests/min; ₹10 input, ₹25 output per 1M tokens |
| Embeddings | 120 requests/min; ₹2 per 1M tokens |
| Speech to text | 150 requests/min; ₹0.49 per minute |
| `bulbul:v4-flash` | 150 requests/min; ₹2 per 1,000 characters |
| Parse | 200 requests/min; ₹0.50 per page |
| Free credit | ₹100 per verified user |

Prices exclude GST. **The `sarvam-105b` price is introductory "through the end of 2026".** No later price was found, so cost must be rechecked in January 2027.

Limits are per account, not per key or user. A shared Redis limiter therefore sits in front of each capability, with capacity reserved for interviews.

Illustrative costs: parsing a 100-page PDF ₹50. A 20-minute interview with 10 minutes of learner speech and 6,000 characters of interviewer speech is about ₹5 for speech to text and ₹12 for text to speech, before model tokens. If audio is streamed for the whole session and billed by connection time, speech to text is about ₹10.

| Response | Class |
|---|---|
| 429 (except below), 500, 502, 503 | Transient; honour `Retry-After` |
| 402 no credits, 429 `seat_budget_exhausted_error` | Permanent; shown to the operator |
| 401 or 403 invalid key | Permission |
| 400, 404, 413, 422 | Permanent |

No rate-limit headers are returned. A bad key gives 403 on most APIs but 401 on Document AI.

**Spending control.** Each call's estimated cost, with 18% GST, is saved in `model_calls.cost_inr`. AI features stop at `SARVAM_BUDGET_INR` for the whole app and at ₹50 a day per visitor. Calls that time out are recorded as free, so the Sarvam dashboard has the true figure. Live tests use documents of 1 or 2 pages; everything else uses `pnpm dev:offline`.

## 8. Privacy: action needed before real data

- The [privacy policy](https://www.sarvam.ai/privacy-policy) says content, including uploads and prompts, is used to train models **unless the account opts out**.
- Published retention periods for documents conflict: 8 days, 30 days, 45 days and indefinite, depending on the page.

**Release gate:** the account owner opts out and records it in `INTEGRATION_TRACKER.md` before any real learner document is processed. Until then, only synthetic or public documents are used. Ask Sarvam to confirm document retention in writing.

## 9. To verify with a key

| ID | Check | Needed by |
|---|---|---|
| V-1 | Structured output on `sarvam-105b`; account's `max_tokens` cap | Stage 2 |
| V-2 | `reasoning_effort` default and how to turn it off (documents conflict) | Stage 2 |
| V-3 | Fallback model with structured output | Stage 4 |
| V-4 | Embedding call succeeds; English and Hindi retrieval quality | Stage 5 |
| V-5 | Parse quality on tables, handwriting and split PDFs | Stage 5 |
| V-6 | Image question quality: `gemma4` against alternatives | Stage 5 |
| V-7 | Realtime latency, interruption, reconnect, concurrent connections | Stage 8, spike in Stage 4 |
| V-8 | `sarvam-105b` price from January 2027 | Stage 4 |
