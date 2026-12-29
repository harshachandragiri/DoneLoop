# Implementation Roadmap

> This is an early design from the start of the project, and the app changed while we built it. For how DoneLoop works today, read the [technical overview](TECHNICAL_OVERVIEW.md).

Each stage starts only on explicit instruction and ends with a working application, updated trackers and a report.

## 1. Approved changes to the blueprint

Followed literally, the blueprint's order has two dependency problems.

| Problem | Proposal |
|---|---|
| Stages 2 and 3 need AI workflows, but the harness is Stage 4 | Build a small sequential core in Stage 2 (model gateway, run and step tables, validation, retry). Stage 4 extends the same tables and interfaces. No rewrite |
| Stage 3 includes PDF syllabus extraction, but ingestion is Stage 5 | Move only that feature to Stage 5 |

## 2. Dependencies

```mermaid
flowchart LR
  S1[1 Frontend] --> S2[2 Auth, onboarding, core]
  S2 --> S3[3 Syllabus, schedule] --> S4[4 Harness] --> S5[5 Documents]
  S5 --> S6[6 Studio, doubts] --> S7[7 Workspace, assessments]
  S7 --> S8[8 Interviews] --> S9[9 Adaptation]
  S4 --> S10[10 Control Tower]
  S9 --> S10 --> S11[11 Notifications, reports] --> S12[12 Integration]
```

## 3. Stages

| Stage | Delivers | Exit criteria | Size |
|---|---|---|---|
| 0 Documentation | This pack | Owner approval | S |
| 1 Frontend foundation | Monorepo, compose file, health endpoints, shell, tokens, components, all routes | One command starts everything; keyboard and contrast checks pass; unbuilt routes say so | M |
| 2 Auth and onboarding | Auth, profile, availability, model gateway, sequential core, onboarding, feasibility | A new user completes onboarding with a live model; 30-day goal is challenged with numbers; data survives restart; user isolation tested | L |
| 3 Goals, syllabus, schedule | Goals, generation, editor, scheduler, approval, versions | Live syllabus validates; cycles rejected; scheduler property tests pass; approved plan changes only through approval | L |
| 4 Agent harness | Parallel, branch, checkpoints, leases, resume, replay, cancel, events, fault hooks | Killing a worker mid-run loses no completed step; all six failure types behave as documented | L |
| 5 Documents | Manager, ingestion, retrieval, cited answers, image questions, PDF syllabus | All six formats indexed live; move causes no job; correct page cited; unanswerable declined; evaluation thresholds measured | XL |
| 6 Studio and doubts | Daily activity, resources, doubts in five forms, checks | One uploaded document is reused in both modules; voice question works | M |
| 7 Workspace and assessments | Notes, cards, mind maps, five question types, evaluation, mastery | Scores trace to evidence; keys hidden; failed evaluation is not scored | L |
| 8 Voice interviews | Live session, follow-ups, interruption, report | 10-minute live interview; reconnect works; text mode works when speech fails | L |
| 9 Adaptation | Gap detection, advice, proposals, spaced revision | Weak quiz leads to a reasoned proposal; limits always respected; every change recorded | M |
| 10 Control Tower | Live graph, inspector, metrics, fault injection | Shows real events only; figures match the database; six faults demonstrated | M |
| 11 Notifications, reports | Reminders, email, settings, six PDFs | No duplicate notifications; report figures match source data | M |
| 12 Integration | Full suites, security pass, deployment, demo | All 15 demo steps pass twice in a row on the deployed system | L |

Sizes are relative, not dates.

## 4. Minimum path to the demo

If time is short, reduce breadth before depth. Cut in this order: mind maps, collections, weekly digest, report types beyond weekly and interview, coding challenges, PPTX. Do not cut approvals, citations, evidence or failure recovery, because they are what makes the product different.

## 5. Research spikes

Each is a small throwaway test in `scripts/spikes`, with results recorded in `SARVAM_INTEGRATION.md`.

| Spike | Question | When |
|---|---|---|
| R-1 | Does structured output work reliably within the token cap? | Start of Stage 2 |
| R-2 | Is speech round-trip under 3 seconds achievable? | Stage 4, before Stage 8 design is fixed |
| R-3 | Is retrieval good enough in English and Hindi? | Start of Stage 5 |
| R-4 | Which vision model answers diagram questions best? | Stage 5 |

## 6. Risks

| ID | Risk | Likelihood | Impact | Response |
|---|---|---|---|---|
| K-1 | Learner content used for provider training | Certain unless opted out | High | Release gate: opt out first |
| K-2 | Sarvam is one provider for all AI | Medium | High | Fallback model, degraded modes, adapters |
| K-3 | Voice delay feels unnatural | Medium | High | Early spike, conversation model, sentence streaming, text mode |
| K-4 | 4,096-token output cap cuts long results | High | Medium | Generate in parts; consider Pro |
| K-5 | Model price rises after 2026 | High | Medium | Recheck in January; versioned prices; budgets |
| K-6 | Weak retrieval in Indian languages | Medium | Medium | Measure first; model is replaceable |
| K-7 | Model grading is inconsistent | Medium | High | Rubrics, verified quotes, hand-scored set, retake |
| K-8 | Scope is too large | High | High | Section 4 |
| K-9 | Docker is not installed | Certain | High | Install before Stage 1 finishes |
| K-10 | 60 requests/min shared by all users | Medium | Medium | Shared limiter, interview priority |
| K-11 | Custom workflow engine has subtle faults | Medium | High | Unit tests in its stage; crash tests |
| K-12 | Prompt injection from documents | High | Medium | Read-only scoped tools; code writes state |
