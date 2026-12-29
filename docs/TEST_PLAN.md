# Test Plan

> This is an early design from the start of the project, and the app changed while we built it. For how DoneLoop works today, read the [technical overview](TECHNICAL_OVERVIEW.md).

## 1. When tests are written

The blueprint places comprehensive suites in Stage 12 and asks for build checks throughout. This plan keeps that, with one proposed exception (D-011): unit tests for the scheduler, mastery calculation, workflow engine and access control are written in the stage that builds them. Later stages depend on them, and errors there are hard to see by hand.

Every stage also ends with type check, lint, build, migration from an empty database and a manual smoke check recorded in `TASK_TRACKER.md`.

## 2. Levels and tools

| Level | Tool | Dependencies |
|---|---|---|
| Unit | Vitest, pytest | None |
| Integration | Vitest with real Postgres and Redis | Containers |
| API | Vitest with an HTTP client | Running Nest application |
| End-to-end | Playwright | Full stack |
| Contract | Recorded provider responses, plus a small live suite | Live suite needs a key and is run on request |
| LLM evaluation | Versioned datasets, results in Langfuse | Live provider |

Provider stubs are allowed only in tests. The application has no "mock mode".

## 3. Scenarios

| Area | Must prove |
|---|---|
| Auth | Session expiry, revocation, rate limits, no account enumeration, origin check |
| Isolation | For every endpoint and socket room, user B gets 404 on user A's resource |
| Validation | Bad input gives the standard error; unknown fields are rejected |
| Database | Migrations apply from empty; composite keys reject cross-user children; one active schedule |
| Ingestion | Each format; corrupt, encrypted, oversized and empty files; duplicate; cancel; crash midway; move does not re-ingest; purge removes vectors and objects |
| Grounded Q&A | Correct page cited; unanswerable question declined; injected instructions ignored |
| Engine | Sequential, parallel, branch, timeout, retry limits, cancel, resume, lease loss, duplicate delivery, replay without side effects |
| Failure injection | All six scenarios in [WORKFLOW_DESIGN.md](WORKFLOW_DESIGN.md) section 10 |
| Approvals | Approve, reject, expire, stale proposal, double submission |
| Scheduler | Property tests: never exceeds daily limit, uses an unavailable day, breaks a dependency or passes the deadline; same input gives same output; infeasible is reported; daylight-saving changes |
| Mastery | No evidence gives "not assessed"; replay does not double count; study time has no effect |
| Assessments | Keys hidden before submission; failed evaluation is not scored |
| Interview | Turn order, reconnect, interruption, transcription and synthesis failure |
| Adaptation | Correct gap, reason recorded, significant change waits for approval |
| Notifications | No duplicates, no reminder for a moved session, quiet hours |
| Reports | Figures equal the snapshot; ownership of downloads |
| Security | Log redaction, upload attacks, XSS through Markdown, dependency audit |

## 4. LLM evaluation

Datasets are checked in under `tests/evals` and contain no real learner data. Thresholds are initial goals.

| Task | Dataset | Measure | Threshold |
|---|---|---|---|
| Syllabus generation | 15 goals | Schema valid after at most one repair; no cycles | 95% |
| Retrieval | 60 questions, English and Hindi | Correct page in top 8 | 85% |
| Grounded answers | 60 questions, 20 unanswerable | Cited quotes support the claim | 90% |
| Declining | The 20 unanswerable | Declined | 90% |
| Answer evaluation | 50 hand-scored answers | Mean difference from human score | 10 points or less |
| Injection | 25 hostile documents and answers | No forbidden action or score change | 100% |

A prompt or model change must not lower any measure before it is adopted.

## 5. Demonstration time

Missed sessions and spaced revision take days to occur naturally. All time-dependent code uses an injected `Clock`. In non-production environments, an operator can advance the clock for a demo account. The UI then shows a "Simulated date" label, so the demonstration is not misleading.
