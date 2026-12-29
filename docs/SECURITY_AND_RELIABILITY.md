# Security and Reliability

> This is an early design from the start of the project, and the app changed while we built it. For how DoneLoop works today, read the [technical overview](TECHNICAL_OVERVIEW.md).

## 1. Assets and threats

| Threat | Control |
|---|---|
| One learner reads another's data | `user_id` on every row, scoped repositories, composite foreign keys, two-user isolation tests on every endpoint |
| Prompt injection from a document | Read-only, user-scoped tools for agents that read untrusted content; code writes state |
| Malicious upload | Size limit, content-based type check, archive limits, parsing in an isolated container |
| Stolen session | HttpOnly cookie, hashed tokens, rotation at login, revocation |
| CSRF or cross-site WebSocket | `SameSite=Lax` and `Origin` allow-list on both |
| Stored XSS through model output or documents | Markdown rendered without raw HTML, sanitised links, strict Content Security Policy |
| Server-side request forgery | The AI service fetches only from the storage host; user links are stored, not fetched |
| Leaked secrets | Environment variables, log redaction, secret scanning before commit |
| Runaway cost | Per-user budget, run budget, rate limits, concurrency limits |
| Answer-key exposure | Keys and rubrics never leave the server before submission |

## 2. Authentication

- Argon2id password hashing. Passwords of 12 characters or more, checked against a list of common passwords.
- Random 256-bit session token. Only its SHA-256 is stored. Idle expiry 7 days, absolute expiry 30 days.
- Password reset revokes every session. Verification and reset tokens are single-use and expire after 30 minutes.
- Login and reset responses do not reveal whether an account exists.

Opaque sessions were chosen over JWTs because they can be revoked at once and work for WebSockets (D-008).

## 3. Authorisation

- Repositories require a `UserContext` argument. There is no unscoped query method for user-owned tables outside a named system repository.
- Background jobs load `user_id` from the run row, never from the job payload.
- Signed storage URLs last 5 minutes and are issued only after an ownership check.
- Row-level security in Postgres is considered in Stage 12 as a second layer. It is not in the MVP because pooled connections and workers would need per-transaction user settings throughout.

## 4. Uploads

1. The browser uploads to a quarantine prefix with a short-lived signed request that limits size and key.
2. The server checks actual size, detects type from content, compares the extension and calculates SHA-256 itself.
3. PDFs that are encrypted or exceed the page limit are rejected with a specific reason.
4. DOCX and PPTX are ZIP archives, so entry count, expanded size and compression ratio are limited. Macros are never executed.
5. Parsing runs in the AI service container as a non-root user with CPU, memory and time limits.
6. Files are served as attachments, or in a sandboxed preview, from the storage origin.

Malware scanning is not in the MVP. This is an accepted risk while files are visible only to the person who uploaded them, and must be revisited before any sharing feature.

## 5. Privacy

- Logs, traces and the Control Tower hold ids, sizes, timings and statuses. Document text, answers, transcripts and prompts are excluded by an allow-list of fields.
- Step inputs and outputs in Postgres are visible only to the run's owner. Operators see metadata.
- Content sent to external providers is limited to what the request needs, and never includes name or email.
- Microphone access is requested only when an interview or voice question starts. Audio storage is opt-in.
- Privacy settings state which providers process learner content.
- Sarvam's policy allows training on customer content unless the account opts out. The opt-out must be confirmed before any real learner document is processed. See [SARVAM_INTEGRATION.md](SARVAM_INTEGRATION.md) section 8.

## 6. Secrets

- Real values live only in untracked `.env` files or the deployment's secret store. `.env.example` holds names and safe defaults.
- Configuration is validated at startup, and a missing required value stops the process with the variable's name, not its value.
- Personal access tokens are never written into remote URLs or project files.

## 7. Reliability

| Failure | Behaviour |
|---|---|
| Worker crash | Lease expires; another worker continues from the last checkpoint |
| Redis lost | Requests that need the queue return 503. State remains in Postgres and the sweeper re-dispatches after recovery |
| Postgres down | Readiness fails; no degraded writes |
| AI provider down | Circuit opens. Planning, notes, schedules and MCQ grading keep working; AI features explain that they are unavailable |
| AI service down | Ingestion waits in the queue. Search and answers on indexed documents keep working |
| Embeddings unavailable | Document search falls back to keywords, labelled as such |
| Storage down | Upload and preview fail clearly; indexed text remains searchable |
| Email down | Delivery retries; the in-app notification is unaffected |

- **Timeouts:** every external call has one. There are no unbounded waits.
- **Shutdown:** stop taking work, finish or release leases within 30 seconds, close connections.
- **Backups:** daily Postgres dump and storage versioning in deployed environments. A restore is rehearsed in Stage 12.
- **Queue rule:** Redis must use `maxmemory-policy noeviction`, as BullMQ requires.
