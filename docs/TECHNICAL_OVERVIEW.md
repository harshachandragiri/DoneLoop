# DoneLoop: technical overview for reviewers

Updated 29 December 2026. Sarvam Year-End Hackathon, track "Learn a New Skill".

DoneLoop is a voice-first learning platform for people who learn in Indian languages. It turns a goal into a daily plan, and a topic counts as finished only when the learner proves they understand it. This document explains how it works and why we built it this way. To try it yourself, start with [HOW-TO-TRY.md](../HOW-TO-TRY.md).

Code: https://github.com/harshachandragiri/DoneLoop

## 1. The problem and our idea

Most learning tools count what people consume: videos watched, chapters read. That says little about understanding. AI chat tools explain well, but they do not plan, remember or check.

DoneLoop closes the loop:

1. **Plan:** the learner states a goal by voice, chat or form. DoneLoop asks for level, daily time and deadline, then says honestly if the goal does not fit.
2. **Study:** a day-by-day schedule, with short revisions 3 and 10 days after a topic.
3. **Prove:** 10 to 30 questions set in real situations, then a voice interview with an AI student, which asks about each idea that is not clear yet (5 to 11 questions), with a drawing board.
4. **Adjust:** weak ideas return to the plan as extra practice. Missed days are spread out. The learner accepts every change first.

The rule behind every design choice is **the model proposes, code decides**. The model writes, explains and finds evidence. Code does the scheduling, scoring, permissions and arithmetic.

## 2. Architecture

```mermaid
flowchart LR
  L[Learner: voice, chat or form] --> W[React web app]
  W --> A[NestJS API]
  A --> R[Run recorder: steps, cost, limits]
  R --> S[Sarvam AI]
  A --> C[Plain code: scheduler, scoring, quote checks]
  A --> D[(PostgreSQL with pgvector)]
```

| Part | Choice | Why |
|---|---|---|
| Web | React 19, Vite, Tailwind | One app for phone and desktop, light and dark |
| API | NestJS 12, TypeScript, Zod | The same schemas check browser input and model output |
| Data | PostgreSQL 16 with pgvector | Records, word search and vector search in one place |
| Hosting | One Oracle Cloud VM with 1 GB memory, Caddy for HTTPS | Costs nothing to run |

There is one API process. The assistant is our own harness on LangGraph (section 5), so every step can be recorded, limited and tested.

### Sarvam products used

| Product | Role |
|---|---|
| Sarvam 105B | Plans, quizzes, marking, the AI student, the assistant |
| Sarvam Prism | Second opinion on each explained idea, as a probability |
| Saaras | Speech to text, including mixed languages |
| Dictate | Turns spoken study notes into clean text |
| Bulbul | Spoken replies |
| Mayura | Translation of answers and quiz questions on request |
| Document AI | Reads PDFs and photos, page by page |
| Token Factory | `embeddinggemma-2` embeddings for search by meaning, and `gemma4` to read drawings and pictures |

## 3. Planning

1. **Collect.** The model turns a sentence into structured fields. Code finds what is missing and asks for one thing at a time. Simple answers such as "30 days" are read by code, without a model call.
2. **Think.** Sarvam 105B reasons freely about the skills and hours needed. The prompt leaves out the learner's deadline, so the hours are not shrunk to please them.
3. **Structure.** A second call turns that text into 10 to 14 topics with hours and prerequisites. Code removes repeats and impossible links.
4. **Schedule.** A deterministic scheduler orders topics by prerequisite and fills the days. Revision takes at most a quarter of a day. The same input always gives the same plan.
5. **Be honest.** If the plan misses the deadline, code works out three alternatives: a later date, a longer study day, or only the first topics that fit.

## 4. Proving a topic

**Writing the quiz.** The learner chooses 10, 20 or 30 questions. The model writes sets of eight side by side, each from another angle: decide, find the cause, predict, compare, or judge a claim. Each question tells a short real situation. It also writes the ideas a good explanation should contain. It then solves its own questions without seeing the answer key. Questions with a different answer, or off the topic, are dropped. Missing ones are written once more, and a check needs at least eight that survive.

**Confidence.** The learner says how sure they are of each answer. A correct guess earns half. "Certain, but wrong" is shown first, because nobody looks up what they are sure of.

**Explaining it back.** Three safeguards apply to marking:

- The model must copy the learner's exact words as evidence for each idea. Code checks the quote. With no real quote, the idea earns nothing.
- Sarvam Prism separately estimates how likely it is that the idea was explained. Below 35%, a full mark becomes a part mark. It can never raise that mark. For the reply to the AI student's mistake, it also decides between part marks and full marks: a bare "no" is not enough. If the first model overlooks a clear correction and Prism is at least 90% sure of it, the learner keeps the marks. In a small number of live samples, real explanations scored 63% to 97%, and wrong or vague ones mostly under 30%.
- Grammar, accent and language are never judged.

**Score.** Code averages the quiz and the explanation. The pass mark is 70% by default, and the learner can change it.

## 5. The assistant

The assistant can answer anything and prepare any change, by text or voice. Learners, admins and super admins use the same one, each with their own records. It is a graph of steps on LangGraph, with 3, 6 or 10 rounds of thinking (quick, normal or deep). The learner also chooses how it answers: short, normal, detailed or in simple words.

```mermaid
flowchart LR
  N[Find what the question names] -->|two people fit| P[Ask the person]
  N --> T[Think: choose one tool]
  P --> T
  T --> R[records] --> T
  T --> D[documents] --> T
  T --> G[guide] --> T
  T -->|too vague| P
  T --> O[do: a preview] --> E[Reply]
  T --> F[finish: check the reply] --> E
  F -->|a figure is wrong| T
```

| Tool | What it does |
|---|---|
| `records` | Queries the records this person may see |
| `documents` | Searches only the documents the person chose for the question, up to 5 |
| `guide` | Reads how DoneLoop works |
| `ask` | Asks the person what they mean, with 2 to 4 choices |
| `do` | Prepares a preview of a change or a page to open |
| `finish` | Replies |

- **It knows where you are.** The address of the open page is turned into what it shows, such as one course or one student. "How is this student doing?" then needs no name. Typing "@" picks a person, course or group exactly.
- **Names are found by code.** When two students share a name, the graph stops and asks which one.
- **It waits without losing its place.** When it has to ask, the graph is saved as a checkpoint in the database. The answer goes on from there, even after a restart.
- **The records are described as a graph.** Each collection has a description, and each link between two collections says which fields join them. The model reads this and writes a `SELECT`.
- **Queries are checked, then run in a sandbox.** Code parses each query (node-sql-parser). It allows one `SELECT`, known collections and fields, listed functions and the described joins. It runs in SQLite in memory, in a separate thread with a time limit, which holds only the rows this person may see. The real database is never reached by a query that the model wrote.
- **Charts come from rows.** The model may only ask for bars, a line or a pie. Code draws the chart from the query result, with one unit for each chart.
- **No invented numbers.** A reply with a number that is in no result is sent back. A second model, Sarvam Prism, then reads each line with figures against the rows. It catches a figure given to the wrong name, and a "highest" that is not the highest. If a line stays wrong, it is left out.
- **No silent changes.** The `do` tool cannot save. The learner sees a preview and says yes, on screen or aloud.
- **Visible sources.** Each reply shows whether it came from records, documents, the guide or general knowledge.

### Voice navigation

Voice mode controls the whole app without hands, and uses the same assistant as chat:

1. **Listen.** The browser records until the learner pauses, and Saaras turns the speech into text.
2. **Understand.** The text goes through the same graph. "Open my progress" becomes a page to open, "quiz me on joins" opens that topic's check, and "make it 2 hours a day" becomes a plan change.
3. **Confirm.** DoneLoop asks before it opens a page or changes anything. A plain yes or no is understood in several Indian languages by code, without a model call. "Yes, but only on weekdays" is treated as a new request.
4. **Act and reply.** After a yes, the page opens or the change is saved. Bulbul speaks the reply, and the app listens again.

A learner can create a plan, build it and schedule it by voice alone.

### Why LangGraph

The first version was our own loop, because it had one agent and never paused. Now it has to stop, ask a person and go on later, and LangGraph gives us that: `interrupt` and saved checkpoints. We use only the graph. Calls to Sarvam still go through our own client, which records each step, limits cost and recovers when a reply cannot be used.

## 6. Answers from documents

1. Document AI reads each page into blocks. A passage never crosses a page, so each citation has one exact page.
2. Only the chosen documents are searched, so answers stay on topic as a library grows. A short document is read whole. For a longer one, two searches run at once: by meaning (vectors) and by words. Reciprocal rank fusion combines the top 20 of each and keeps the best 8 passages.
3. The model answers sentence by sentence, with a quote for each. Code removes any sentence whose quote is not in the source.
4. "Not found" gets a second look with reasoning turned on, because the quick reply sometimes misses an answer that is there.

If the answer is not in the chosen documents, the assistant says so and does not fill in general knowledge. If embeddings are unavailable, word search still works.

The Documents page also searches for exact words inside all files, without AI, and opens the page with the words marked.

## 7. Reliability, cost and safety

**Model failures.** Structured output sometimes gets stuck and returns blank lines until its tokens run out. We validate every reply, then retry with the schema described in words, up to three tries. If the assistant still has nothing, it tries a different prompt, then answers from the learner's records.

**Seeing it work.** The Trace Panel draws every AI run as a flow, with time, cost, retries and errors. A "Break the AI" button puts one failure into the learner's next run, so a reviewer can watch the everyday recovery code handle it.

**Cost.** Each call is recorded with an estimated price. Limits are ₹50 a day for an account and ₹25 for a sample learner, with a total budget for the whole site. A super admin can change the prices and limits on a screen, and give each institute its own margin and monthly limit.

**Safety.**

- An account is required. Passwords are hashed with scrypt, and only a hash of each session token is stored.
- Every query is limited to one learner. Tests check that others get "not found".
- Document text and learner text are marked in prompts as information, not instructions. The model has no tool that can save, so an injected instruction cannot change data without the learner's yes.
- Voice recordings are not stored.

## 8. What is tested, and what is not

**Tested, with a simulated Sarvam:**

- 282 automated tests pass.
- On 25 December: browser runs pass for planning by chat, voice and form, sign-in, checks, network loss and failed AI calls.
- On 25 December: 64 page views, on phone and desktop, in light and dark, have no automated accessibility findings.
- On 25 December: a load test of 2,000 requests, 25 at a time, had no failures.

**Tested with the real AI:** one made-up institute with 5 admins, 5 courses and 65 learners. The [test report](TEST_REPORT_2026-12-26.md) lists the faults we found and fixed.

**Not proven yet:**

- **Marking accuracy.** We have not compared marks with a human teacher on a set of real answers. This is our biggest open question.
- **Learning results.** No study with real learners has been done.
- **Languages.** Translations have not been reviewed by native speakers.

**Current limits:** there is no password reset, and Word and PowerPoint files are not supported. Email reminders were tested with a simulated mailbox only, and WhatsApp reminders are written but not tested with a real account.

## 9. What comes next

1. Compare the marking with real teachers on a set of real answers.
2. Try DoneLoop with a real class.
3. Test WhatsApp reminders with a real account.
4. Add password reset, and Word and PowerPoint files.
