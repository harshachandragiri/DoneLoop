# Notifications and Reporting

> This is an early design from the start of the project, and the app changed while we built it. For how DoneLoop works today, read the [technical overview](TECHNICAL_OVERVIEW.md).

## 1. Notifications

| Type | Trigger | Default channel | Can be turned off |
|---|---|---|---|
| Learning reminder | Before a planned session | In-app, email | Yes |
| Missed session | Session still not started 2 hours after its planned end | In-app | Yes |
| Schedule approval | Proposal created | In-app, email | Email only |
| Weekly evaluation | The learner's evaluation day | In-app, email | Yes |
| Document ready or failed | Ingestion finished | In-app | Yes |
| Report ready | PDF stored | In-app | Yes |
| Security | Password changed or reset | Email | No |

**Rules**

- A scan runs every minute and finds due items by query. It does not queue a delayed job per session, because reschedules would leave stale jobs behind.
- `dedupe_key`, for example `reminder:{sessionId}:{date}`, guarantees one notification per event.
- Before sending, the worker checks again that the session is still planned.
- Quiet hours default to 22:00–07:00 in the learner's time zone. Non-security email waits until they end.
- At most 5 non-security emails per day; the rest are combined into one digest.

**Delivery.** In-app notifications are written to Postgres and pushed over WebSocket. Email uses SMTP through an adapter, so the provider can change without code changes. Development uses Mailpit, which captures mail locally. Optional emails include a one-click unsubscribe link.

## 2. Reports

| Report | Content |
|---|---|
| Daily learning | Planned and completed sessions, doubts, checks, tomorrow's plan |
| Weekly performance | Completion, mastery change with evidence, gaps, plan changes and reasons |
| Topic notes | Notes, definitions and examples with sources |
| Assessment | Questions, answers, evaluation, explanations |
| Voice interview | Dimension scores with transcript quotes, improvements |
| Goal completion | Timeline, final completion and mastery, evidence summary, unassessed topics |

**Pipeline:** `[S] Collect data → [S] Save snapshot → [S] Render HTML → [S] Playwright PDF → [S] Store → notify`

- Figures come from the snapshot, never from a model. An optional narrative paragraph is model-written, labelled, and may use only snapshot figures. If it fails, the report is produced without it.
- Missing information is shown as "Not assessed" or "No data for this period".
- Playwright runs in the worker with JavaScript and network access disabled for the page. Learner content is escaped. Fonts, including Indic scripts, are bundled.
- Status is `queued → rendering → ready | failed`. The file reference is stored and downloads use short-lived signed URLs.
