# DoneLoop: improvement plan

25 December 2026. Waiting for approval. Combines our own six stages with the reviewer's ten suggestions.

## Goal

Make one journey excellent instead of adding many features: **plan by voice, study your own notes, teach the AI student, watch the plan adapt, see how the AI worked.**

Features stop on the night of 28 December. 29 December is for testing, the video and submission.

## The main design decision: one record of understanding

Knowledge graph, learning memory, gap finding, "personal examiner" and proof of learning look like five features. They all need the same thing: a record of what the learner has shown about each concept. We build that once.

| New data | What it holds |
|---|---|
| **Concepts** | 4 to 6 for each topic, with the concepts each one depends on. The model suggests them. Code rejects loops and unknown links |
| **Evidence** | One row each time a concept is tested: where (quiz, teaching, scenario, recall), the result, the learner's exact words, any misconception, and the date |
| **Preferences** | Background, purpose, explanation style, reply language, reference documents |

Everything else reads from these:

- **Gap finding** follows a weak concept back to the first weak concept it depends on.
- **Memory** is the latest evidence and open misconceptions, given to every prompt as a short summary.
- **The examiner** asks again about concepts that failed, with new questions.
- **Proof of learning** compares the first and latest evidence for the same concept.

## Stages

Each stage is tested, committed and shown before the next one starts.

### Stage 1. Understanding record and better context (26 December)

- Concepts, evidence and preferences, with a Preferences and references section in Settings.
- One shared context builder for plans, lessons, quizzes and chat.
- Query rewriting: "explain that again" becomes a full question, visible under "How I found this".
- A second pass over new plans was built, tried with the real AI and removed, because it made good plans worse. The learner still reviews every plan before accepting it.

**Done when:** a follow-up such as "explain that again" is rewritten with the right topic in 9 of 10 test cases, and every concept link is valid.

### Stage 2. The AI student that gets things wrong (26 December)

Our signature feature. The learner explains, then:

1. The student states one believable mistake about a concept, and the learner must correct it.
2. The student asks how to use the idea in a new situation.
3. Marking looks at three things for each concept: explained, corrected, applied. Code calculates the score.

The result page always says the mistake was deliberate and shows the correct idea, so nobody learns the wrong thing.

**Done when:** agreeing with the mistake never earns the "corrected" mark, and every mark has a quote from the learner.

### Stage 3. Scenario with a drawing board, and the next step (27 December)

- One real situation for each check. The learner speaks or types, and can draw on an Excalidraw board.
- We mark the words, the picture, and the shapes, labels and arrows. Drawing is optional and can only help the mark.
- After a fail: the weak concept, the earlier concept behind it, and up to three buttons to learn, practise or go back.
- A page address for every step, such as `/prove/sql-joins/quiz`.

**Done when:** a check can be finished without drawing, still finishes if the image model fails, and every fail offers a next step that opens.

### Stage 4. Saved chats with memory (27 December)

- One chat for each topic and a general one, shared by voice and typing, plus "New chat".
- Each message uses the learner summary, recent messages, and short summaries of the last two other chats.
- Chat never gives away answers to an open quiz.

**Done when:** chats survive a refresh, and one learner can never open another's.

### Stage 5. Proof that marks and learning are real (28 December)

- **Marking accuracy:** about 25 explanations, marked by a person first and by DoneLoop afterwards. We publish how often they agree, whatever the result. Each is marked twice to test consistency.
- **Recall checks:** the revisions already planned 3 and 10 days after a topic get three quick questions, so we can measure what is remembered.
- **Learning results on Progress:** first against latest score, recall after 3 and 10 days, repeated misconceptions, and time taken against time planned. Empty until there is real data.

**Done when:** the agreement figure is in the README, with the number of answers behind it.

### Stage 6. What judges see (28 December)

- Apache ECharts in explanations. The model sends data, and code draws it.
- A concept map on Progress, showing strong and weak concepts.
- Questions about an uploaded photo or diagram, with the picture sent to an image model.
- Control Tower: input and output of each step, prompt version, and cost of each check.
- A simple Home with the test tubes first. The app suggests reminders after a plan is approved or days are missed.

**Done when:** each item works on a phone and passes the accessibility check.

## Every reviewer suggestion, and what we do with it

| Suggestion | Decision |
|---|---|
| 1. Smarter AI student | **Stage 2** |
| 2. Knowledge graph | **Stages 1 and 6**, inside each learner's plan |
| 3. Voice-first learning | Tap to interrupt works today. Memory across sessions in **stage 4**. Speaking over the assistant and live streaming: **later** |
| 4. Multimodal documents | Folders, tables, photos and questions across documents exist. Diagram questions in **stage 6**. Handwriting: test one page first. Permissions: **later**, because documents are private to one learner |
| 5. Adaptive scheduling | Topic order, deadlines and approval exist. Actual against planned time in **stage 5**. Energy and preferred hours: **later** |
| 6. Stronger marking | Part marks exist. Misconceptions in **stage 2**, human comparison and consistency in **stage 5** |
| 7. Control Tower | Error types, retries, recovery and time for each step exist. Inputs, versions and cost in **stage 6**. Replay and model comparison: **later** |
| 8. Indian languages | Speaking in a mix works. Telugu replies: see question 1 |
| 9. Learning memory | **Stages 1 and 4** |
| 10. Practical skills | Scenarios and drawing in **stage 3**. Running code and projects: **later** |
| Sentence-level evidence | Exists: a sentence without a real quote is removed |
| Reranking for document search | **Later**, and only if a test shows the current search misses answers |
| Socratic teaching | A preference in **stage 1**: "ask me first, then explain" |
| Gap dependency engine | **Stages 1 and 3** |
| Personal examiner | **Stage 5**, through recall checks on earlier mistakes |
| Learning effectiveness | **Stage 5** |
| Several agents | No. One agent is enough |

## If time runs short

We drop work in this order: concept map, diagram questions, Control Tower additions, charts, chat list. We never drop stage 2, stage 3 or the marking comparison.

## Risks

| Risk | Answer |
|---|---|
| The image model is untested with our key | One small call before stage 3. If it fails, we mark the words and the shapes |
| The deliberate mistake teaches something wrong | Always corrected on the result page |
| A longer check feels tiring | The scenario and the student's second question are one step, and the learner can stop and continue later |
| More context costs more | The learner summary has a size limit, and cost for each check is recorded |
| Too much work for the days left | The order above, and a stop on 28 December |

## Decisions needed

1. **Telugu replies.** English stays the default. Should Telugu be a choice in Preferences for chat, lessons and voice? It needs a Telugu speaker to review it.
2. **Human marks.** Who can mark about 25 short answers by 28 December? Someone who knows the subject, and preferably not the person who built the app.
3. **Real AI testing.** A limit of ₹50 for the image test, the marking comparison and one full journey.
