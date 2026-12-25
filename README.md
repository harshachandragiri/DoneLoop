# DoneLoop

An adaptive AI learning and mastery platform. It turns a learning goal into a plan, checks what the learner actually understands, and adapts the plan until they reach their target.

**Status:** early build for the Sarvam Year-End Hackathon. See the [plan](docs/HACKATHON_PLAN.md) for what works today.

## Run it

Needs Node 22.12 or later. No Docker or database setup.

```bash
corepack enable pnpm
pnpm install
cp .env.example .env    # then set SARVAM_API_KEY
pnpm dev
```

Open http://localhost:55173. Run `pnpm test` and `pnpm typecheck` to check the code. `pnpm dev:offline` runs the app with a simulated Sarvam, so it needs no key and spends no credits.

## Start here

1. [Product requirements](docs/PRODUCT_REQUIREMENTS.md)
2. [System architecture](docs/SYSTEM_ARCHITECTURE.md)
3. [Roadmap and risks](docs/IMPLEMENTATION_ROADMAP.md)
4. [Decisions and resolved conflicts](docs/DECISION_LOG.md)

## Reference

| Area | Documents |
|---|---|
| Data and API | [Database](docs/DATABASE_DESIGN.md), [API](docs/API_SPECIFICATION.md) |
| AI | [Agents](docs/AGENT_ARCHITECTURE.md), [Workflows](docs/WORKFLOW_DESIGN.md), [Sarvam](docs/SARVAM_INTEGRATION.md), [Documents](docs/DOCUMENT_INTELLIGENCE.md) |
| Experience | [UI and UX](docs/UI_UX_SPECIFICATION.md), [Notifications and reports](docs/NOTIFICATION_AND_REPORTING.md) |
| Operations | [Security](docs/SECURITY_AND_RELIABILITY.md), [Observability](docs/OBSERVABILITY_SPECIFICATION.md), [Environment](docs/ENVIRONMENT_AND_DEPLOYMENT.md), [Tests](docs/TEST_PLAN.md) |
| Tracking | [Tasks](TASK_TRACKER.md), [Features](FEATURE_MATRIX.md), [APIs](API_TRACKER.md), [Agents](AGENT_TRACKER.md), [Integrations](INTEGRATION_TRACKER.md), [Bugs](BUG_TRACKER.md), [Changes](CHANGELOG.md), [Demo](DEMO_CHECKLIST.md) |
