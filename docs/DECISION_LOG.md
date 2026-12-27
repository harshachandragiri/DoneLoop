# Decision Log

D-001 to D-015 were **approved** by the owner on 2026-12-25. D-016 was requested by the owner; its details are proposed in the design canvas.

| ID | Decision | Reason | Alternatives rejected |
|---|---|---|---|
| D-001 | Modular monolith with a separate worker and one Python service | Simple to run; isolates heavy work | Microservices |
| D-002 | pnpm workspaces with Turborepo | Strict dependencies, cached builds | npm workspaces, Nx |
| D-003 | **Drizzle ORM 0.45** | Declares vector columns and HNSW indexes in the schema and generates their SQL. Prisma 8 now has typed vectors, but its documentation still sends HNSW indexes to manual SQL, and earlier versions reported these as drift | Prisma 8 |
| D-004 | **TypeScript 6.0.3** | The NestJS CLI depends on `~6.0.2`, and typescript-eslint requires below 6.1 | TypeScript 7.1 |
| D-005 | **SeaweedFS** for local storage | Active, Apache-2.0, S3-compatible with signed URLs | MinIO, archived |
| D-006 | Custom workflow engine on Postgres, with BullMQ for delivery | The blueprint asks for a reusable harness, approvals, replay and per-step history | Temporal (heavy to run), BullMQ Flows alone (Redis as source of truth) |
| D-007 | Sarvam `embeddinggemma-2`, 768 dimensions | Same provider and key, low cost, no model to host. Quality still to be measured | Self-hosted BGE-M3, kept as the backup option |
| D-008 | Opaque server sessions in a cookie | Immediate revocation; works with WebSocket | JWT |
| D-009 | Convert DOCX and PPTX to PDF first | Stable page numbers; PPTX is not confirmed in Sarvam Parse | Sending the originals |
| D-010 | Langfuse Cloud in development, metadata only | Self-hosting adds several heavy services | Self-hosting |
| D-011 | Write tests for scheduler, mastery, engine and isolation in their own stage | Later stages depend on them | All tests in Stage 12 |
| D-012 | Do not execute learner code in the MVP | Safe execution needs a separate sandbox; rubric review is labelled honestly | Running code in a worker container |
| D-013 | Sequential harness core in Stage 2; PDF syllabus moved to Stage 5 | Removes two dependency problems | Moving all of Stage 4 earlier |
| D-014 | `gemma4` for image questions | `sarvam-105b` accepts text only. Provisional until compared | Extracted text only |
| D-015 | Five topic states instead of three | "Not started" and "mastered" also need states | Three states |
| D-016 | Glassmorphism in dark and light themes; Anek typeface; contour-line background | Owner request. Anek covers Latin and Indian scripts in one family | Flat dark interface with Inter |
| D-017 | Follow [HACKATHON_PLAN.md](HACKATHON_PLAN.md) until submission | Building ends at 12 AM IST on 30 December | The 12-stage roadmap |
| D-018 | Embedded Postgres (PGlite) for development; no Redis, Python service or S3 for now | Docker is not installed, and each service adds setup and deployment risk. The schema is unchanged | Waiting for Docker |
| D-019 | Guest sessions instead of accounts for now | Judges can start at once; isolation is unchanged | Registration and login. Extended by D-020 |
| D-020 | Email and password accounts, with guest use kept. Passwords are hashed with scrypt (N 32768, r 8, p 3) and need 10 characters | Several people can use DoneLoop side by side. Node 22 has no built-in Argon2id. A guest keeps their work when they register | Before real users: password reset, email verification, and the 12 characters and Argon2id of the security design |
| D-021 | One assistant that runs a ReAct loop of at most five steps, with tools for records, documents, the DoneLoop guide and previews | One place answers anything. Tools only read, and a change is still only a preview. Figures come from a tool result, checked in code | A question needs more than five steps |
| D-022 | Our own described query layer over eight kinds of records, plus the plan as a whole. No outside query engine | The model picks tables and fields, code checks and runs the choice for one learner, and no SQL is written. Streaks, missed work and proven topics are computed in code, not stored. drizzle-cube (MIT) was the closest fit. WrenAI and QueryWeaver need their own service, QueryWeaver is AGPL, and Vanna is archived. exto-go is proprietary and was not used | Reports across many learners. Then drizzle-cube |
| D-023 | Practice tests over one to five topics never mark a topic as proven | Only a check, which includes explaining it back, shows understanding | Learners ask for it |
| D-024 | Planned failures replace one reply from Sarvam, in one learner's next run only | The recovery shown is the everyday code, so the demo is honest. Nobody else is affected | Never remove the label on the run |
| D-025 | Sarvam Prism gives a second opinion on each explained idea. Below 35% it lowers a full mark to a part mark | In live samples real explanations scored 63% to 97% and wrong or vague ones mostly under 30%. It ignored a request to be marked as perfect. It costs almost nothing and takes under a second. Exact quotes stay the main proof | Real learners are marked down wrongly |
| D-026 | Mayura in everyday style translates on request, sentence by sentence | It keeps technical terms in English, as learners say them. The original stays the source. It costs about ₹2.36 for 1,000 characters | A formal style is wanted |
| D-027 | An account is needed for everything except the sample learners. Replaces guest use in D-019 and D-020 | Personal work belongs to a person who can log out and come back. Judges can still look around at once in a sample | Accounts, front page |
| D-028 | Institutes, with super admin, admin, student and individual roles. A started course becomes the student's ordinary plan | Schedule, checks and progress work unchanged, and a teacher sees results the same day. The cost is one plan at a time | Students need several courses at once |
| D-029 | Course concepts are written once, at publishing, and copied to each student | Results can be counted exactly across a class, and it costs less AI | |
| D-030 | Demo accounts open only by signing in, and each visitor gets a private copy. Replaces the open samples in D-027 | Visitors cannot change each other's data or share one AI limit | |
| D-031 | One `groups` table for every type of institute. Only the words change with the type (class, section, batch), and staff have a separate dashboard | One schema and one set of rules to test, while each place sees its own terms | An institute needs groups inside groups, such as department and section |
| D-032 | The assistant is a graph on LangGraph, with saved checkpoints when it has to ask the person. The model writes SQL over described collections, which code checks and runs in memory on permitted rows only. Replaces the loop in D-021 and the query layer in D-022 | The old layer could not join, compare or work out shares, and answered 8 of 28 hard questions. A query cannot reach another institute, because those rows are never loaded. node-sql-parser reads the queries. exto-go was read for ideas only, and no code was used | More rows than fit in memory for one institute |
| D-033 | A check has 10, 20 or 30 scenario questions, then a hands-free interview with the drawing board open. Its length follows the answers: at least 5 questions, at most 11, and the learner can ask for the last one | The owner found six questions too few to judge a topic. Sets written side by side take about as long as one: 20 questions took 7 seconds and cost about ₹0.25 | Learners do not finish long checks |
| D-034 | Something that waits for the person is shown in one place: the voice box in voice mode, the centre of the room in an interview. It joins the chat or transcript once it is settled | The same choice in the voice box and the chat was confusing. A tap and a spoken yes now do the same thing | Several decisions must wait at once |

## Conflicts found in the blueprint

| Conflict | Resolution |
|---|---|
| AI features in Stages 2 and 3 come before the harness | D-013 |
| PDF syllabus comes before ingestion | D-013 |
| Tests in the final stage, but stages must be verified | D-011 |
| Control Tower shows inputs and outputs, but must not expose learner data | Owner sees own content; operators and logs get metadata only |
| PPTX listed as supported; provider does not confirm it | D-009 |
| Image understanding expected; main model is text only | D-014 |
| Coding challenges listed without an execution environment | D-012 |
| "Significant change" not defined | Thresholds in PRODUCT_REQUIREMENTS section 6 |
| Three learner states do not cover every topic | D-015 |
| Missed sessions and revision need days to demonstrate | Injected clock, labelled as simulated |
| Email provider not named | SMTP adapter; provider chosen before Stage 11 |
