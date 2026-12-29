# System Architecture

> This is an early design from the start of the project, and the app changed while we built it. For how DoneLoop works today, read the [technical overview](TECHNICAL_OVERVIEW.md).

## 1. Overview

A modular monolith with one specialised service.

```mermaid
flowchart TB
  B[Browser: React app] -->|REST, WebSocket| API[NestJS API]
  B -->|signed upload and download| S3[(S3 storage)]
  API --> PG[(PostgreSQL + pgvector)]
  API --> R[(Redis)]
  R --> W[NestJS worker]
  W --> PG
  W --> S3
  W -->|private HTTP| AI[FastAPI AI service]
  AI --> S3
  AI -->|Document AI| SV[Sarvam]
  API -->|speech, interview chat| SV
  W -->|chat, embeddings| SV
  W --> M[SMTP]
  API & W & AI -.traces.-> O[OTLP collector, Langfuse]
```

| Process | Responsibility |
|---|---|
| `web` | Interface only. Holds no secrets and no business rules |
| `api` | Auth, REST, WebSocket, live interview sessions |
| `worker` | Same codebase as `api`, second entry point: workflows, notifications, reports |
| `ai-service` | Document inspection, conversion, extraction and chunking. Stateless, no database |

The worker is separate from the API so that long jobs and Playwright cannot slow requests. It is not a separate codebase.

## 2. Repository

```
DoneLoop/
  apps/
    web/            React, Vite
    api/            NestJS: src/main.ts (API), src/worker.ts (worker)
    ai-service/     FastAPI
  packages/
    shared/         Zod schemas, API and event contracts
    agent-core/     Workflow engine, no framework dependencies
    integrations/   Sarvam, storage, email, Langfuse adapters
  infrastructure/   docker/  database/  deployment/
  docs/  scripts/  tests/
```

Dependencies point one way: `web → shared`; `api → agent-core, integrations, shared`; `integrations, agent-core → shared`. A lint rule enforces this. Python contracts are generated from the JSON Schema of the shared Zod schemas.

## 3. Backend modules

| Module | Owns | Depends on |
|---|---|---|
| `platform` | Config, database, queue, storage, logging, health | – |
| `identity` | Users, sessions, profile, preferences, availability | platform |
| `ai-gateway` | Model calls, prompts, budgets, circuit breakers, cost | platform |
| `orchestration` | Engine adapters, runs, approvals, events | platform, ai-gateway |
| `goals` | Goals, onboarding, feasibility, syllabus | identity, orchestration |
| `scheduling` | Scheduler, sessions, plan changes | goals |
| `knowledge` | Folders, documents, ingestion, retrieval, citations | orchestration |
| `learning` | Studio, doubts, notes, flashcards | goals, knowledge |
| `assessment` | Questions, attempts, evaluation | goals, knowledge |
| `interview` | Voice sessions and reports | assessment |
| `mastery` | Evidence, scores, states | goals |
| `adaptation` | Gap detection, proposals | mastery, scheduling |
| `notifications`, `reporting` | Delivery, PDFs | reads others through their services |
| `control-tower` | Run queries, metrics, fault injection | orchestration |
| `audit` | Both audit logs | platform |

A module reads another module's data only through its exported service. Assessment and interview publish `evidence.recorded`; mastery and adaptation listen, which avoids a dependency cycle.

## 4. Key flows

**Model-backed request.** API checks ownership and budget → creates the run → returns `202` → worker executes → events are saved, then published through Redis → Socket.IO delivers them → client reconciles with REST if it sees a sequence gap.

**Live interview.** Browser audio → API socket → Sarvam realtime speech-to-text → interviewer model, streamed → sentence-sized text to speech → audio to browser. It runs in the API process to avoid queue delay. Each turn is saved before the next begins. The Sarvam key never reaches the browser.

**Upload.** Browser → signed upload to quarantine → API verifies → object moved to its permanent key → ingestion run.

## 5. Technology

Versions were current in the npm, PyPI and GitHub registries on 2026-12-25. Exact versions are locked in Stage 1.

| Area | Choice |
|---|---|
| Runtime | Node 22.22+, Python 3.12 in the container |
| Language | TypeScript **6.0.3**, not 7 (D-004) |
| Web | React 19, Vite 8, Tailwind 4, React Flow 13, TanStack Query 5, Zustand 5, Recharts 3, React Router 8 |
| API | NestJS 12, Socket.IO 4, BullMQ 6, Zod 4 |
| Data | PostgreSQL 17, pgvector 1.0, Drizzle ORM 0.45 (D-003) |
| AI service | FastAPI, pypdf, LibreOffice headless |
| Storage | SeaweedFS locally, any S3-compatible service when deployed (D-005) |
| Tooling | pnpm workspaces, Turborepo, Vitest, Playwright |

PyMuPDF is excluded because its licence is AGPL or commercial.

## 6. Scaling limits

Designed for one server and hundreds of users. The API and worker can each run several instances. Interviews need sticky sessions. Vector search on Postgres is expected to suffice well past MVP size. No further services are planned.
