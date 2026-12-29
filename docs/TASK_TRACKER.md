# Task Tracker

> This is an early design from the start of the project, and the app changed while we built it. For how DoneLoop works today, read the [technical overview](TECHNICAL_OVERVIEW.md).

Statuses: Not Started, In Progress, Blocked, Completed, Needs Review.

| ID | Stage | Description | Status | Depends on | Files changed | Acceptance criteria | Notes | Known issues | Manually verified |
|---|---|---|---|---|---|---|---|---|---|
| T-001 | 0 | Inspect repository and machine | Completed | – | PROJECT_STATUS.md, docs/ENVIRONMENT_AND_DEPLOYMENT.md | Existing state recorded | Folder was empty | Docker missing | Yes |
| T-002 | 0 | Research integrations and versions | Completed | T-001 | docs/SARVAM_INTEGRATION.md, docs/DECISION_LOG.md | Official sources read; gaps listed | Documentation only | No live calls made | Yes |
| T-003 | 0 | Write documentation pack and trackers | Completed | T-002 | docs/, trackers | Consistent; owner approves | 16 documents | – | Link and coverage check |
| T-004 | 0 | Visual design in dark and light, desktop and phone | Needs Review | T-003 | docs/UI_UX_SPECIFICATION.md, design canvas | Owner approves the look | Contrast and markup checked by script | Not yet viewed in a browser | No |
| T-101 | 1 | Workspace, TypeScript, lint and build setup | Not Started | T-004 | – | Clean install, type check, lint and build pass | – | – | No |
| T-102 | 1 | Compose file for local services | Not Started | T-101 | – | All services healthy on documented ports | – | – | No |
| T-103 | 1 | API, worker and AI service skeletons with health checks | Not Started | T-102 | – | Readiness reflects real dependencies | – | – | No |
| T-104 | 1 | Design tokens and themes | Not Started | T-101 | – | Contrast passes in both themes | – | – | No |
| T-105 | 1 | Component library | Not Started | T-104 | – | Keyboard use and all states checked | – | – | No |
| T-106 | 1 | Application shell, navigation and routes | Not Started | T-105 | – | Works at 360, 768 and 1440 px | – | – | No |
| T-107 | 1 | Stage 1 verification and tracker update | Not Started | T-106 | – | Exit criteria met | – | – | No |
| T-200 | 2 | Auth, model gateway, sequential core, onboarding (split into tasks when the stage is planned) | Not Started | T-107 | – | Roadmap exit criteria | – | – | No |
| T-300 | 3 | Goals, syllabus, scheduler, approval (split into tasks when the stage is planned) | Not Started | T-200 | – | Roadmap exit criteria | – | – | No |
| T-400 | 4 | Agent harness (split into tasks when the stage is planned) | Not Started | T-300 | – | Roadmap exit criteria | – | – | No |
| T-500 | 5 | Document Manager, ingestion, cited answers (split into tasks when the stage is planned) | Not Started | T-400 | – | Roadmap exit criteria | – | – | No |
| T-600 | 6 | Learning Studio and Doubt Centre (split into tasks when the stage is planned) | Not Started | T-500 | – | Roadmap exit criteria | – | – | No |
| T-700 | 7 | Workspace, assessments, mastery (split into tasks when the stage is planned) | Not Started | T-600 | – | Roadmap exit criteria | – | – | No |
| T-800 | 8 | Voice interviews (split into tasks when the stage is planned) | Not Started | T-700 | – | Roadmap exit criteria | – | – | No |
| T-900 | 9 | Adaptation (split into tasks when the stage is planned) | Not Started | T-800 | – | Roadmap exit criteria | – | – | No |
| T-1000 | 10 | Control Tower (split into tasks when the stage is planned) | Not Started | T-900 | – | Roadmap exit criteria | – | – | No |
| T-1100 | 11 | Notifications, settings, reports (split into tasks when the stage is planned) | Not Started | T-1000 | – | Roadmap exit criteria | – | – | No |
| T-1200 | 12 | Integration, testing, deployment (split into tasks when the stage is planned) | Not Started | T-1100 | – | Roadmap exit criteria | – | – | No |
| H-01 | Day 1 | App foundation, glass design, Sarvam connection | Needs Review | T-004 | apps/, packages/shared | Runs with one command; both themes; phone layout; live Sarvam reply | 22 tests pass; checked in Chrome at 390, 768 and 1360 px | – | Yes |
| H-02 | Day 2 | Goal, syllabus, schedule; documents with cited answers | Needs Review | H-01 | apps/, packages/shared | Plan fits or says why not; every answer has a checked source or says not found | 50 tests; live journey in Chrome | "Not found" takes 2 to 15 s because of the second look | Yes |
| H-03 | Day 2 | Desktop redesign, assistant with previews, Document Manager | Needs Review | H-02 | apps/, packages/shared | Nothing is saved before the learner accepts; works in both themes and on phones | 58 tests; Chrome at 390, 1100 and 1440 px with a simulated Sarvam; 6 requests checked with real Sarvam | An approved plan cannot be changed yet (Day 4) | Yes |
| H-04 | Day 2 | Solid desktop look, chat handle, progress charts, downloads | Needs Review | H-03 | apps/, packages/shared | Charts use only recorded study; every download opens with real data | 59 tests; Chrome at 390, 1100 and 1440 px with a simulated Sarvam | Mastery graph needs quiz results (Day 4) | Yes |
| H-05 | Days 3 and 4 | Topic checks by quiz and voice, plan changes, understanding graph, reminders, sample learner | Needs Review | H-04 | apps/, packages/shared | The answer key never leaves the server early; only proven ideas count; nothing changes before the learner accepts; no reminder without a confirmed address | 75 tests; two journeys in Chrome with a fake microphone and simulated Sarvam; three small live runs | No real voice, inbox or phone tried yet | Yes |
| H-06 | Days 3 and 4 | Accounts, practice tests, ReAct assistant, voice mode, second sample learner | Needs Review | H-05 | apps/, packages/shared | A guest keeps their work; the answer key never leaves early; figures come only from a lookup; voice asks before it acts | 97 tests; journeys in Chrome with simulated speech; 18 live assistant requests | No password reset; no real voice tried yet | Yes |
| H-07 | Day 5 | Control Tower with step flow, live view and planned failures; account menu; resizable chat | Needs Review | H-06 | apps/, packages/shared | Only recorded steps are drawn; a planned failure hits one learner once; recovery uses the ordinary code | 105 tests; Chrome at 390, 1100 and 1440 px; 8 live requests, 7 of them hit by a planned failure | Long runs need scrolling | Yes |
| H-08 | Day 5 | Second opinion with Prism, translation with Mayura, Odia, new README | Needs Review | H-07 | apps/, packages/shared, README.md | A doubt lowers a mark and never raises one; a check survives without Prism; translated sentences keep their sources | 107 tests; journey in Chrome at 390 and 1440 px with a simulated Sarvam; small live runs of both models | Translation quality was not reviewed by native speakers | Yes |
