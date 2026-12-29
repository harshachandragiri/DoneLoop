# DoneLoop

**You finished it. But can you prove it?**

DoneLoop is a voice-first learning platform in Indian languages. AI agents plan your days, explain each topic, test you aloud and adjust the plan. Finishing a video or a chapter does not mark a topic as done. You pass a short quiz, then explain the topic aloud to an AI student. What you could not explain goes back into your plan.

**[Try it live](https://129-225-97-136.sslip.io)** with a free account.

**[Watch the demo](https://129-225-97-136.sslip.io/demo.mp4)** (78 seconds, no sound): a look around, then voice mode opening pages by speech, in English and mixed Telugu.

Built for the **Sarvam Year-End Hackathon**, track **Learn a New Skill**.

![Front page: Learn any skill by talking](docs/images/front.jpg)

![Home page of a sample learner: the next step, the goal and today's study](docs/images/home.jpg)

## What it does

1. **Say your goal** by voice or typing: "SQL in 4 weeks, 2 hours on weekdays". You get a day-by-day plan, or an honest "this does not fit" with choices.
2. **Upload your notes, or speak them.** Search for words inside your files, or choose up to 5 documents and ask about them. The answer comes only from the chosen documents, with the exact quote and page, or says they do not cover it. With none chosen, a subject question is answered from general knowledge and labelled so. In the chat you choose how far the AI thinks (quick, normal or deep) and how it answers (short, normal, detailed or in simple words). The plus button in the chat chooses documents, or asks about a file that is not saved.
3. **Prove a topic.** Answer 10 to 30 questions set in real situations, and say how sure you are. Then a voice interview, with a drawing board: teach the topic to an AI student, who gets something wrong on purpose for you to correct, and asks what you would do in a real situation.
4. **See your real gaps.** "Certain, but wrong" comes first, because nobody looks up what they are sure of. A concept map shows what is strong, what is weak, and which earlier idea to begin with.
5. **The plan changes** when you accept it: more practice for weak topics, less time for topics you proved early.
6. **Break the AI on purpose** in the Trace Panel and watch it recover. Every run is drawn step by step, with time and cost.

### For schools, colleges and training institutes

A teacher with 60 students usually finds out who did not understand after the exam. Here each student explains a topic aloud in their own language, and the teacher sees today what the class got wrong.

- **Teacher:** has a dashboard of their own, with no study tools in it. Puts students into groups, makes a course from a syllabus, adds students, and sees which ideas to teach again, who needs help and who has not started.
- **Student:** starts the course, gets a study plan from it, and proves each topic. Chats, notes, documents and answers stay private.
- **Super admin:** creates institutes and their admins, and sees use and AI cost. Sets AI prices and spending limits on a screen, with a margin and a monthly limit for each institute. Never what a student writes.
- **The words fit the place:** a school sees classes and subjects, a college sections, a training institute batches and programs. A course can be for one group or for everyone.
- **On your own:** everything works without an institute.

Each role can ask the assistant, for example "What should I teach again?". It knows which page is open, asks back when a question could mean two things, and draws a chart when that says it better. Every figure is checked against the records. It reads only what that person may see. The institute always comes from the signed-in account, never from the request.

Speak in Hindi, Telugu, Hinglish or another mix. Ideas count, never grammar, accent or language.

## How it uses Sarvam

| Sarvam product | What it does here | Code |
|---|---|---|
| **Sarvam 105B** | Plans, questions, reviews, the AI student, and an assistant that looks things up in steps | [client.ts](apps/api/src/sarvam/client.ts), [agent.ts](apps/api/src/assistant/agent.ts), [examiner.ts](apps/api/src/checks/examiner.ts) |
| **Sarvam Prism** | Second opinion on each explanation: how likely it is that you really explained each idea. It can lower that mark, never raise it. When you correct the AI student, it also decides whether you gave the right idea or only said "no" | [examiner.ts](apps/api/src/checks/examiner.ts) |
| **Saaras** | Hears explanations and commands, including mixed languages | [speech.ts](apps/api/src/speech/speech.ts) |
| **Dictate** | "New note" in Documents: say what you learned, and it becomes clean text, without fillers and with your spoken corrections applied. Saved as a document you can ask about and be tested on | [client.ts](apps/api/src/sarvam/client.ts), [speech.ts](apps/api/src/speech/speech.ts) |
| **Bulbul** | Voice of the AI student, voice mode and "Read aloud" | [speech.ts](apps/api/src/speech/speech.ts) |
| **Mayura** | "Read in" your language, for cited answers and quiz questions. Technical terms stay in English | [translate.ts](apps/api/src/language/translate.ts) |
| **Token Factory** | Gemma embeddings (`embeddinggemma-2`) find the right passage in your documents by meaning | [client.ts](apps/api/src/sarvam/client.ts), [documents.ts](apps/api/src/documents/documents.ts) |
| **Document AI** | Reads PDFs and photos, page by page | [documents.ts](apps/api/src/documents/documents.ts) |

**Languages:** Hindi, Telugu, Tamil, Kannada, Malayalam, Marathi, Bengali, Gujarati, Punjabi and Odia, plus English.

## Why you can trust a mark

- A question is used only if a second pass, without the answer key, solves it the same way.
- An idea counts only if your own words, quoted exactly, show it.
- Agreeing with the AI student's mistake earns nothing. Full marks need the right idea, not only a "no".
- You can ask a person to review the AI's marks through a private link. Their decision is final.
- The answer key stays on the server until the check is finished.
- The AI only suggests. Nothing in your plan changes until you accept the preview.
- Progress figures come from your records through code. The model does not add them up.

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

To watch one whole story with the real AI, from an empty institute to a teacher's results, start that server with `REAL_AI=1 TRY_PORT=53112`, then run this in a second terminal. The AI makes up the institute and its syllabus and plays two students. It costs about one rupee, and the transcript is kept in `.data/journeys`.

```bash
TRY_PASSWORD="the same password" pnpm --filter @doneloop/api journey "a commerce college in Guntur that teaches GST"
```

Then open http://127.0.0.1:53111. The terminal lists the admins, and the super admin is `super@doneloop.example`.

For real use, `pnpm --filter @doneloop/api super <email> "<name>"` makes the first super admin. Stop `pnpm dev` first, because the built-in database allows one program at a time.

- No key yet? `pnpm dev:offline` runs the app with a simulated Sarvam and spends nothing.
- AI spending stops at ₹600. Change `SARVAM_BUDGET_INR` in `.env` to move the limit.
- `pnpm test` and `pnpm typecheck` check the code. The tests never call Sarvam.

## Built with

TypeScript, React 19, NestJS 12 and Postgres with pgvector (embedded during development).

## Limits today

No password reset, no Word or PowerPoint files, and long or handwritten documents are not well tested. Reminders by email or WhatsApp need your own mail or Twilio account.

## More

[Plan and status](docs/HACKATHON_PLAN.md) · [Architecture](docs/SYSTEM_ARCHITECTURE.md) · [Sarvam integration](docs/SARVAM_INTEGRATION.md) · [Security](docs/SECURITY_AND_RELIABILITY.md) · [Decisions](docs/DECISION_LOG.md) · [Changes](CHANGELOG.md)
