# Changelog

## Unreleased

### Added
- Search for words inside your documents, without AI. Each result opens the page with the words marked.
- Questions about documents are answered only from the ones you chose. With none chosen, the chat asks you to choose first.
- Thinking and answer levels in the chat. Thinking is quick (up to 3 steps), normal (6) or deep (10, with Sarvam reasoning before each). Answers are short, normal, detailed or in simple words. Figures and quotes are checked in the same way at every level.
- A plus button in the chat: choose up to 5 saved documents, or ask about a file from the device without saving it in Documents. Such a file is never used for lessons or quizzes, and is removed within a day unless it is saved. Works for learners and teachers.
- AI costs, for the super admin: set the price of each kind of AI work, GST, the total limit and the daily limit for one person on a screen, and see what common work costs at those prices. Until then the published prices and `SARVAM_BUDGET_INR` count.
- A price for each institute: a margin on top of the AI cost, and a monthly AI limit of its own. One institute at its limit does not stop another.
- The documents a question was about are shown on the message, also when the chat is opened again.
- Institutes: a super admin creates schools, colleges and training institutes, with type and city, and adds people, pauses an institute, and sees use, activity and AI cost.
- Admins (teachers) add students one by one or from a pasted list, share a join link, make courses from a syllabus, and see what the class got wrong and who needs help.
- Groups inside an institute: classes, sections or batches. The type of institute decides these words, and a course can be for one group or everyone.
- A separate dashboard for admins and super admins, with a short summary first and the detail in tabs.
- Progress has three sections: Test tubes, Study time and Understanding. The tubes moved there, and Home shows only what to do next. A tube opens its topic, to tick study, take a quiz or prove it. Home and Settings are split into tabs.
- `journey`: a script that plays one whole story through the API with the real AI, and checks the results.
- The AI student's deliberate mistake is checked against the ideas of the topic, so nobody loses marks for agreeing with something true. It also gets a second try.
- Students start a course as their own plan. They can join with their own account after seeing what the teacher will see, and can leave.
- The assistant answers admins and super admins from their own figures only.
- A check has 10, 20 or 30 questions, each set in a real situation, and keeps the answers so far when the page is refreshed.
- The second half of a check is a hands-free interview whose length follows the answers, with definitions and reasons about what the quiz showed to be weak. It has its own full-screen room: the question in the centre, the drawing board or the transcript beside it, and one bar of controls. Leaving keeps the drawing and the half-written answer.
- In voice mode a waiting decision is shown in one place only, the voice box. The chat says it is waiting, and gets the finished card once it is settled. Voice mode now also works for admins, where its button did nothing before.
- The assistant knows which page is open, and "@" points at a person, course, group or topic.
- It asks back when a question is vague or two people share a name, and goes on from there after the answer.
- It can join, compare and work out shares, draw a chart from the result, and write short formatted summaries.
- Each line with figures is checked against the records by a second model, including what is called the highest or lowest.
- Pie charts in the chat, when someone asks for one and the figures are parts of one whole.
- `academy` scripts: build an institute of 5 courses, 5 admins and 65 learners through the API only, then give it a past.
- `questions`: 50 hard questions for every role, asked to the real AI and marked by code.
- Passwords can be changed. Accounts made by an institute start with a temporary password that has to be replaced.
- A demo teacher. Each visitor gets a private class that disappears afterwards.
- 10 made-up institutes with 249 students, for trying things out.

### Fixed
- "In six weeks" is counted by code, in English and Indian languages. The model was up to 5 days off.
- A learner who could pick from several courses and picked none was counted as "not started" in every one of them. They are now counted once, and Overview names them.
- "Teach these again" puts ideas that only one or two learners were tested on last, and the assistant leaves them out.
- The assistant knows a course by its short name ("DevOps") and a topic by its title, so figures for one are never given as those of all.
- What a learner's own document says is always looked up there first. If it is not there, the reply says so before anything from general knowledge.
- Document search skips contents pages, accepts a quote from a heading, and ignores "according to my document" while searching.
- A plan change says so when the time asked for is below or above what a plan can use.
- "Ask me one question" is asked and judged in the chat.
- An idea that the marker overlooked in a long interview is looked for again when the second model is sure of it. Only the learner's own words earn the mark.
- Successful sign-ins no longer count towards the limit for one network, so a whole class can sign in together.
- Topic titles from a syllabus keep names such as MongoDB and REST, and idea names are not repeated in later topics.

### Changed

- The Control Tower is now called Trace Panel. The old address and the old name in the chat still open it.
- Charts in the chat: bars with long names lie down so that every name can be read, and two checks on one day are both drawn.
- Learners can ask about their strong and weak ideas, and teachers can compare planned with done study, in the chat.
- Every figure in a reply from the records is checked again, also when the reply mixes in general knowledge. A score that was made a percentage twice is sent back.
- Progress opens with Study time and its graphs. Test tubes come second, and asking for the test tubes opens them directly.
- Folders can be inside folders, up to 4 levels, with the path at the top. A whole folder can be uploaded or dropped with the folders inside it, up to 20 files at a time. Folders can be renamed, and removing one moves what is in it up one level. The limits are now 50 documents and 50 folders, and three documents of one person are read at the same time.
- Fewer icons. Settings, Control Tower, theme and Log out are now under one Account button. On a phone, More shows only what is not already in the bar.
- The Documents page is calmer: one Add button, one menu on each document, small folder buttons, and actions for several documents only when some are ticked. Questions about documents are asked in the chat.
- Short chosen documents are read whole. With several chosen, each gets its share of the search, so a long one cannot hide a short one.
- Sample learners open only through the normal sign-in page. The buttons and `POST /sample` are gone.

### Added earlier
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
