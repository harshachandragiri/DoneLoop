# DoneLoop: technical overview for reviewers

25 December 2026. Sarvam Year-End Hackathon, track "Learn a New Skill".

DoneLoop is a voice-first learning platform for people who learn in Indian languages. It turns a goal into a daily plan, and a topic counts as finished only when the learner proves they understand it. This document explains how it works, why we built it this way, and where we would like your advice (section 9).

Code: https://github.com/harshachandragiri/DoneLoop

## 1. The problem and our idea

Most learning tools count what people consume: videos watched, chapters read. That says little about understanding. AI chat tools explain well, but they do not plan, remember or check.

DoneLoop closes the loop:

1. **Plan:** the learner states a goal by voice, chat or form. DoneLoop asks for level, daily time and deadline, then says honestly if the goal does not fit.
2. **Study:** a day-by-day schedule, with short revisions 3 and 10 days after a topic.
3. **Prove:** a short quiz, then explaining the topic aloud to an AI student, who asks one question back.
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

There is one API process and no agent framework. The agent loop is our own code, so every step can be recorded, limited and tested.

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
| Token Factory | `embeddinggemma-2` embeddings for search by meaning |

## 3. Planning

1. **Collect.** The model turns a sentence into structured fields. Code finds what is missing and asks for one thing at a time. Simple answers such as "30 days" are read by code, without a model call.
2. **Think.** Sarvam 105B reasons freely about the skills and hours needed. The prompt leaves out the learner's deadline, so the hours are not shrunk to please them.
3. **Structure.** A second call turns that text into 10 to 14 topics with hours and prerequisites. Code removes repeats and impossible links.
4. **Schedule.** A deterministic scheduler orders topics by prerequisite and fills the days. Revision takes at most a quarter of a day. The same input always gives the same plan.
5. **Be honest.** If the plan misses the deadline, code works out three alternatives: a later date, a longer study day, or only the first topics that fit.

## 4. Proving a topic

**Writing the quiz.** The model writes six multiple-choice questions about decisions and consequences, plus the ideas a good explanation should contain. It then solves its own questions without seeing the answer key. Questions with a different answer, or off the topic, are dropped. At least three must survive, and at most five are used.

**Confidence.** The learner says how sure they are of each answer. A correct guess earns half. "Certain, but wrong" is shown first, because nobody looks up what they are sure of.

**Explaining it back.** Three safeguards apply to marking:

- The model must copy the learner's exact words as evidence for each idea. Code checks the quote. With no real quote, the idea earns nothing.
- Sarvam Prism separately estimates how likely it is that the idea was explained. Below 35%, a full mark becomes a part mark. It can never raise that mark. For the reply to the AI student's mistake, it also decides between part marks and full marks: a bare "no" is not enough. In a small number of live samples, real explanations scored 63% to 97%, and wrong or vague ones mostly under 30%.
- Grammar, accent and language are never judged.

**Score.** Code averages the quiz and the explanation. The pass mark is 70% by default, and the learner can change it.

## 5. The assistant

The assistant can answer anything and prepare any change, by text or voice. It is a ReAct loop of at most five steps with five tools:

| Tool | What it does |
|---|---|
| `records` | Queries the learner's own study data |
| `documents` | Searches uploaded documents |
| `guide` | Reads how DoneLoop works |
| `do` | Prepares a preview of a change or a page to open |
| `finish` | Replies |

- **No generated SQL.** The model picks a table, filters and a measure from a fixed list. Code checks that choice and runs it on one learner's data only.
- **No invented numbers.** If a reply based on records contains a number that is in no result, it is rejected once. If that happens again, the plain result is shown instead.
- **No silent changes.** The `do` tool cannot save. The learner sees a preview and says yes, on screen or aloud.
- **Visible sources.** Each reply shows whether it came from records, documents, the guide or general knowledge.

### Voice navigation

Voice mode controls the whole app without hands, and uses the same assistant as chat:

1. **Listen.** The browser records until the learner pauses, and Saaras turns the speech into text.
2. **Understand.** The text goes through the same ReAct loop. "Open my progress" becomes a page to open, "quiz me on joins" opens that topic's check, and "make it 2 hours a day" becomes a plan change.
3. **Confirm.** DoneLoop asks before it opens a page or changes anything. A plain yes or no is understood in several Indian languages by code, without a model call. "Yes, but only on weekdays" is treated as a new request.
4. **Act and reply.** After a yes, the page opens or the change is saved. Bulbul speaks the reply, and the app listens again.

A learner can create a plan, build it and schedule it by voice alone.

### Why our own loop, and not LangGraph

We do not use LangGraph or LangChain. The loop has one agent, five tools and at most five steps, so a graph framework would add a dependency without removing much code. Our own loop also made it simpler to record each step, limit cost, check numbers and recover when a reply is unusable. LangGraph would become worth using if we needed several agents working together, or long tasks that pause and resume.

## 6. Answers from documents

1. Document AI reads each page into blocks. A passage never crosses a page, so each citation has one exact page.
2. A question runs two searches at once: by meaning (vectors) and by words. Reciprocal rank fusion combines the top 20 of each and keeps the best 6.
3. The model answers sentence by sentence, with a quote for each. Code removes any sentence whose quote is not in the source.
4. "Not found" gets a second look with reasoning turned on, because the quick reply sometimes misses an answer that is there.

If embeddings are unavailable, word search still works.

## 7. Reliability, cost and safety

**Model failures.** Structured output sometimes gets stuck and returns blank lines until its tokens run out. We validate every reply, then retry with the schema described in words, up to three tries. If the assistant still has nothing, it tries a different prompt, then answers from the learner's records.

**Seeing it work.** The Control Tower draws every AI run as a flow, with time, cost, retries and errors. A "Break the AI" button puts one failure into the learner's next run, so a reviewer can watch the everyday recovery code handle it.

**Cost.** Each call is recorded with an estimated price. Limits are ₹50 a day for an account and ₹25 for a sample learner, with a total budget for the whole site.

**Safety.**

- An account is required. Passwords are hashed with scrypt, and only a hash of each session token is stored.
- Every query is limited to one learner. Tests check that others get "not found".
- Document text and learner text are marked in prompts as information, not instructions. The model has no tool that can save, so an injected instruction cannot change data without the learner's yes.
- Voice recordings are not stored.

## 8. What is tested, and what is not

**Tested, with a simulated Sarvam:**

- 128 automated tests pass.
- Browser runs pass for planning by chat, voice and form, sign-in, checks, network loss and failed AI calls.
- 64 page views, on phone and desktop, in light and dark, have no automated accessibility findings.
- A load test of 2,000 requests, 25 at a time, had no failures.

**Not proven yet:**

- **Marking accuracy.** We have not compared marks with a human teacher on a set of real answers. This is our biggest open question.
- **Planning hours.** The newest planning prompts have not been tried with the real model.
- **Learning results.** No study with real learners has been done.
- **Languages.** Translations have not been reviewed by native speakers.

**Current limits:** chats are lost on refresh, replies are in English for now, there is no password reset, Word and PowerPoint files are not supported, and the public site still runs an older version.

## 9. What we plan next, and where we want advice

| Planned | What it adds |
|---|---|
| Learner preferences and query rewriting | "Explain that again" becomes a full question that knows the learner's background and topic |
| Scenario questions with a drawing board | The learner draws a solution while explaining it. We send the voice text, a picture and the shapes and arrows for marking |
| A clear next step after failing | Names the weak idea and links to the lesson, practice or earlier topic it depends on |
| Saved chats, one for each topic | Continuity without one endless chat. Summaries of the last two other chats are added as context |
| Charts in explanations | The model sends only data, and Apache ECharts draws it |

**Questions for you:**

1. Is a quoted-evidence check plus a second model enough to trust a mark? What would you add?
2. How would you measure marking accuracy with a small team and few real learners?
3. Should the drawing affect the mark, or only help the learner explain?
4. Is one chat for each topic the right memory design, or is a single learner profile enough?
5. What would make you return to this every day for a month?
6. If we could finish only one planned item well, which should it be?
