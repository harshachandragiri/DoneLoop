# Agent Tracker

> This is an early design from the start of the project, and the app changed while we built it. For how DoneLoop works today, read the [technical overview](TECHNICAL_OVERVIEW.md).

Design: [AGENT_ARCHITECTURE.md](AGENT_ARCHITECTURE.md) and [WORKFLOW_DESIGN.md](WORKFLOW_DESIGN.md).

## Agents

| Agent | Tools | Stage | Prompt version | Evaluated | Status |
|---|---|---|---|---|---|
| Onboarding Interviewer | none | 2 | – | No | Not Started |
| Feasibility Explainer | none | 2 | – | No | Not Started |
| Curriculum Designer | none | 3 | – | No | Not Started |
| Syllabus Extractor | `document.read` | 5 | – | No | Not Started |
| Grounded Answerer | `knowledge.search` | 5 | – | No | Not Started |
| Tutor | `knowledge.search`, `learning.context` | 6 | – | No | Not Started |
| Notes Author | `knowledge.search` | 7 | – | No | Not Started |
| Question Author | `knowledge.search` | 7 | – | No | Not Started |
| Answer Evaluator | none | 7 | – | No | Not Started |
| Voice Interviewer | none | 8 | – | No | Not Started |
| Interview Evaluator | none | 8 | – | No | Not Started |
| Adaptation Advisor | `learning.context` | 9 | – | No | Not Started |

## Workflows

| Workflow | Trigger | Stage | Failure paths verified | Status |
|---|---|---|---|---|
| `onboarding.turn` | Learner message | 2 | No | Not Started |
| `syllabus.generate` | Profile approved, or regenerate | 3 | No | Not Started |
| `schedule.build` | Syllabus approved, or settings changed | 3 | No | Not Started |
| `document.ingest` | Upload complete, or reprocess | 5 | No | Not Started |
| `syllabus.extract` | Learner picks an indexed PDF | 5 | No | Not Started |
| `document.answer` | Document question | 5 | No | Not Started |
| `doubt.answer` | Doubt submitted | 6 | No | Not Started |
| `notes.generate` | Learner request | 7 | No | Not Started |
| `assessment.generate` | Learner request, or scheduled evaluation | 7 | No | Not Started |
| `assessment.evaluate` | Attempt submitted | 7 | No | Not Started |
| `interview.evaluate` | Interview ended | 8 | No | Not Started |
| `plan.adapt` | New evidence, missed session, or weekly evaluation | 9 | No | Not Started |
| `report.generate` | Learner request or weekly schedule | 11 | No | Not Started |
