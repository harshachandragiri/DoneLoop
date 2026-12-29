# Workflow Design

> This is an early design from the start of the project, and the app changed while we built it. For how DoneLoop works today, read the [technical overview](TECHNICAL_OVERVIEW.md).

How the engine works is in [AGENT_ARCHITECTURE.md](AGENT_ARCHITECTURE.md). This file defines each workflow. In the diagrams, `[A]` is an agent, `[S]` a deterministic service and `[H]` a human approval.

## 1. Registry

| Key | Trigger | Stage |
|---|---|---|
| `onboarding.turn` | Learner message | 2 |
| `syllabus.generate` | Profile approved, or regenerate | 3 |
| `schedule.build` | Syllabus approved, or settings changed | 3 |
| `document.ingest` | Upload complete, or reprocess | 5 |
| `syllabus.extract` | Learner picks an indexed PDF | 5 |
| `document.answer` | Document question | 5 |
| `doubt.answer` | Doubt submitted | 6 |
| `notes.generate` | Learner request | 7 |
| `assessment.generate` | Learner request, or scheduled evaluation | 7 |
| `assessment.evaluate` | Attempt submitted | 7 |
| `interview.evaluate` | Interview ended | 8 |
| `plan.adapt` | New evidence, missed session, or weekly evaluation | 9 |
| `report.generate` | Learner request or weekly schedule | 11 |

Live interview turns are not a workflow. They are a low-latency session loop (section 8) that publishes the same execution events.

## 2. Onboarding and feasibility

```mermaid
flowchart LR
  M[Learner message] --> Q["[A] Onboarding Interviewer"]
  Q -->|information missing| R[Ask next question]
  Q -->|complete| F["[S] Feasibility calculator"]
  F -->|realistic| H["[H] Approve profile"]
  F -->|unrealistic| E["[A] Feasibility Explainer"] --> H
  H --> P["[S] Persist profile, goal, availability"]
```

- Required fields are checked by code, so the interviewer cannot declare onboarding complete early.
- The question limit is 12. After that, remaining fields appear as a form.
- **Fallback:** if the model is unavailable, the whole flow continues as a form.
- The skill check is 3 to 5 short questions and records a self-reported level plus a measured estimate, shown separately.

## 3. Syllabus

```mermaid
flowchart LR
  P[Approved profile] --> C["[A] Curriculum Designer"]
  C --> V["[S] Validate: schema, cycles, sizes, hours"]
  V -->|invalid| C
  V -->|valid| D["[S] Save draft"] --> H["[H] Review and edit"]
  H --> B["[S] Activate"] --> S[schedule.build]
```

Large syllabi are generated as an outline first, then each module's topics in parallel (maximum 4), then joined and validated. One repair attempt is allowed.

## 4. Schedule

`[S] Load inputs → [S] Scheduler → feasible? → [S] Save proposal → [H] Approve → [S] Activate`

An infeasible result returns the shortfall report and options. There is no model call in this workflow.

## 5. Document ingestion

```mermaid
flowchart LR
  U[Upload complete] --> V["[S] Validate"]
  V -->|rejected| X[Rejected with reason]
  V --> D{Duplicate?}
  D -->|yes| K[Offer existing document]
  D -->|no| E["[S] Extract, in ranges of 20 pages"]
  E --> N["[S] Normalise pages"] --> C["[S] Chunk"] --> M["[S] Embed in batches"] --> I["[S] Index"]
```

Detail and failure handling: [DOCUMENT_INTELLIGENCE.md](DOCUMENT_INTELLIGENCE.md).

## 6. Grounded answer

```mermaid
flowchart LR
  Q[Question] --> P["[S] Permission and scope"]
  P --> R1["[S] Vector search"] & R2["[S] Keyword search"]
  R1 & R2 --> F["[S] Fuse and rank"]
  F -->|insufficient| N[Not supported by your documents]
  F -->|sufficient| A["[A] Grounded Answerer"] --> C["[S] Verify citations"]
  C -->|valid| O[Answer with citations]
  C -->|invalid| A
  C -->|still invalid| N
```

For doubts, "not supported" may continue to a general explanation, clearly labelled as not from the learner's documents.

## 7. Assessment

**Generate:** `[S] Select topics and mix → [A] Question Author (parallel per topic) → [S] Validate, remove duplicates, check source refs → [S] Save`

**Evaluate:**

```mermaid
flowchart LR
  S[Submitted] --> G["[S] Grade MCQ"] & L["[A] Evaluate open answers, in parallel"]
  L --> V["[S] Verify quotes and score ranges"]
  G & V --> A["[S] Aggregate"] --> E["[S] Record evidence"] --> M["[S] Recalculate mastery"] --> D[plan.adapt]
```

If an answer cannot be evaluated, its result is "Evaluation failed, retry available". The attempt has no final score until every answer is evaluated.

## 8. Interview session loop

`listening → transcribing → thinking → speaking → listening`, with `paused`, `reconnecting` and `ended`.

- The server owns the state and saves each turn before the next begins, so a dropped connection resumes at the last turn.
- Each interviewer turn sees the topic plan, remaining time, a running summary and recent turns. It chooses to probe deeper, clarify, simplify or move on, and records which.
- Speaking over the interviewer stops playback.
- **Degraded modes, always shown to the learner:** speech synthesis fails → text questions; transcription fails → typed answers.
- At the end, `interview.evaluate` scores six dimensions: conceptual understanding, technical accuracy, depth, practical application, communication clarity, improvement areas. Communication is judged on clarity of explanation, never accent or fluency, and does not affect topic mastery.

## 9. Adaptation

```mermaid
flowchart LR
  T[Trigger, debounced 60 s per goal] --> G["[S] Gap detector"]
  G -->|no gap| Z[End]
  G --> A["[A] Adaptation Advisor"] --> S["[S] Scheduler: candidate plan"]
  S --> D["[S] Diff and significance"]
  D -->|minor and allowed| P["[S] Apply"]
  D -->|significant| H["[H] Approve"] --> P
  P --> L["[S] Record reason, notify"]
```

Only one adaptation runs per goal at a time. If new evidence arrives while a proposal waits, the proposal becomes stale and is rebuilt.

## 10. Failure scenarios for the Control Tower

| Injected fault | Applied to | Expected result |
|---|---|---|
| API timeout | Model or document call | Retries with backoff, then success or fallback |
| HTTP 500 | Provider call | Same; circuit opens if it continues |
| Invalid JSON | Agent output | One repair attempt, then fallback or failure |
| Empty retrieval | `document.answer` | "Not supported" result; no retry |
| Malformed document | `document.ingest` | Permanent failure, no retry, reason shown |
| Model failure | Primary model | Fallback model, marked as such |

Faults are injected at the integration boundary, so real recovery code runs. Every affected attempt is labelled `injected_fault`. Injection requires `FAULT_INJECTION_ENABLED=true` and an operator account, affects only the chosen run, and is refused in production.
