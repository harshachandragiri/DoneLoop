# DoneLoop

**You finished it. But can you prove it?**

DoneLoop is a voice-first learning platform for Indian languages. You explain each topic aloud to an AI student. What you could not explain goes back into your study plan.

**[Try it live](https://129-225-97-136.sslip.io)** with a free account ([how](#how-to-try-it)) · **[Watch the demo](apps/web/public/demo.mp4)** (4 minutes, with sound) · **[Run it yourself](#run-it)**

Built for the **Sarvam Year-End Hackathon**, track **Learn a New Skill**.

![Front page: Learn any skill by talking](docs/images/front.jpg)

## How to try it

**1. As a new student.** Open the [live site](https://129-225-97-136.sslip.io), create an account and say your goal, for example "Learn SQL in 4 weeks, 1 hour a day". Any email works, even a made-up one such as `you@test.com`. We left out the confirmation email on purpose, so that you can start at once.

**2. With an account that already has data.** The password for all three is `DoneLoop-smtym2`.

| Sign in as | Email | What you see |
|---|---|---|
| Student doing well | `kiran.yadav@tungara.example` | Python course, 5 of 6 topics proven, class notes to ask about |
| Student who needs help | `mahesh.patil@tungara.example` | Java course, failed checks and weak ideas |
| Teacher | `meenakshi.rao@tungara.example` | An institute with 5 courses and 65 learners |

**3. Try these first**
- **Kiran, Documents:** search for `common mistake`. The page opens with the words marked.
- **Kiran, chat:** press **+**, choose the class notes, and ask "Why should a list not be a class attribute?"
- **Kiran, Prove it:** start "Classes and objects", and explain it aloud to the AI student.
- **Meenakshi, Ask:** "Which topics fail the most checks? Show the top 5 as a bar chart."

The people and their past results are made up. Everyone shares these accounts, so please do not change the password. Each account has a daily AI limit. If one has reached it, create your own account.

## The problem

Finishing a video or a chapter feels like learning, but nobody checks. A learner finds the gap in the exam or the job interview. A teacher with 60 students finds it when it is too late to teach the topic again. Many learners also think in Telugu, Hindi or a mix, while most tests want perfect English.

## What we do about it

DoneLoop does not mark a topic as done until you have proved it.

```mermaid
flowchart LR
  A[Say your goal] --> B[Get a day-by-day plan] --> C[Study with your own notes] --> D[Quiz, then explain it aloud] --> E{Proven?}
  E -->|yes| F[Less time on this topic]
  E -->|not yet| G[Practice on the exact weak ideas]
  F --> B
  G --> B
```

The AI only suggests. Your plan changes after you accept a preview.

## For a student

- **A plan by talking.** "SQL in 4 weeks, 2 hours on weekdays" becomes a schedule, or an honest "this does not fit" with choices.
- **Answers from your own notes.** Choose up to 5 documents and ask. Each answer shows the exact quote and page. You can also search for words inside your files, or speak a note.
- **A real check.** 10 to 30 questions set in real situations, and you say how sure you are of each. Then a voice interview: you teach an AI student, who says something wrong on purpose for you to correct.
- **A drawing board.** Draw boxes, arrows or a flow while you explain. A drawing can raise your mark and never lowers it.
- **Your real gaps.** "Certain, but wrong" comes first, because nobody looks up what they are sure of.
- **Charts of progress.** Study time against the plan, a test tube that fills for each topic, and what you studied beside what you proved.

![The voice interview, with the question on the left and the drawing board on the right](docs/images/interview.jpg)

## For a teacher

- See who needs help, who has not started, and **which ideas to teach again**.
- Make a course from a syllabus, for one group or for everyone. Add students from a list or with a join link.
- Ask in plain words: "Which topics fail the most checks? Show the top 5 as a bar chart." The assistant answers from the records of your institute only, and draws bar, line or pie charts.

A student's chats, notes, documents and answers stay private.

![A teacher asks which topics fail most, and gets a summary and a bar chart](docs/images/chart.jpg)

**For an institute:** a super admin creates schools, colleges and training institutes, sets AI prices, and gives each institute a margin and a monthly AI limit. One institute at its limit does not stop another. Everything also works for one person without an institute.

## Questions beyond your notes

| You ask | What answers | Label on the answer |
|---|---|---|
| With documents chosen | Only those documents | The quote and page, or "not in the documents you chose" |
| About a subject, with nothing chosen | The model's own knowledge | "General knowledge, can be wrong" |
| About your study or your class | Your records | "From your records" |
| About DoneLoop | The built-in guide | "From the DoneLoop guide" |

You also choose the **thinking level** (quick: up to 3 steps, normal: 6, deep: 10 with reasoning before each) and the **answer level** (short, normal, detailed or simple words). Quotes and figures are checked in the same way at every level.

## Architecture

```mermaid
flowchart TB
  W["Web app: React 19"] -->|"HTTPS, cookie session"| API["API: NestJS 12"]
  API --> AG["Assistant harness on LangGraph"]
  API --> CH["Quiz and interview"]
  API --> DOC["Documents and search"]
  API --> REM["Reminders"]
  AG & CH & DOC --> RUN["Run recorder: steps, retries, cost, limits"]
  RUN --> SV["Sarvam AI"]
  API --> DB[("Postgres with pgvector")]
```

Every AI call goes through one [client](apps/api/src/sarvam/client.ts). It limits the time, tries again when that can help, checks the shape of each reply, and records the cost.

### Our own harness

We built the assistant loop ourselves on LangGraph: [agent.ts](apps/api/src/assistant/agent.ts). The model picks one tool at a time, sees the result, and decides again.

```mermaid
flowchart LR
  Q[Question] --> N[Match names] --> T{Think: pick one tool}
  N -->|documents chosen| D
  T --> R[Look up records] --> T
  T --> D[Search chosen documents] --> T
  T --> G[Read the guide] --> T
  T --> P[Ask the person] --> T
  T --> C[Prepare a change] --> V[Preview to accept]
  T --> F[Finish: check figures] --> A[Answer]
  F -->|a figure is wrong| T
```

- **Figures are checked, not trusted.** Code compares each number with the records, and a second model reads each line with figures against the rows it came from. A wrong line goes back to be fixed, or is left out.
- **Access is decided outside the model.** The institute comes from the signed-in account, never from the request, and the records are filtered before the model sees them.

### A person in the loop, and checkpoints

- **It asks back.** When two students share a name or a question is vague, the graph stops with LangGraph's `interrupt` and goes on with your answer.
- **Checkpoints survive a restart.** LangGraph keeps its checkpoint in memory while it works. Only a turn that has to wait is saved, as one Postgres row. An ordinary answer costs no extra writes. A waiting question is used once and ends after a day. See [waits.ts](apps/api/src/assistant/waits.ts).
- **A person can overrule the AI.** You can send a private link to someone who reviews the marks, and their decision is final.

### How document search works

1. Document AI reads each page. Passages never cross a page, so a page number is always right.
2. Only the documents you chose are searched. This keeps answers on topic as your library grows.
3. A short document is read whole. In a longer one we search by meaning (Gemma embeddings) and by words (Postgres), and join the two lists.
4. The model answers with an exact quote for each sentence. Code looks for that quote in the page and drops the sentence if it is not there.
5. Before saying "not found", the model looks a second time with more reasoning.

![The quote behind an answer, marked on its page](docs/images/document.jpg)

## How it uses Sarvam

| Sarvam product | Why we use it | Where |
|---|---|---|
| **Sarvam 105B** | Plans, questions, marking, the AI student and the assistant's thinking | [agent.ts](apps/api/src/assistant/agent.ts), [examiner.ts](apps/api/src/checks/examiner.ts) |
| **Sarvam Prism** | A second opinion on each explanation, on figures, and on whether you really corrected the AI student | [examiner.ts](apps/api/src/checks/examiner.ts) |
| **Saaras** | Hears explanations and commands, also in mixed languages | [speech.ts](apps/api/src/speech/speech.ts) |
| **Dictate** | Turns a spoken note into clean text, without fillers | [speech.ts](apps/api/src/speech/speech.ts) |
| **Bulbul** | The voice of the AI student, voice mode and "Read aloud" | [speech.ts](apps/api/src/speech/speech.ts) |
| **Mayura** | "Read in" your language. Technical terms stay in English | [translate.ts](apps/api/src/language/translate.ts) |
| **Document AI** | Reads PDFs and photos, page by page | [documents.ts](apps/api/src/documents/documents.ts) |
| **Token Factory** | Gemma embeddings for search by meaning, and Gemma 4 to read drawings and pictures | [client.ts](apps/api/src/sarvam/client.ts) |

**Languages:** Hindi, Telugu, Tamil, Kannada, Malayalam, Marathi, Bengali, Gujarati, Punjabi, Odia and English. Ideas count, never grammar, accent or language.

### Why you can trust a mark

- A question is used only if a second pass, without the answer key, solves it the same way.
- An idea counts only if your own words, quoted exactly, show it.
- When Prism doubts an idea you explained, a full mark becomes a part mark. It never raises that mark.
- Agreeing with the AI student's mistake earns nothing, and full marks need the right idea, not only a "no". If one model overlooks a clear correction and Prism is certain of it, you keep the marks.
- The answer key stays on the server until the check is finished.

## Trace Panel: see what the AI did

Every run is drawn step by step, with its time, retries and cost. You can also **break the AI on purpose** and watch it recover:

| What goes wrong | What happens |
|---|---|
| Sarvam is down for a moment | The call is made again after a short wait |
| The AI replies with garbage | The reply fails its check, and the AI is asked again |
| Search by meaning stops | Search by words takes over |

Only the failure is added. The recovery is the same code that runs every day.

![Trace Panel: choose a failure, and see each run as a flow](docs/images/trace.jpg)

## What it costs

With GST, at the Sarvam prices set in the app on 29 December 2026:

| Work | Cost |
|---|---|
| Read a document of 10 pages | ₹5.90 |
| Answer one question | ₹0.10 |
| Listen to a student for 5 minutes | ₹2.89 |
| Speak for about 2 minutes (1,500 characters) | ₹3.54 |

These are estimates, and the super admin can change the prices on the AI costs screen. There is a total limit, a daily limit for each person, and a monthly limit for each institute.

![AI costs: limits, prices and what common work costs](docs/images/costs.jpg)

## Reminders

A learner can get the day's plan by email. The address is confirmed with a 6-digit code first, and each email has a link to stop. A check runs every minute. Each reminder is claimed in the database before it is sent, so it is not sent twice, and one that is more than 3 hours late is skipped.

Email needs your own mail server in `.env`. We tested it with a simulated mailbox, and it is switched off on the live site.

## Sign-in and security

- Passwords are hashed with scrypt. Sessions use cookies that scripts cannot read. Sign-in attempts are limited.
- Accounts made by an institute start with a temporary password that has to be replaced.
- Each person sees only their own data, and a teacher sees results but never private work.
- Text inside documents is treated as material to read, never as instructions.
- Keys stay on the server and out of this repository.

More in [Security and reliability](docs/SECURITY_AND_RELIABILITY.md).

## What we tested

- **282 automated tests**, which never call Sarvam. They cover marking, search, sign-in, access between institutes, reminders and recovery.
- **One whole institute with the real AI:** 5 admins, 5 courses and 65 made-up learners, built through the API. We compared the answers to 24 teacher questions with the data and fixed the 6 that were wrong or unclear. Past study results were made-up data. [Test report](docs/TEST_REPORT_2026-12-26.md)
- **5 real-AI document tests:** 4 PDFs and a handwritten letter, where one word was read wrongly.

We have not yet measured the marking against a large set of marks by teachers, so we give no accuracy figure.

## Limits today, and what comes next

- **WhatsApp reminders:** the code is written, but we have not tested it with a real WhatsApp account.
- **Not there yet:** password reset, and Word or PowerPoint files.
- **Not well tested:** long or handwritten documents.
- **Next:** compare the marking with real teachers, and try it with a real class.

## Run it

You need Node 22.12 or later and a [Sarvam API key](https://indus.sarvam.ai/key-management). The database is built in, so there is nothing else to install.

```bash
corepack enable pnpm
pnpm install
cp .env.example .env    # then set SARVAM_API_KEY
pnpm dev
```

Open http://localhost:55173, and create an account.

To try every role with 10 made-up institutes and 249 students, without touching your data or spending anything:

```bash
pnpm build
TRY_PASSWORD="a password you choose" pnpm --filter @doneloop/api dev:institutes
```

Then open http://127.0.0.1:53111. The terminal lists the admins, and the super admin is `super@doneloop.example`.

To watch one whole story with the real AI, from an empty institute to a teacher's results, start that server with `REAL_AI=1 TRY_PORT=53112`, then run this in a second terminal. The AI makes up the institute and its syllabus and plays two students. It costs about one rupee, and the transcript is kept in `.data/journeys`.

```bash
TRY_PASSWORD="the same password" pnpm --filter @doneloop/api journey "a commerce college in Guntur that teaches GST"
```

For real use, `pnpm --filter @doneloop/api super <email> "<name>"` makes the first super admin. Stop `pnpm dev` first, because the built-in database allows one program at a time.

- No key yet? `pnpm dev:offline` runs the app with a simulated Sarvam and spends nothing.
- AI spending stops at ₹600. Change `SARVAM_BUDGET_INR` in `.env` to move the limit.
- `pnpm test` and `pnpm typecheck` check the code. The tests never call Sarvam.

## Built with

TypeScript, React 19, NestJS 12, LangGraph, ECharts, Excalidraw, and Postgres with pgvector (embedded during development).

## More

[Architecture](docs/SYSTEM_ARCHITECTURE.md) · [Agents](docs/AGENT_ARCHITECTURE.md) · [Sarvam integration](docs/SARVAM_INTEGRATION.md) · [Security](docs/SECURITY_AND_RELIABILITY.md) · [Decisions](docs/DECISION_LOG.md) · [Plan and status](docs/HACKATHON_PLAN.md) · [Changes](CHANGELOG.md)
