# API Specification

> This is an early design from the start of the project, and the app changed while we built it. For how DoneLoop works today, read the [technical overview](TECHNICAL_OVERVIEW.md).

Base path `/api/v1`. JSON over HTTPS. Shared Zod schemas in `packages/shared` are the source of truth. OpenAPI is generated from them at `/api/docs` in development.

## 1. Conventions

- **Auth:** opaque session cookie `dl_session` (`HttpOnly`, `Secure`, `SameSite=Lax`). State-changing requests also need an allowed `Origin`.
- **Ownership:** another user's resource returns `404`, not `403`, so its existence is not revealed.
- **Correlation:** `X-Correlation-Id` is accepted if it is a valid UUID, otherwise generated, and always returned.
- **Idempotency:** `Idempotency-Key` is required on endpoints marked **I**. Reuse with a different body returns `409`.
- **Concurrency:** edits to versioned resources send `version`. A mismatch returns `409 VERSION_CONFLICT`.
- **Pagination:** `?limit=20&cursor=…` returns `{ "items": [], "nextCursor": null }`. Maximum limit is 100.
- **Async work:** returns `202` with `{ "runId": "…" }`. Progress comes from `GET /runs/:id` or WebSocket.
- **Dates:** ISO 8601 UTC; calendar dates as `YYYY-MM-DD`.

**Errors** use one shape:

```json
{
  "error": {
    "code": "VALIDATION_FAILED",
    "message": "Daily study time must be at least 15 minutes.",
    "fields": { "dailyMinutes": ["Must be 15 or more"] },
    "retryable": false,
    "correlationId": "0190c1f2-…"
  }
}
```

| HTTP | Codes |
|---|---|
| 400 | `VALIDATION_FAILED`, `IDEMPOTENCY_KEY_REQUIRED` |
| 401 | `UNAUTHENTICATED` |
| 403 | `FORBIDDEN`, `ORIGIN_REJECTED` |
| 404 | `NOT_FOUND` |
| 409 | `VERSION_CONFLICT`, `INVALID_STATE`, `STALE_APPROVAL`, `DUPLICATE_DOCUMENT`, `IDEMPOTENCY_CONFLICT` |
| 413, 415 | `FILE_TOO_LARGE`, `UNSUPPORTED_FILE_TYPE` |
| 422 | `INFEASIBLE_SCHEDULE`, `DEPENDENCY_CYCLE` |
| 429 | `RATE_LIMITED`, `BUDGET_EXCEEDED` |
| 503 | `PROVIDER_UNAVAILABLE` |

## 2. Endpoints

### Auth and settings (Stage 2)

| Method and path | Request → response |
|---|---|
| `POST /auth/register` | `{email, password, displayName, timezone}` → `202`; same reply whether or not the email exists |
| `POST /auth/login` | `{email, password}` → `{user}` and cookie |
| `POST /auth/logout` | → `204` |
| `POST /auth/verify-email` | `{token}` → `204` |
| `POST /auth/password/forgot`, `/reset` | `{email}` → `202`; `{token, password}` → `204`, revokes all sessions |
| `GET /me` | → `{user, profile, preferences}` |
| `PATCH /me/profile`, `PATCH /me/preferences` | Partial object → updated object |
| `PUT /me/availability` | `{windows: [{weekday, startTime, endTime, maxMinutes}]}` → windows |
| `DELETE /me` | `{password}` → `202` |

### Onboarding (Stage 2)

| Method and path | Request → response |
|---|---|
| `POST /onboarding` **I** | `{goalText}` → `{onboardingId, conversationId}` |
| `GET /onboarding/:id` | → `{status, draftProfile, missingFields, messages, feasibility}` |
| `POST /onboarding/:id/messages` **I** | `{content}` → `202 {runId}` |
| `PATCH /onboarding/:id/draft` | Partial profile → draft with recalculated feasibility |
| `POST /onboarding/:id/approve` **I** | `{draftVersion}` → `{goalId, runId}` |

```json
{
  "feasibility": {
    "verdict": "unrealistic",
    "requiredMinutes": 11400,
    "availableMinutes": 5400,
    "projectedFinish": "2027-03-04",
    "options": [
      { "kind": "extend_deadline", "deadline": "2027-03-04" },
      { "kind": "increase_daily_minutes", "dailyMinutes": 380 },
      { "kind": "reduce_scope", "targetLevel": "foundations" }
    ]
  }
}
```

### Goals, syllabus, schedule (Stage 3)

| Method and path | Request → response |
|---|---|
| `GET /goals`, `GET /goals/:id` | → goal with `completion`, `mastery`, `assessedShare` |
| `PATCH /goals/:id` | `{title?, deadline?, status?, version}` → goal |
| `GET /goals/:id/syllabus` | → `{syllabus, topics, dependencies, milestones}` |
| `POST /goals/:id/syllabus/generate` **I** | `{instructions?}` → `202 {runId}` |
| `PUT /syllabi/:id` | Whole draft and `version` → draft; approved syllabi are copied to a new draft |
| `POST /syllabi/:id/approve` **I** | `{version}` → `{runId}` |
| `POST /goals/:id/schedules/propose` **I** | `{reason}` → `202 {runId}` |
| `GET /schedules/:id` | → `{schedule, sessions, diffFromActive}` |
| `POST /schedules/:id/approve`, `/reject` **I** | `{comment?}` → schedule |
| `GET /sessions?from=&to=&goalId=` | → sessions |
| `POST /sessions/:id/start`, `/complete` | `{activeMinutes?, outcome?}` → session |

### Workflows and Control Tower (Stage 4; UI in Stage 10)

| Method and path | Request → response |
|---|---|
| `GET /runs?workflowKey=&status=` | → run list |
| `GET /runs/:id` | → `{run, graph, steps, attempts, modelCalls, toolCalls, approvals}`, redacted |
| `GET /runs/:id/events?afterSeq=` | → events, for catching up after a reconnect |
| `POST /runs/:id/cancel`, `/resume` **I** | → run |
| `POST /runs/:id/replay` **I** | `{fromStepKey?}` → `202 {runId}`, dry run |
| `GET /approvals?status=pending` | → approvals |
| `POST /approvals/:id/decision` **I** | `{decision, comment?, subjectVersion}` → approval |
| `GET /metrics/runs?from=&to=` | → success, failure, retries, recoveries, tokens, cost, latency percentiles |
| `POST /faults` (operator) | `{workflowKey, stepKey, fault, times}` → `{faultId}`, single use |

### Documents (Stage 5)

| Method and path | Request → response |
|---|---|
| `GET /folders/tree`, `POST /folders`, `PATCH /folders/:id`, `DELETE /folders/:id` | Folder CRUD; moves that create a loop are rejected |
| `POST /documents/uploads` **I** | `{fileName, sizeBytes, mimeType, sha256, folderId?}` → `{uploadId, url, fields, expiresAt}` or `409 DUPLICATE_DOCUMENT` |
| `POST /documents/uploads/:id/complete` **I** | → `202 {documentId, runId}` |
| `GET /documents?folderId=&tag=&q=&status=&trashed=` | → documents |
| `GET /documents/:id` | → `{document, version, status, error}` |
| `GET /documents/:id/content` | → short-lived signed URL |
| `PATCH /documents/:id` | `{name?, folderId?, tagIds?}` → document; never re-ingests |
| `DELETE /documents/:id`, `POST /documents/:id/restore` | → `204`; document |
| `POST /documents/:id/reprocess`, `/cancel` **I** | → `202 {runId}` |
| `POST /documents/bulk` | `{ids, action, folderId?}` → result per id |
| `CRUD /collections`, `CRUD /tags` | |
| `POST /knowledge/search` | `{query, scope, limit}` → `[{chunkId, documentId, page, excerpt, score}]` |
| `POST /knowledge/ask` **I** | `{question, scope, conversationId?}` → `202 {runId, messageId}` |

```json
{
  "grounding": "grounded",
  "content": "A checkpoint is the saved output of a completed step [1].",
  "citations": [
    { "marker": 1, "documentId": "…", "documentName": "Agents.pdf", "page": 14, "quote": "…saved output of each completed step…" }
  ]
}
```

### Learning (Stages 6–9)

| Method and path | Request → response |
|---|---|
| `GET /studio/today` | → sessions, resources, exercises, checks |
| `POST /topics/:id/explain` **I** | `{style?}` → `202 {runId}` |
| `CRUD /topics/:id/resources` | |
| `POST /doubts` **I** | `{modality, content?, attachmentIds?, code?, topicId?}` → `202 {doubtId, runId}` |
| `POST /doubts/:id/messages`, `/check` **I** | `{content}` → `202 {runId}` |
| `POST /speech/transcriptions` | Audio multipart → `{text, language}`, for voice questions |
| `CRUD /notes`; `POST /notes/generate` **I** | |
| `GET /flashcards/due`; `POST /flashcards/:id/reviews` | `{grade}` → next due date |
| `GET /history/search?q=` | → matches across notes, doubts and sessions |
| `POST /assessments` **I** | `{goalId, source, types, count, difficulty}` → `202 {assessmentId, runId}` |
| `POST /assessments/:id/attempts` **I** | → `{attemptId, questions}` without keys or rubrics |
| `PUT /attempts/:id/answers/:questionId` | `{response}` → `204` |
| `POST /attempts/:id/submit` **I** | → `202 {runId}` |
| `GET /attempts/:id/result` | → scores, explanations, evidence, gaps |
| `POST /interviews` **I** | `{goalId, topicIds, difficulty, durationMinutes, storeAudio}` → `{interviewId}` |
| `POST /interviews/:id/end`; `GET /interviews/:id/report` | |
| `GET /goals/:id/mastery` | → per topic: state, score, confidence, evidence links |
| `GET /goals/:id/plan-changes` | → history with reasons |

### Platform (Stage 11)

| Method and path | Request → response |
|---|---|
| `GET /notifications`, `POST /notifications/:id/read`, `POST /notifications/read-all` | |
| `POST /reports` **I** | `{type, goalId?, periodStart?, periodEnd?}` → `202 {reportId, runId}` |
| `GET /reports`, `GET /reports/:id/download` | → list; signed URL |
| `GET /health/live`, `/health/ready` | Not under `/api/v1`; no auth |

## 3. WebSocket

Socket.IO at `/ws`, authenticated by the session cookie with an `Origin` check. The server decides room membership after checking ownership.

| Namespace | Client → server | Server → client |
|---|---|---|
| `/events` | `run.subscribe {runId, afterSeq}` | `run.event {runId, seq, type, at, payload}`, `notification.new`, `document.status` |
| `/interview` | `session.join`, `audio.chunk` (binary), `audio.end`, `text.answer`, `playback.stopped`, `session.pause` | `state`, `transcript.partial`, `transcript.final`, `interviewer.text`, `interviewer.audio` (binary), `degraded`, `error` |

Events are ordered by `seq` per run. A client that sees a gap fetches the missing events over REST.

Event types: `run.queued|started|waiting_approval|succeeded|failed|cancelled`, `step.started|succeeded|failed|skipped|retry_scheduled|fallback_used`, `model.completed`, `tool.completed`, `approval.requested|decided`, `answer.delta`.

`answer.delta` is sent to the subscriber but not stored. A streamed answer shows as "Checking sources" until its citations are verified.

## 4. Internal AI service

FastAPI, reachable only on the private network, with a service token in `Authorization`.

| Method and path | Request → response |
|---|---|
| `POST /v1/inspect` | `{objectUrl, mimeType}` → `{pageCount, encrypted, hasTextLayer, ranges}` |
| `POST /v1/extract` | `{objectUrl, mimeType, pageRange, options}` → `{pages: [{pageNo, text, blocks, method}]}`, at most 20 pages per call |
| `POST /v1/chunk` | `{pages, options}` → `{chunks}` |
| `GET /health/live`, `/health/ready` | |

The service has no database access and receives no user identity. It fetches files only from the configured storage host, which prevents it being used to reach other addresses.

## 5. Rate limits

Per user unless stated. Initial values, configurable.

| Scope | Limit |
|---|---|
| Login, register, forgot password | 5 per minute per IP and per account |
| General API | 120 per minute |
| Model-backed endpoints | 20 per minute |
| Uploads | 20 per hour, 3 concurrent ingestions |
| Interviews | 1 active |
| Daily model spend | `USER_DAILY_BUDGET`; reaching it returns `BUDGET_EXCEEDED` |

## As built on 25 December 2026

- `POST /api/v1/assistant` takes a message and the current page, and returns a reply plus an optional preview (`goal`, `plan`, `topics`, `sessions`, `approve` or `move`). It never saves anything. Accepting a preview calls the ordinary endpoints, which check it again.
- `PATCH /api/v1/documents/:id` changes `name` or `folder`.
- `POST /goals/{id}/replan/preview` and `POST /goals/{id}/replan` take the plan version and a change to daily time, days, deadline or extra practice. A stale version returns `409 PLAN_CHANGED`, and a plan that misses the deadline returns `422`.
- `PATCH /goals/{id}/pass-mark` sets the mark for later checks.
- `GET /documents/folders`, `POST /documents/folders` with `{name}`, `DELETE /documents/folders/{name}`. Each returns the folder names. Removing a folder keeps its documents.
- `GET /checks`, `POST /checks`, `POST /checks/{id}/quiz`, `POST /checks/{id}/talk` and `POST /checks/explain`. Correct answers appear only in a finished check.
- `POST /documents/notes` with `{name, text, folder, language}` saves a spoken or typed note of 20 to 20,000 characters as a document. The same text twice returns `409 DUPLICATE_DOCUMENT`.
- `POST /speech/dictate` takes the same recording as `/speech/listen` and returns clean written text.
- `POST /speech/listen` takes a 16 kHz mono WAV of up to 30 seconds. `POST /speech/say` returns MP3 as base64. Audio is not stored.
- `POST /translate` with `{texts, language}` takes up to 12 texts of 1,000 characters and returns them in the same order. Translations are not stored on the server.
- `GET` and `PUT /reminders`, `POST /reminders/code`, `/confirm` and `/stop`.
- `GET /me/current` returns `{me}`, or null when the browser has no session. `POST /auth/register`, `/auth/login` and `/auth/logout`. `GET /me` and everything else answer 401 without an account. `DELETE /sample` returns `{me}`, null when there is nobody to go back to. Work made in a browser before accounts were needed joins the account registered there. A wrong password and an unknown email get the same answer.
- `GET /tests`, `POST /tests` with `{topicIds, perTopic}` and `POST /tests/{id}/answers`. Practice only. Correct answers appear only in a finished test.
- `POST /assistant` also returns `sources`, `tables`, `answer` and `steps`, so the page can show what a reply rests on. The preview kinds now include `open` and `replan`.
- While a goal is being described, `POST /assistant` returns `asking` (`slot`, `draft`, `choices`). Send the draft back as `form` and the slot as `asking` with the next message, or `preview` while a goal preview is open. Exact choices and plain lengths of time are read without a model.
- `POST /goals` accepts `openDeadline: true`: the deadline is then set to a week after the learning finishes, two years ahead at most. `feasibility.topicsThatFit` says how many of the first topics fit the deadline.
- `GET /runs`, `GET /runs/live`, `GET /runs/{id}` return the learner's own runs with steps and AI calls. `POST /runs/fault` with `{fault}` (`outage`, `nonsense` or `search`) breaks one call in their next run, and `DELETE /runs/fault` takes it back.
- `GET /assistant/things` returns what the person may point at with "@" (students, courses, groups, topics or institutes).
- `POST /assistant` also takes `page` with its full address (300 characters at most), `refs` for what was picked with "@", and `resume` with the id of a question that is waiting. It returns `chart` and `ask` (`id`, `choices`). A waiting question can be answered once, only by the person it was put to.
- `POST /sample` was removed. Signing in with a demo address opens a private copy, and `DELETE /sample` leaves it.
- Every request has a role. A wrong role answers `403 FORBIDDEN`, a paused institute `403 PAUSED`, and an unchanged temporary password `403 PASSWORD_CHANGE`.
- `POST /auth/password` with `{current, next}` signs out every other device.
- Super admin: `GET` and `POST /super/institutes`, `GET` and `PATCH /super/institutes/{id}`, and under `/people` add, remove and `/{person}/password`.
- Admin, always for their own institute: `GET /institute`, `/institute/people` (also `/list` to add up to 60), `/institute/link`, `/institute/activity`, `/institute/groups` (also `PATCH` and `DELETE /{id}`; deleting a group that a course uses answers `409 IN_USE`), `/institute/people/move`, `/institute/courses` (also `/suggest` and `/{id}/publish`) and `/institute/class`. Another institute's ids answer 404.
- Student: `GET /courses` and `POST /courses/{id}/start` with `{dailyMinutes, studyDays, timezone, replace}`. `GET` and `POST /join/{token}`, and `DELETE /join` to leave.
- `GET` and `PUT /learner/preferences` with `{about, purpose, style, references}`. `style` is `direct`, `examples` or `ask_first`, and `references` holds up to 10 document ids.
- `GET /learner/concepts` returns the concepts of a topic that have evidence, whether each is strong or weak, the last misconception, and in `startsAt` the earliest weak concept it rests on.
- `POST /checks` takes `topicId` and `size`: 10, 20 (the default) or 30 questions.
- `POST /checks/{id}/talk` is called 5 to 11 times: the explanation, the reply to the AI student's mistake, two to eight follow-up questions, and what to do in a real situation, which may include a `drawing`. `wrap: true` asks for the last question early, from the fourth answer on. `asks` says which comes next: `explain`, `reply`, `more` or `apply`.
- `POST /checks/{id}/review` with `{on}` makes or takes back a private review link. `GET` and `POST /reviews/{token}` let another signed-in person see and decide the marks, once.
- `GET /chats`, `POST /chats` with `{topicId}` (null for a general chat), `GET` and `DELETE /chats/{id}`, and `POST /chats/{id}/notes`.
- `GET /learner/results` gives first and latest scores, recall and repeated misconceptions. `GET /runs/costs` gives the cost of each kind of work.
- `POST /tests` accepts `recall: true` for a revision day. `POST /documents/{id}/look` answers a question about a photo.
- `PATCH /sessions/{id}` answers 404 for a session of an older plan, and marking a finished one again keeps its date.
