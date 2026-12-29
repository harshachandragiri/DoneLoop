# Integration Tracker

> This is an early design from the start of the project, and the app changed while we built it. For how DoneLoop works today, read the [technical overview](TECHNICAL_OVERVIEW.md).

"Documentation checked" means official pages were read. "Live tested" means an authenticated call succeeded.

| Integration | Use | Documentation checked | Live tested | Stage | Status |
|---|---|---|---|---|---|
| Sarvam chat, `sarvam-105b` | Reasoning, evaluation | 2026-12-25 | Yes, 2026-12-25 | 2 | Completed |
| Sarvam chat, `sarvam-105b-conversations` | Interviewer | 2026-12-25 | No | 8 | Not Started |
| Sarvam chat, `gemma4` | Image questions | 2026-12-25 | No | 5 | Not Started |
| Sarvam embeddings | Retrieval | 2026-12-25 | Yes, 2026-12-25 | 5 | Completed |
| Sarvam Document AI Parse | Extraction | 2026-12-25 | Yes, 2026-12-25, PDFs of 2 and 3 pages | 5 | In Progress |
| Sarvam speech to text | Voice questions, interviews | 2026-12-25 | No | 6, 8 | Not Started |
| Sarvam Prism, `sarvam-prism` | Second opinion on explanations | 2026-12-25 | Yes, 2026-12-25 | 8 | Completed |
| Sarvam translate, `mayura:v1` | Answers and quiz questions in the learner's language | 2026-12-25 | Yes, 2026-12-25, ten Indian languages | 6 | Completed |
| Sarvam text to speech | AI student, read aloud | 2026-12-25 | Yes, 2026-12-25 | 8 | Built with the REST call |
| Langfuse | LLM traces | Partly: hosting and plan only | No | 2 | Not Started |
| OpenTelemetry | Application traces | No | No | 2 | Not Started |
| S3 storage, SeaweedFS | Files | Partly: signed URLs, licence | No | 5 | Not Started |
| SMTP | Email reminders | Standard protocol | Local stand-in only | 2, 11 | Built, needs credentials |
| Twilio WhatsApp | Reminders | 2026-12-25. The sandbox needs each person to join again every three days, and free text works only within 24 hours of their last message | Local stand-in only | 11 | Built, needs credentials and an approved template |

## Release gates

| Gate | Confirmed by | Date |
|---|---|---|
| Sarvam training opt-out enabled | – | – |
| Sarvam document retention confirmed in writing | – | – |
