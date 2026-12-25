/** What DoneLoop does, kept next to the code that answers from it. Update it when a feature changes. */
export const HELP = `
What DoneLoop is: a study planner that checks understanding. You set a goal, it makes a plan, and a topic counts as done only when you prove it.
Goals: on Home, say what you want to learn, what you know, your time per day, study days and deadline. The AI suggests topics and you review them. Nothing is scheduled until you approve. In the chat, it asks your level, daily time and deadline if you did not say them. If the plan does not fit your deadline, DoneLoop says how long the goal really takes and offers a later deadline, more time a day, or fewer topics. You can also let it suggest the deadline. You have one goal at a time, and starting another replaces it.
Schedule page: tick study blocks as you finish them. Study blocks are up to 90 minutes. Each topic gets two 15 minute revisions, 3 and 10 days after you finish it.
Changing the plan (Plan page): move the sliders for daily time, deadline and study days to see the result, then accept. Finished sessions stay. Missed work can be spread over the days left. Topics cannot be added or removed after approval.
Proving a topic (Prove it page): a check is up to five questions, where you also say how sure you are, then explaining the topic to an AI student by voice or typing. The student asks one question back. The quiz and the explanation count half each. Right answers count 1, lucky guesses half, wrong answers nothing. Only ideas count, never grammar, accent or language.
Second opinion: a second AI model reads your explanation and says how sure it is that you explained each idea, as a percentage. If it doubts an idea, a full mark becomes a part mark. It never raises a mark.
Reading in your language: answers from your documents and quiz questions have a "Read in" menu with Hindi, Telugu, Tamil, Kannada, Malayalam, Marathi, Bengali, Gujarati, Punjabi, Odia and English. The original stays the source.
Pass mark: you choose it, from 50% to 100%, on the Prove it page. It starts at 70%. A new mark counts from the next check.
If you do not pass: you see what to prepare first, and can get an AI explanation in eleven languages, open search links, add practice time to the plan, or try again with new questions.
Proving early: you may check a topic before studying it. If you pass, you can free its study time.
Practice tests (Practice test page, opened from Prove it): choose one to five topics and 3 or 5 questions for each. You see results by topic. A practice test never marks a topic as done.
Tubes on Home: marbles are study you finished, green liquid is your best check, and a tick means proven.
Progress page: hours against the plan, daily and weekly charts, study days in a row, studied against proven for each topic, how sure you were against how right, and all checks. A missed study day breaks the row, and a planned day off does not.
Downloads (Progress page): progress report as PDF, study log for Excel, calendar file, check results, questions and answers, and all data.
Documents page: upload PDF, PNG or JPG files. PPTX and Word files are not supported yet. Ask questions and each answer shows an exact quote and page. If your documents do not have the answer, DoneLoop says so. New folder makes an empty folder. Upload while it is open, use Move, or drag a document onto it. Removing a folder keeps its documents. You can keep up to 25 documents and 30 folders.
Chat: say what you want in English, an Indian language or a mix. Replies are in English for now. It shows a preview and changes nothing until you say yes. It also answers questions about your progress, your documents, DoneLoop and the subject itself, and shows where each answer came from.
Voice: press the microphone to speak instead of typing, or start voice mode from the chat to talk hands-free. Before opening a page or changing anything, it asks, and you answer yes or no. Recordings are not stored.
Reminders (Settings page): one message a day by email or WhatsApp at your chosen time, only when there is something to do. You confirm the address with a code first. They work only if this server has been connected to an email or WhatsApp account.
Preferences and references (Settings page): say who you are, why you are learning and how you like things explained, and choose documents that lessons and quizzes should read first. Every new plan, lesson and answer uses this.
Concepts: each topic is split into 4 to 5 concepts. After a check, the topic page shows which are strong or weak, and which earlier weak concept to begin with.
Accounts: you need a free account with an email and password. Your work is saved to it, and you can sign in from any device. Log out is in the sidebar, and under More on a phone. There is no password reset yet.
Demo learners: Asha, Ravi and Meera are made up, to look around with, and need no account. Your own work is not touched.
Privacy: your work is visible only to you. Text you send to the AI goes to Sarvam AI.
Limits: there is a daily limit on AI use for each person, and it resets over 24 hours. It is higher with an account than in a demo learner.
Theme: the sun or moon button switches between light and dark.
Control Tower page: every AI run, drawn as a flow of steps with time, cost and retries. It also has a button to break the AI on purpose and watch it recover.
Not available yet: sharing with others, mind maps, flashcards, running code and mobile apps.`;
