# Observability Specification

> This is an early design from the start of the project, and the app changed while we built it. For how DoneLoop works today, read the [technical overview](TECHNICAL_OVERVIEW.md).

## 1. Four records, four purposes

| Record | Store | Answers | Audience |
|---|---|---|---|
| Execution history | Postgres | What did this run do? | Learner and operator, through the Control Tower |
| LLM traces | Langfuse | How do prompts and models perform? | Developers |
| Application traces | OpenTelemetry | Where was time spent? | Developers |
| Logs | JSON on stdout | What happened in this process? | Developers |

The Control Tower reads only Postgres. It keeps working if Langfuse is down, and its figures match stored history.

## 2. Correlation

`correlationId` starts at the request. `runId`, `stepKey`, `attemptNo` and `traceId` are added as work proceeds. W3C `traceparent` is passed through HTTP, stored in BullMQ job data and forwarded to the AI service, so one trace covers web request, worker and Python.

## 3. Tracing

- One OpenTelemetry provider per process, with two exporters: Langfuse receives only model-related spans, and an OTLP endpoint receives application spans.
- Langfuse's JavaScript and Python SDKs are built on OpenTelemetry. A second provider must not be registered, or spans are lost or duplicated.
- Span attributes follow the same allow-list as logs. Langfuse receives model, tokens, cost, latency, prompt version and validation result. Prompt and completion text is sent only if `LANGFUSE_CAPTURE_CONTENT=true`, which is for synthetic data in development.

## 4. Metrics

| Metric | Definition |
|---|---|
| Success rate | Succeeded ÷ (succeeded + failed). Cancelled and waiting runs are excluded |
| Failure rate | Failed ÷ (succeeded + failed) |
| Retry count | Step attempts beyond the first |
| Recovery count | Steps that succeeded after at least one failed attempt or by fallback |
| Run duration | Finish minus start. Time waiting for approval is shown separately |
| Latency | p50 and p95 per model and step |
| Token usage | As reported by the provider. If not reported, shown as unknown, not estimated |
| Model cost | Tokens or units × the price version in force at the time |

Injected faults and replays are excluded by default and can be included with a filter.

Cost is stored in the smallest practical unit of the provider's billing currency with a `price_version`. Currencies are never added together. Prices are in a versioned configuration file, because they change.

## 5. Logs

Fields: `time`, `level`, `service`, `env`, `msg`, `correlationId`, `traceId`, `userRef`, `runId`, `stepKey`, `errorClass`, `errorCode`, `durationMs`.

`userRef` is a keyed hash, not the user id or email. Redaction covers `authorization`, `cookie`, `password`, `token`, `api-subscription-key`, signed URL queries and request bodies. A test asserts that known secrets do not reach log output.

## 6. Health and alerts

- `/health/live`: the process responds. `/health/ready`: Postgres, Redis and storage respond. AI provider state is reported but does not fail readiness.
- Alert conditions for deployment: failure rate above 10% over 15 minutes, oldest queued job above 5 minutes, circuit open above 5 minutes, daily spend above 80% of budget.
