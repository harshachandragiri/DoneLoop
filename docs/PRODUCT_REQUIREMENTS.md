# Product Requirements

> This is an early design from the start of the project, and the app changed while we built it. For how DoneLoop works today, read the [technical overview](TECHNICAL_OVERVIEW.md).

Status: Stage 0 approved on 2026-12-25. FR-25 to FR-28 are proposed. Source: DoneLoop master blueprint.

## 1. Product

DoneLoop is an adaptive learning and mastery platform. It turns a learner's goal into a structured plan, measures what the learner actually understands, finds gaps, and changes the plan until the learner reaches a target proficiency.

It is not an LMS, a course host, a generic chatbot or a reminder app. Learners may study anywhere; DoneLoop owns planning, assessment, revision and mastery tracking.

**Core loop:** Goal → Onboarding → Syllabus → Schedule → Learning → Doubts → Assessment → Gap detection → Rescheduling → Mastery.

## 2. Users

| Role | Capabilities |
|---|---|
| Learner | Everything in this document, on their own data only |
| Operator (`is_operator`) | Failure injection and aggregate execution metrics. Cannot read learner content |

There are no teams, instructors or shared workspaces in the MVP. "Tenant isolation" therefore means isolation per user.

## 3. Core definitions

These terms are used with exactly these meanings in the code, API and UI.

| Term | Definition |
|---|---|
| Completion | Share of planned effort finished: completed topic minutes ÷ total topic minutes. Set by learner activity |
| Mastery | Evidence-based score per topic, 0–100. Changes only when evaluated evidence is recorded |
| Evidence | One evaluated observation: quiz answer, exercise, explanation, interview dimension or revision card review |
| Confidence | How far a mastery score can be trusted, based on amount and variety of evidence |
| Unassessed | A topic with no evidence. Shown as "Not assessed", never as 0% |
| Significant change | A plan change that needs learner approval (section 6) |

Time spent never contributes to mastery.

### Learner state per topic

The blueprint's three states describe topics that need action. Two more are needed to cover every topic.

| State | Condition | Default action |
|---|---|---|
| `not_started` | No session done, not yet due | Follow the plan |
| `not_completed` | A session was missed or left unfinished | Reschedule |
| `not_mastered` | Evidence exists and mastery is below target | Explain differently, practise, revisit prerequisites |
| `needs_revision` | Was mastered; revision is due or recall has dropped | Spaced revision |
| `mastered` | Mastery at or above target with enough confidence | Advance |

If several conditions hold, the first match wins in this order: `not_mastered`, `needs_revision`, `not_completed`, `mastered`, `not_started`.

## 4. Functional requirements

Stage numbers follow the [roadmap](IMPLEMENTATION_ROADMAP.md).

| ID | Requirement | Stage |
|---|---|---|
| FR-01 | Register, log in, log out, reset password | 2 |
| FR-02 | Conversational onboarding with contextual follow-ups | 2 |
| FR-03 | Detect an unrealistic goal and present trade-offs with numbers | 2 |
| FR-04 | Learner reviews, edits and approves the learning profile | 2 |
| FR-05 | Create, edit, pause, archive goals | 3 |
| FR-06 | Generate a schema-valid syllabus with topics, subtopics, prerequisites, objectives, durations and milestones | 3 |
| FR-07 | Edit a syllabus manually; reject dependency cycles | 3 |
| FR-08 | Extract a syllabus from a PDF | 5 (moved from 3) |
| FR-09 | Produce daily and weekly schedules with revision sessions, enforced by a deterministic scheduler | 3 |
| FR-10 | Approve, reject and version schedules | 3 |
| FR-11 | Execute persistent workflows with retries, checkpoints, approval, cancel, resume and replay | 4 |
| FR-12 | Manage documents: upload, folders, move, rename, tag, search, preview, delete, restore, collections | 5 |
| FR-13 | Ingest PDF, PNG, JPG, DOCX, PPTX and TXT asynchronously with visible status, retry and cancel | 5 |
| FR-14 | Answer questions across documents with page-level citations and excerpts; decline when unsupported | 5 |
| FR-15 | Daily learning activity, explanations, exercises, progress and history | 6 |
| FR-16 | Ask doubts by text, voice, document, image or code, with comprehension checks | 6 |
| FR-17 | Notes, summaries, definitions, mind maps, flashcards and searchable history | 7 |
| FR-18 | Generate and evaluate MCQ, short-answer, scenario, coding and practical assessments | 7 |
| FR-19 | Conduct a live voice interview with dynamic follow-ups and a report | 8 |
| FR-20 | Recommend and apply adaptive plan changes with recorded reasons | 9 |
| FR-21 | Show live and historical executions from real events | 10 |
| FR-22 | Inject failures and show recovery or termination | 10 |
| FR-23 | In-app and email notifications, configurable | 11 |
| FR-24 | Downloadable PDF reports | 11 |

### Proposed additions

These strengthen the central claim, "finished is not the same as understood". They await approval.

| ID | Requirement | Stage |
|---|---|---|
| FR-25 | Teach back: the learner explains a topic by voice to an AI student, in an Indian language, English or a mix. Scored on ideas, never on language | 8 |
| FR-26 | Confidence check: ask how sure the learner is before an answer, then compare with the result | 7 |
| FR-27 | What-if planning: change daily time and see the new finish date at once, calculated by the scheduler | 3 |
| FR-28 | Proof page: a read-only page the learner chooses to share, where each mastery score opens its evidence | 11 |

## 5. Primary user journeys

1. **Start:** register → state goal → answer follow-ups → short skill check → see feasibility → approve profile → review syllabus → approve → review schedule → approve.
2. **Study day:** Overview shows today's sessions → open Learning Studio → study → ask a doubt → answer a comprehension check → mark session done.
3. **Use own material:** upload once → watch ingestion → ask a cited question → create notes or a quiz from the same document.
4. **Fall behind or struggle:** weak quiz or missed session → gap found with evidence → proposed new plan with a before/after comparison → approve or reject.
5. **Prove it:** voice interview → report → mastery updated with links to the evidence.
6. **Inspect the system:** Control Tower shows the run, retries, fallback, approvals and cost.

## 6. Approval rules

A plan change is **significant**, and waits for approval, if any of these is true:

- The goal deadline or target proficiency changes.
- A topic is added, removed or skipped.
- More than 3 sessions move, or any session moves by more than 3 days.
- Total remaining planned time changes by more than 10%.
- The projected finish date passes the deadline.

Smaller changes apply automatically only if the learner turned on automatic minor adjustments. Every change, automatic or approved, records its reason and evidence. Changes never exceed approved availability or daily limits.

## 7. Non-functional requirements

These are design targets, not measured results.

| Area | Target |
|---|---|
| API latency | p95 under 300 ms for non-AI reads |
| Grounded answer | First token under 4 s, p95 |
| Voice turn | Learner stops speaking to first audio under 3 s, p95 |
| Ingestion | 20-page PDF indexed under 3 minutes when the provider is healthy |
| Upload | 25 MB per file by default, configurable |
| Durability | A worker crash loses no completed workflow step |
| Accessibility | WCAG 2.2 AA: keyboard operation, contrast, reduced motion, captions in interviews |
| Language | English UI in the MVP; learner input may use Indian languages the provider supports |

## 8. Out of scope for the MVP

Native mobile apps, payments, instructor roles, social features, SSO and execution of learner-submitted code. Coding answers are reviewed against a rubric and labelled "Reviewed, not executed" (decision D-012). WhatsApp reminders were added on 25 December 2026.

## 9. Final acceptance scenario

Goal: "Become a Production-Ready AI Engineer in 30 Days." All 15 steps in [DEMO_CHECKLIST.md](DEMO_CHECKLIST.md) must work with persistent data and real integrations. This goal is itself a test of FR-03: the system must state plainly what 30 days at the learner's stated hours can and cannot achieve.
