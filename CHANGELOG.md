# Changelog

## Unreleased

### Added
- "Speak a note" on the Documents page, with Sarvam Dictate: speech becomes clean text that can be corrected and saved as a document.
- The sample learners have concepts, so their concept map and weak ideas can be seen.
- Correcting the AI student earns full marks only when the reply also gives the right idea. A bare "no" earns part marks, and being unsure earns nothing.
- Settings says in plain words when email or WhatsApp reminders are not available.
- The AI student says something wrong on purpose, and the learner has to notice and correct it. A real situation follows, with an optional drawing board.
- Every fail offers a next step that opens.
- A person chosen by the learner can review the AI's marks through a private link. Their decision is final.
- Saved chats, with one for each topic.
- Recall checks on revision days, first against latest scores, a concept map, charts in lessons, questions about a photo, and the cost of each kind of AI work.
- Understanding record: each topic has a few concepts, and every quiz answer and explanation is kept as evidence for one of them. A checked topic shows what is strong, what is weak, and which earlier idea to start with.
- Preferences and references in Settings: about you, why you are learning, how ideas should be explained, and which documents to read first. New plans, lessons, quizzes and answers use them.
- Follow-ups such as "explain that again" are read as a full question, shown under how the answer was found.
- Narrow goals get fewer topics and fewer hours, and topic hours differ by size.
- The star in a query such as `SELECT *` is no longer removed from answers.
- An account is needed to use DoneLoop. Signed out, every page shows the front page and the API answers 401. Only the made-up sample learners open without one. Work made earlier in a browser moves into the account created there.
- "Log out" is always in the sidebar, and "Leave the sample" while looking around.
- The assistant asks for the level, daily time and deadline, one at a time, before it makes a goal. Short follow-ups such as "in 30 days" belong to the goal being described.
- Honest estimates: topic hours come from the goal and the level, not from the deadline. A plan that does not fit says how long it really takes and offers a later deadline, more time a day, or only the first topics.
- "Suggest a deadline for me", in the chat and the form.
- Replies are always in simple English for now, whatever language the learner uses.
- Front page that says what DoneLoop is, what can be learned and what the agents do.
- Two complete ways to make a plan: by voice or chat, or with a form. A spoken "yes" builds the plan and a second one schedules it.
- The docked chat can fill the window.
- Live site on its own server with PostgreSQL, HTTPS and daily backups.
- Second opinion from Sarvam Prism: how sure it is that each idea was explained. It can lower a full mark to a part mark, and never raises one. If it is not reachable, the check goes on without it.
- "Read in" another language for cited answers and quiz questions, with Mayura. Each sentence keeps its source.
- Odia, and "Read aloud" on cited answers.
- Control Tower: every AI run drawn as a flow of steps, with time, cost, retries and what happened inside each step. It updates while a run is going.
- "Break the AI": adds one real failure to the learner's own next run, and shows the ordinary recovery.
- Chat shows each step as it happens and links to its flow. On wide screens its width can be dragged.
- Account menu with "Log out" in the sidebar and the phone menu.
- The assistant knows what comes next from an ordered list, and keeps studied and planned time apart.
- Accounts with email and password, a welcome page, and sign-out. A guest who creates an account keeps their work.
- Practice tests over one to five topics, with results for each topic.
- The assistant answers anything through a ReAct loop: study records, documents, how DoneLoop works, and the subject itself. Each answer shows its source and how it was found.
- Voice mode: hands-free, asks before it opens or changes anything, and answers aloud.
- Two more sample learners: Ravi, who is falling behind, and Meera, who has not missed a day. With `DEMO_PASSWORD` set, all three also exist as sign-in accounts.
- Topic checks: up to five questions with "how sure are you?", then explaining the topic to an AI student by voice or typing. A topic is done only when a check reaches the learner's own pass mark.
- After a check: what to prepare, an AI explanation in ten languages, search links, extra practice in the plan, and new questions.
- Changing a running plan: what-if sliders, spreading missed work, and freeing time for topics proven early. Every version is kept, and missed days stay counted.
- Understanding graph, confidence against correctness, a list of checks, and check results as a download.
- Microphone in the chat, and "Read aloud".
- Daily reminders by email and WhatsApp, with a confirmed address, one message a day and a stop link.
- Sample learner with three and a half weeks of history, kept apart from the learner's own work. Opens from the sidebar, Home, Settings or `/sample`.
- Progress page: hours against the plan, daily and weekly charts, streak, and study by topic, each with a table.
- Downloads: progress report (PDF through printing), study log (CSV), calendar (ICS), answers (Markdown), all data (JSON) and original files.
- Chat opens from the sidebar or from a handle that slides along the right edge.
- Solid desktop look. The test tubes are the only glass, and topics are identified by number.
- Assistant panel: say what you want, see a preview, and accept or refuse it. It can fill the goal form, change a draft plan and its topics, approve it, mark sessions, move documents and answer from documents. Most changes can be undone.
- Document Manager: folders, drag and drop, search, sort, rename, move, page viewer, and questions limited to selected documents.
- New desktop layout with 3D glass, a week board for the schedule, and vessels that hold a marble for finished study.
- Day 2: goals, syllabus, feasibility, schedule, documents, cited answers and run records.
- Spending limits: a total budget (`SARVAM_BUDGET_INR`, default 600) and ₹50 a day per visitor.
- `pnpm dev:offline`: the real app with a simulated Sarvam that fails on purpose.
- Day 1 application: API, database, guest sessions, Sarvam client, app shell, themes, Overview and Settings.
- Hackathon plan with reduced scope (D-017 to D-019).
- Stage 0 documentation pack: 16 documents in `docs/`, project trackers, `.env.example` and `.gitignore`.
- Visual design: 11 screens in dark and light, desktop and phone, with matching tokens (D-016).
- Four proposed features, FR-25 to FR-28.

### Fixed
- 39 faults from building stages 2 to 6 and a full regression test, listed in docs/TEST_REPORT_2026-12-25.md.
- Twelve faults from a full test run. See docs/TEST_REPORT_2026-12-25.md.
- Home greets the learner by name and shows the one thing to do next, today's study, the goal and its figures. Before, its heading was only the goal's title.
- Documents has a New folder button. A folder can be empty, stays when its last document leaves, and can be removed without deleting its documents.
- Each page now has one name, used in the menu, the title, the address and the assistant: Home, Schedule, Plan (`/plan`), Prove it (`/prove`) and Practice test (`/practice-test`). Old addresses still work.
- Chat and voice can open the Control Tower and Practice test.
- Structured replies that got stuck writing blank lines now recover (B-1).
- "Not found" gets a second look with reasoning before it is shown (B-2).
- Closing the source viewer no longer blanks the page (B-3).

### Changed from the blueprint, approved 2026-12-25
- A sequential harness core is built in Stage 2, and PDF syllabus extraction moves to Stage 5 (D-013).
- Drizzle ORM (D-003), TypeScript 6.0.3 (D-004) and SeaweedFS (D-005) selected.
- Learner code is reviewed but not executed (D-012).
