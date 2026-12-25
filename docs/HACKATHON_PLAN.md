# Hackathon Plan

**Event:** Sarvam Year-End Hackathon, 25 to 30 December 2026. **Track:** Learn a New Skill.
**Deadline:** 12 AM IST on 30 December, so 29 December is the last full day.

This plan takes priority over the 12-stage roadmap until submission. The other documents describe the full product and remain the direction afterwards.

## Rules that shape the work

From the official [FAQ](https://www.sarvam.ai/year-end-hackathon/faq) and [event page](https://www.sarvam.ai/year-end-hackathon), read on 25 December:

- Judges' review is 90% of the score. The leaderboard is 10%.
- At least one Sarvam product is required. Criteria for the judges' review are not published there.
- Leaderboard points need a public GitHub repository. They count progress, Sarvam products used, days with commits, Indian languages, live link, demo video, README, posts and a feedback form. The 100-point limit was removed on 25 December.
- Final submission details are announced on Discord, separately from the leaderboard form.

## The story

You finished it, but can you prove it? Upload → cited answer → quiz with confidence → gap found → new plan → teach it back aloud → mastery rises. Then break the AI on purpose and watch it recover.

## Schedule

| Day | Build | Status |
|---|---|---|
| 25 Dec | App foundation, glass design, Sarvam connection | Built, live Sarvam calls work |
| 26 Dec | Goal, syllabus, schedule; PDF upload with cited answers | Built and checked live on 25 December |
| 27 Dec | Teach back by voice, with a typed backup | Built on 25 December. Live speech checked with synthetic speech, not yet with a person |
| 28 Dec | Quiz with confidence, mastery vessels, plan change, what-if slider | Built on 25 December. Live quiz checked on two topics |
| 29 Dec | Control Tower with failure recovery, deployment, video, submission by evening | Control Tower built on 25 December. The rest is not started |

## Changes for the deadline

| Full design | Hackathon build | Returns when |
|---|---|---|
| Docker, separate Postgres | Postgres with pgvector embedded in the app for development (PGlite), hosted Postgres when deployed. Same schema and migrations | Not needed |
| Redis and BullMQ | Workflow state in Postgres, run inside the API process | More than one server is needed |
| Python service | Sarvam Document AI called from TypeScript. PDF, PNG and JPG only | DOCX and PPTX are added |
| S3 storage | Originals stored in Postgres, with a size limit | Large files are supported |
| Accounts with password reset and email checks | Email and password accounts, or a private guest session. No reset yet | After the hackathon |
| Langfuse, OpenTelemetry | Model calls recorded in Postgres and shown in the Control Tower | After the hackathon |

The desktop redesign, assistant panel and document folders were added on 25 December at the owner's request.

Added on 25 December at the owner's request: a check gates "done" with a pass mark the learner sets, daily reminders by email and WhatsApp, and a sample learner. Email had been cut from this plan and is back. WhatsApp was out of scope before.

Also added on 25 December at the owner's request: accounts, a second sample learner, practice tests over several topics, an assistant that answers anything through a ReAct loop, and hands-free voice mode.

Also cut: mind maps, flashcards, replay, coding challenges and the proof page. Their pages are left out of the navigation.
