# How to try DoneLoop

**Live site:** https://129-225-97-136.sslip.io

**Code:** https://github.com/harshachandragiri/DoneLoop

DoneLoop is a voice-first learning platform for Indian languages. A topic is not done when you finish reading it. It is done when you can explain it aloud to an AI student. What you could not explain goes back into your study plan.

Use Chrome, and allow the microphone when it asks.

## 1. Sign in

**As a new student.** Create an account on the live site and say your goal, for example "Learn SQL in 4 weeks, 1 hour a day". Your password needs at least 10 characters. **Any email works, even a made-up one such as `you@test.com`.** We left out the confirmation email on purpose, so that you can start at once.

**With an account that already has data.** The password for all three is **`DoneLoop-smtym2`**.

| Sign in as | Email | What you see |
|---|---|---|
| Student doing well | `kiran.yadav@tungara.example` | Python course, 5 of 6 topics proven, class notes to ask about |
| Student who needs help | `mahesh.patil@tungara.example` | Java course, failed checks and weak ideas |
| Teacher | `meenakshi.rao@tungara.example` | An institute with 5 courses and 65 learners |

## 2. A 5-minute tour

| Sign in as | Do this | What to notice |
|---|---|---|
| Kiran | **Documents:** search for `common mistake` | The page opens with the words marked |
| Kiran | **Chat:** press **+**, choose the class notes, and ask "Why should a list not be a class attribute?" | The answer comes only from that file. Click the page number to see the exact quote |
| Kiran | **Prove it:** start "Classes and objects" | A quiz, then a voice interview. The AI student says something wrong on purpose for you to correct |
| Kiran | **Trace Panel**, under Account: press "Break it and watch" | The AI fails on purpose and recovers |
| Meenakshi | **Ask:** "Which topics fail the most checks? Show the top 5 as a bar chart." | A summary and a chart from the institute's own records |

## 3. How it works, in short

1. **Plan.** You say a goal, and Sarvam 105B suggests a day-by-day plan.
2. **Learn.** You study with your own notes. Each answer from a document shows its quote and page.
3. **Prove.** You take a quiz and say how sure you are. Then you explain the topic aloud, with a drawing board if you want one. Saaras hears you, and Bulbul speaks for the AI student.
4. **Adapt.** Weak ideas get more practice, and proven topics get less time.

**Our own assistant harness.** We built the assistant's loop on LangGraph. It picks one tool at a time: look up records, search the chosen documents, read the guide, ask you, or prepare a change. Before it answers, it checks each figure against the records.

## 4. A person stays in control (human in the loop)

The AI suggests, and a person decides. You can see this in three places:

| What happens | Try it |
|---|---|
| **It asks when it is not sure.** The assistant stops, waits for you, and goes on from the same point | As Meenakshi, ask "How is Kiran doing?" There are two learners called Kiran, so it asks which one you mean |
| **It shows a preview before any change.** Nothing in your plan changes until you accept | As Kiran, type "I can study 2 hours a day from now on" |
| **A person can overrule the AI's marks.** Their decision is final | After a check, press "Ask a person" and share the private link |

**Checkpoints.** While the assistant waits for your answer, LangGraph's checkpoint is saved in Postgres. The question is still there after a server restart, and it ends after a day.

## 5. Good to know

- Speak in Hindi, Telugu, Hinglish or another mix. Ideas count, not grammar or accent.
- The people, the institute and their past results are made up. The courses and quiz questions were made with Sarvam AI.
- Everyone shares the three accounts, so please do not change the password.
- Each account has a daily AI limit. If one has reached it, create your own account.
- Email and WhatsApp reminders are switched off on the live site.

For the architecture, the Sarvam products, costs and tests, read the [README](README.md).
