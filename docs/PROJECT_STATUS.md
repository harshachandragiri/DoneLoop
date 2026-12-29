# Project Status

> This is an old planning record from 25 December 2026. For what is built today, read the [README](../README.md) and the [changelog](CHANGELOG.md).

Last updated: 2026-12-25

**Current work:** [hackathon plan](HACKATHON_PLAN.md), Day 2 of 5. The stages below resume afterwards.

**Built on 25 December:** workspace, API, database with migrations, private guest sessions, Sarvam client with retries and output checking, app shell, dark and light themes, phone layout, Overview and Settings.

**Also built on 25 December (planned for the 26th):** goal to syllabus, feasibility check with choices, approval, day-by-day schedule, document upload, cited answers in English and Hindi, honest "not found", spending limits, and a simulated Sarvam for free testing.

**Added the same day at the owner's request:** desktop redesign with 3D glass, an assistant panel with previews, and a Document Manager with folders.

**Also built on 25 December (planned for the 27th and 28th):** topic checks (quiz with confidence, then explaining it back by voice or typing), a pass mark set by the learner, preparation help, changes to a running plan with a what-if slider, the understanding graph, a microphone in the chat, daily reminders by email and WhatsApp, and a sample learner.

**Added after that at the owner's request:** accounts, practice tests over several topics, an assistant that answers anything through a ReAct loop, hands-free voice mode, and a second sample learner.

**Control Tower:** built on 25 December, with the flow of steps, live view and failure recovery. Email is connected on the owner's machine; no message has been sent yet.

**Prism, Mayura and Odia:** added on 25 December for a second opinion on explanations and for reading answers and quiz questions in ten Indian languages.

**Live:** https://129-225-97-136.sslip.io since 25 December, on a free 1 GB Oracle Cloud server with PostgreSQL 16.

**Checked:** 107 automated tests; 26 assistant requests against live Sarvam; the full journey in Chrome against live Sarvam with a 2-page PDF; phone widths; both themes on the schedule.

**Not verified:** a real person's voice and microphone (voice mode was run in Chrome with simulated speech), password reset (not built), reminders to a real inbox or phone (tested against local stand-ins only), quiz quality beyond two live topics, scanned or handwritten documents, long PDFs against live Sarvam, answers in Indian languages other than Hindi, many visitors at once on the live site.

| Stage | Status |
|---|---|
| 0 Documentation and architecture | Completed |
| 1 Frontend foundation | In Progress |
| 2 Authentication and onboarding | Not Started |
| 3 Goals, syllabus, scheduling | Not Started |
| 4 Agent harness | Not Started |
| 5 Document Manager | Not Started |
| 6 Learning Studio and Doubt Centre | Not Started |
| 7 Knowledge Workspace and assessments | Not Started |
| 8 Voice Interview Studio | Not Started |
| 9 Adaptive engine | Not Started |
| 10 Agent Control Tower | In Progress |
| 11 Notifications, settings, reports | Not Started |
| 12 Integration and testing | Not Started |

## Blockers

| Blocker | Blocks | Owner |
|---|---|---|
| SMTP and Twilio credentials | Real reminders | Project owner |
| Sarvam training opt-out | Uploading private documents | Project owner |
