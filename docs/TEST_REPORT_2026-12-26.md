# Test report, 26 December 2026: one whole institute through chat

Real Sarvam AI, on a laptop, with a made-up institute, Tungara Skills Academy.

## How it was built

- 351 API calls and no direct database work: 1 institute, 5 admins, 5 published courses, 65 learners.
- 60 learners signed in and each started one course. A second course was refused every time. 5 never signed in, on purpose.
- Study and quiz results of the past weeks were then inserted as data: 294 finished checks. The questions are real AI questions. The answers are made up and marked by the ordinary code.

## What was tested

| Area | Result |
|---|---|
| 24 admin questions, with bar, line and pie charts | Figures compared with the data. 6 were wrong, vague or badly ordered in the first round, and were fixed. In the last round one reply was only a table with no summary |
| Learner chats: 6 learners, about 25 questions | 6 faults found and fixed. Private data of others was refused each time |
| 5 documents: 4 PDFs of 2 to 15 pages and a handwritten letter | All read in 4 to 8 seconds. Answers give the page. The handwriting had one wrong word ("no jailors" was read as "no jails") |
| 4 interviews with AI-played learners | The length followed the answers: 6 questions for a strong learner, 10 for a weak one, who failed with 39% |
| Browser, desktop and phone | Charts, Overview and document answers looked at on screen |

## Known limits

- The chat of an admin cannot search documents.
- A plan needs at least 1 hour a day.
- When Sarvam is busy, a document answer can take 10 to 25 seconds.
- Nobody has spoken to the new interview with a real voice yet.
