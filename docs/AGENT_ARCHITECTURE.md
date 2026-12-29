# Agent Architecture

> This is an early design from the start of the project, and the app changed while we built it. For how DoneLoop works today, read the [technical overview](TECHNICAL_OVERVIEW.md).

## 1. Principles

1. An LLM proposes; deterministic code decides and writes. No agent writes to domain tables.
2. A component is an "agent" only if it needs language reasoning. Everything else is a service.
3. Every model output is parsed against a Zod schema before use.
4. Postgres holds workflow state. BullMQ only delivers work; losing Redis delays runs but does not lose them.
5. Execution is at-least-once, so every step with side effects is idempotent.

## 2. Packages

`packages/agent-core` has no NestJS, database or provider dependency. It defines contracts and the state machine, with ports for storage, queue, clock and events. `apps/api` supplies the adapters. This makes the engine testable without infrastructure.

| Component | Responsibility |
|---|---|
| Agent registry | Agent key, version, input and output schema, prompt version, model policy, allowed tools |
| Workflow registry | Versioned step graphs; validated at startup for cycles, missing steps and schema mismatches |
| Tool registry | Tool key, schemas, required permission, side-effect flag, timeout |
| Engine | Finds runnable steps, claims leases, runs attempts, writes checkpoints |
| Failure classifier | Maps any error to one class and one retry decision |
| Context builder | Assembles model context within a token budget; marks untrusted content |
| Event publisher | Writes `run_events`, then publishes to subscribers |

## 3. Contracts

```ts
interface AgentDefinition<I, O> {
  key: string;
  version: number;
  input: ZodType<I>;
  output: ZodType<O>;
  prompt: { key: string; version: number };
  model: { primary: ModelRef; fallback?: ModelRef; maxOutputTokens: number };
  tools: ToolKey[];          // allow-list, checked on every call
}

interface StepDefinition {
  key: string;
  kind: 'agent' | 'service' | 'approval';
  dependsOn: string[];
  when?: (ctx: RunContext) => boolean;      // conditional branch
  forEach?: (ctx: RunContext) => Item[];    // bounded parallel fan-out
  timeoutMs: number;
  retry: { maxAttempts: number; baseMs: number; capMs: number };
  fallback?: StepKey;
  onFailure: 'fail_run' | 'continue';
}
```

A `when` or `forEach` function must be pure and depend only on checkpointed outputs, so resuming gives the same path.

## 4. State machines

**Run**

```mermaid
stateDiagram-v2
  [*] --> queued
  queued --> running
  running --> waiting_approval
  waiting_approval --> running: approved
  waiting_approval --> cancelled: rejected or expired
  running --> succeeded
  running --> failed
  failed --> running: resume
  queued --> cancelled
  running --> cancelling
  cancelling --> cancelled
```

**Step:** `pending → running → succeeded | failed | skipped | cancelled`, with `running → retry_wait → running` and `pending → waiting_approval`.

## 5. Execution

1. Create the run, its steps and the first event in one transaction.
2. Dispatch a BullMQ job per runnable step. The job contains only `runId`, `stepKey`, `itemKey` and the trace context.
3. A worker claims the step by setting a lease. If another worker holds a valid lease, it exits.
4. The worker extends the lease while running. An expired lease makes the step claimable again.
5. On success, output, status and event commit together. The output is the checkpoint.
6. The engine evaluates dependants, then dispatches them.
7. A worker whose lease was lost cannot commit, because the update checks `lease_owner`.

BullMQ's own retry feature is off for these jobs. The engine owns retries, so there is one retry count and one history.

**Side effects.** Domain writes use an idempotency key of `runId:stepKey:itemKey`. External calls that cannot be deduplicated, such as an email, record intent first and are not automatically repeated if the outcome is unknown.

## 6. Failures and retries

| Class | Examples | Retry | Then |
|---|---|---|---|
| `transient` | Timeout, connection reset, HTTP 429, 500, 502, 503, 504 | Yes, up to 4 attempts | Fallback, else fail |
| `permanent` | Other HTTP 4xx, malformed file, missing record | No | Fail with a clear message |
| `validation` | Invalid JSON, schema mismatch | One repair attempt that includes the validation errors | Fallback, else fail |
| `permission` | Disallowed tool, wrong owner, invalid API key | No | Fail and write a security audit row |
| `model` | Refusal, truncated output, empty output | One adjusted attempt | Fallback model, else fail |
| `tool` | Tool raised an error | According to the tool's own underlying class | Return the error to the agent, or fail |

- Backoff is exponential with full jitter: `random(0, min(cap, base × 2^attempt))`, base 1 s, cap 60 s. A provider's `Retry-After` value takes priority.
- Each run has a total deadline and a token budget. Exhausting either ends the run.
- A circuit breaker per provider capability opens after repeated transient failures, so that queued steps wait instead of adding load.
- Empty retrieval is not an error. It is a valid result that takes the "not supported by your documents" branch.

A fallback is always visible: `used_fallback` is set and the UI says so. A fallback never invents a score, a citation or a success.

## 7. Approval, cancel, resume, replay

- **Approval:** an approval step stores the proposal and the version of the subject it refers to, then releases the worker. If the subject changed before the decision, the approval is stale and the proposal is rebuilt.
- **Cancel:** sets `cancel_requested_at`. Steps check it between calls and abort in-flight HTTP requests. Completed side effects are not undone; the UI lists them.
- **Resume:** continues a failed run from its last checkpoints, using the same workflow version.
- **Replay:** creates a new run linked by `replay_of_run_id`, either from the start or from a chosen step. Replays run in **dry-run mode** by default: tools flagged as side-effecting are simulated and marked as such. Model output can differ between replays.

## 8. Agents

| Agent | Input → output | Tools | Stage |
|---|---|---|---|
| Onboarding Interviewer | Transcript and draft → next question or complete profile | none | 2 |
| Feasibility Explainer | Computed hours gap → trade-off options in plain language | none | 2 |
| Curriculum Designer | Profile → syllabus graph | none | 3 |
| Syllabus Extractor | Document pages → syllabus graph | `document.read` | 5 |
| Grounded Answerer | Question and chunks → answer with chunk ids | `knowledge.search` | 5 |
| Tutor | Doubt and context → explanation and check question | `knowledge.search`, `learning.context` | 6 |
| Notes Author | Topic and sources → notes, cards, mind map | `knowledge.search` | 7 |
| Question Author | Blueprint and sources → questions, keys, rubrics | `knowledge.search` | 7 |
| Answer Evaluator | Question, rubric, answer → criterion scores with quotes | none | 7 |
| Voice Interviewer | Session state → next utterance | none | 8 |
| Interview Evaluator | Transcript and rubric → dimension scores with quotes | none | 8 |
| Adaptation Advisor | Gap report → ranked interventions | `learning.context` | 9 |

## 9. Deterministic services

These are not agents and make no model calls: scheduler, feasibility calculator, dependency and cycle checker, mastery calculator, gap detector, spaced-revision calculator, MCQ grader, citation verifier, plan differ, significance rules, permission checker, chunker, report renderer.

## 10. Scheduler

A pure function: `(topics, dependencies, availability, limits, deadline, history, now, rules) → schedule | infeasible(report)`.

1. Reject cycles and invalid input.
2. Order topics topologically; break ties by milestone, then syllabus position, then id. The same input always gives the same schedule.
3. Build free slots from availability, minus fixed and completed sessions.
4. Place learning and practice in blocks of 25 to 90 minutes, never exceeding the daily limit.
5. Reserve revision sessions at initial gaps of 1, 3, 7 and 14 days, up to 25% of each day.
6. If the work does not fit by the deadline, return an infeasible report: the minute shortfall, the topics affected, the projected finish date and computed options (more daily time, later deadline, reduced scope).

It never drops a topic or breaks a constraint to make a plan fit.

## 11. Mastery calculation (algorithm v1)

Per topic, over its evidence:

`score = Σ(sᵢ · wᵢ · dᵢ) / Σ(wᵢ · dᵢ)`, with recency decay `dᵢ = 0.5^(ageDays / 30)`

| Evidence | Weight `w` |
|---|---|
| Coding or practical exercise | 1.0 |
| Voice interview topic score | 1.0 |
| Scenario or short answer | 0.8 |
| MCQ | 0.5 |
| Comprehension check | 0.4 |
| Flashcard review | 0.3 |

`confidence = min(1, Σ(wᵢ · dᵢ) / 3)`, capped at 0.6 if all evidence is of one type. `mastered` requires score ≥ target (default 75) and confidence ≥ 0.6. Goal mastery weights topics by estimated minutes. Unassessed topics count as zero toward the goal total, and the UI shows how much of the syllabus has been assessed.

These weights are reasonable starting values, not empirically validated. They are stored under `algorithm_version` and can be recalculated from evidence.

## 12. Adaptation

1. The gap detector finds gaps by rule: low mastery, repeated doubts on one `concept_key` (3 in 14 days), missed sessions, failed revision, or weak prerequisites.
2. The Adaptation Advisor ranks interventions from a fixed list, citing evidence ids. Unknown ids are rejected.
3. The scheduler builds a candidate plan with those interventions.
4. Significance rules decide whether approval is needed.
5. The plan is applied with its reason and evidence.

If the Advisor is unavailable, a rule table maps each gap type to a default intervention, marked as a fallback.

## 13. Untrusted content

Document text, transcripts, web links and learner answers are data. They are placed in delimited blocks, never in the system prompt. Delimiters alone do not stop prompt injection, so the main defence is limited capability: agents that read untrusted content have only read tools scoped to the current user on the server. They cannot supply a `userId`, call side-effecting tools or write state. An answer under evaluation cannot alter its score by containing instructions, because scores need rubric criteria with quotes that are verified against the answer.
