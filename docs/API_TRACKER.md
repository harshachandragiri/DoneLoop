# API Tracker

> This is an early design from the start of the project, and the app changed while we built it. For how DoneLoop works today, read the [technical overview](TECHNICAL_OVERVIEW.md).

Contracts: [API_SPECIFICATION.md](API_SPECIFICATION.md). **I** means an idempotency key is required.

| Endpoint | Area | Stage | Implemented | Verified | Status |
|---|---|---|---|---|---|
| `POST /auth/register` | Auth and settings | 2 | No | No | Not Started |
| `POST /auth/login` | Auth and settings | 2 | No | No | Not Started |
| `POST /auth/logout` | Auth and settings | 2 | No | No | Not Started |
| `POST /auth/verify-email` | Auth and settings | 2 | No | No | Not Started |
| `POST /auth/password/forgot`, `/reset` | Auth and settings | 2 | No | No | Not Started |
| `GET /me` | Auth and settings | 2 | No | No | Not Started |
| `PATCH /me/profile`, `PATCH /me/preferences` | Auth and settings | 2 | No | No | Not Started |
| `PUT /me/availability` | Auth and settings | 2 | No | No | Not Started |
| `DELETE /me` | Auth and settings | 2 | No | No | Not Started |
| `POST /onboarding` **I** | Onboarding | 2 | No | No | Not Started |
| `GET /onboarding/:id` | Onboarding | 2 | No | No | Not Started |
| `POST /onboarding/:id/messages` **I** | Onboarding | 2 | No | No | Not Started |
| `PATCH /onboarding/:id/draft` | Onboarding | 2 | No | No | Not Started |
| `POST /onboarding/:id/approve` **I** | Onboarding | 2 | No | No | Not Started |
| `GET /goals`, `GET /goals/:id` | Goals, syllabus, schedule | 3 | No | No | Not Started |
| `PATCH /goals/:id` | Goals, syllabus, schedule | 3 | No | No | Not Started |
| `GET /goals/:id/syllabus` | Goals, syllabus, schedule | 3 | No | No | Not Started |
| `POST /goals/:id/syllabus/generate` **I** | Goals, syllabus, schedule | 3 | No | No | Not Started |
| `PUT /syllabi/:id` | Goals, syllabus, schedule | 3 | No | No | Not Started |
| `POST /syllabi/:id/approve` **I** | Goals, syllabus, schedule | 3 | No | No | Not Started |
| `POST /goals/:id/schedules/propose` **I** | Goals, syllabus, schedule | 3 | No | No | Not Started |
| `GET /schedules/:id` | Goals, syllabus, schedule | 3 | No | No | Not Started |
| `POST /schedules/:id/approve`, `/reject` **I** | Goals, syllabus, schedule | 3 | No | No | Not Started |
| `GET /sessions?from=&to=&goalId=` | Goals, syllabus, schedule | 3 | No | No | Not Started |
| `POST /sessions/:id/start`, `/complete` | Goals, syllabus, schedule | 3 | No | No | Not Started |
| `GET /runs?workflowKey=&status=` | Workflows and Control Tower | 4 | No | No | Not Started |
| `GET /runs/:id` | Workflows and Control Tower | 4 | No | No | Not Started |
| `GET /runs/:id/events?afterSeq=` | Workflows and Control Tower | 4 | No | No | Not Started |
| `POST /runs/:id/cancel`, `/resume` **I** | Workflows and Control Tower | 4 | No | No | Not Started |
| `POST /runs/:id/replay` **I** | Workflows and Control Tower | 4 | No | No | Not Started |
| `GET /approvals?status=pending` | Workflows and Control Tower | 4 | No | No | Not Started |
| `POST /approvals/:id/decision` **I** | Workflows and Control Tower | 4 | No | No | Not Started |
| `GET /metrics/runs?from=&to=` | Workflows and Control Tower | 4 | No | No | Not Started |
| `POST /faults` (operator) | Workflows and Control Tower | 4 | No | No | Not Started |
| `GET /folders/tree`, `POST /folders`, `PATCH /folders/:id`, `DELETE /folders/:id` | Documents | 5 | No | No | Not Started |
| `POST /documents/uploads` **I** | Documents | 5 | No | No | Not Started |
| `POST /documents/uploads/:id/complete` **I** | Documents | 5 | No | No | Not Started |
| `GET /documents?folderId=&tag=&q=&status=&trashed=` | Documents | 5 | No | No | Not Started |
| `GET /documents/:id` | Documents | 5 | No | No | Not Started |
| `GET /documents/:id/content` | Documents | 5 | No | No | Not Started |
| `PATCH /documents/:id` | Documents | 5 | No | No | Not Started |
| `DELETE /documents/:id`, `POST /documents/:id/restore` | Documents | 5 | No | No | Not Started |
| `POST /documents/:id/reprocess`, `/cancel` **I** | Documents | 5 | No | No | Not Started |
| `POST /documents/bulk` | Documents | 5 | No | No | Not Started |
| `CRUD /collections`, `CRUD /tags` | Documents | 5 | No | No | Not Started |
| `POST /knowledge/search` | Documents | 5 | No | No | Not Started |
| `POST /knowledge/ask` **I** | Documents | 5 | No | No | Not Started |
| `GET /studio/today` | Learning | 6 | No | No | Not Started |
| `POST /topics/:id/explain` **I** | Learning | 6 | No | No | Not Started |
| `CRUD /topics/:id/resources` | Learning | 6 | No | No | Not Started |
| `POST /doubts` **I** | Learning | 6 | No | No | Not Started |
| `POST /doubts/:id/messages`, `/check` **I** | Learning | 6 | No | No | Not Started |
| `POST /speech/transcriptions` | Learning | 6 | No | No | Not Started |
| `CRUD /notes`; `POST /notes/generate` **I** | Learning | 7 | No | No | Not Started |
| `GET /flashcards/due`; `POST /flashcards/:id/reviews` | Learning | 7 | No | No | Not Started |
| `GET /history/search?q=` | Learning | 7 | No | No | Not Started |
| `POST /assessments` **I** | Learning | 7 | No | No | Not Started |
| `POST /assessments/:id/attempts` **I** | Learning | 7 | No | No | Not Started |
| `PUT /attempts/:id/answers/:questionId` | Learning | 7 | No | No | Not Started |
| `POST /attempts/:id/submit` **I** | Learning | 7 | No | No | Not Started |
| `GET /attempts/:id/result` | Learning | 7 | No | No | Not Started |
| `POST /interviews` **I** | Learning | 8 | No | No | Not Started |
| `POST /interviews/:id/end`; `GET /interviews/:id/report` | Learning | 8 | No | No | Not Started |
| `GET /goals/:id/mastery` | Learning | 7 | No | No | Not Started |
| `GET /goals/:id/plan-changes` | Learning | 9 | No | No | Not Started |
| `GET /notifications`, `POST /notifications/:id/read`, `POST /notifications/read-all` | Platform | 11 | No | No | Not Started |
| `POST /reports` **I** | Platform | 11 | No | No | Not Started |
| `GET /reports`, `GET /reports/:id/download` | Platform | 11 | No | No | Not Started |
| `GET /health/live`, `/health/ready` | Platform | 11 | No | No | Not Started |
| WebSocket `/events` | Realtime and internal | 4 | No | No | Not Started |
| WebSocket `/interview` | Realtime and internal | 8 | No | No | Not Started |
| Internal `/v1/inspect`, `/v1/extract`, `/v1/chunk` | Realtime and internal | 5 | No | No | Not Started |
