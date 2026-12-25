# Test report, 25 December 2026

All checks ran on a laptop with a simulated Sarvam and temporary databases, so they cost no credits. Nothing here measures the quality of real model answers.

## What was run

| Kind | What | Result |
|---|---|---|
| API and unit tests | 122 tests in 7 files | All pass |
| Attack run with curl | Bad input, other people's data, sign-out, password guessing, the same request several times at once | No server errors after the fixes |
| Browser journeys | Front page, plan by chat, by voice only and by form, a plan that does not fit, check and result, folders, accounts, network loss, a failed AI build | All pass |
| Accessibility (axe, WCAG 2 A and AA) | 64 page views, dark and light, 390 to 1440 px wide | No findings |
| Layout | The same 64 views | Nothing wider than the screen |
| Load | 400 requests for each of 5 addresses, 25 at once, embedded database | No failures. Slowest: checks and goal, 95% within 0.5 s |
| Dependencies | `pnpm audit --prod` | No known vulnerabilities |

## Faults found and fixed

| # | Fault | Fix |
|---|---|---|
| 1 | A null character in any text gave a 500 | Refused with a clear message |
| 2 | A date such as 31 February gave a 500 | Dates must exist |
| 3 | A huge page number gave a 500 | 404 |
| 4 | Pressing "Build my plan" several times paid for several plans | One build at a time for each learner |
| 5 | Guests could be created without end, each with a new AI limit | 100 new guests an hour for each address. Guests get ₹25 of AI a day, accounts ₹50 |
| 6 | A missing script file was answered with a web page, so an old tab could stay blank after an update | 404. Files with a hash in their name are cached for a year |
| 7 | Database errors wrote the learner's text to the server log | Only code locations are logged |
| 8 | No content security policy | Added, with a permissions policy that allows only the microphone |
| 9 | The mail library had 20 known vulnerabilities | Updated to version 11 and checked with a local mail server |
| 10 | When the model gave nothing usable three times, the assistant showed an error | It tries another prompt, then answers from the learner's records |
| 11 | On phones the message box was hidden under the bottom bar | Shorter panel |
| 12 | The chat said nothing after a plan was approved | It confirms and says what is possible next |

## Known limits

- Limits for guests and builds are kept in memory. They reset when the server restarts, and would need shared storage with more than one server.
- Many people behind one address share the guest limit.
- There is no password reset.
- Translations have not been reviewed by native speakers.

## Later the same day: questions before planning, and honest estimates

126 API and unit tests pass. With a simulated AI, browser journeys pass for chat on desktop and phone, voice, and the form, and 64 page views have no accessibility findings or overflow. The new prompts have not been tried with the real AI yet, so the hours it gives for a large goal are unconfirmed.

## Accounts required

128 API and unit tests pass. Browser journeys pass for signed-out pages, creating an account, signing in again, logging out, the back button, a session ended in another tab, and samples opened without an account. The guest limits described above now apply to samples.

## Understanding record, preferences and follow-ups

142 API and unit tests pass. The settings and concept panels pass on desktop and phone, and 64 page views have no accessibility findings.

Three small runs used the real AI, for ₹2.40 in all. They are spot checks, not a measurement.

| What we looked at | Result |
|---|---|
| Follow-ups read as a full question | 9 of 10 in the first run. The prompt was changed afterwards, and only a few were tried again. "Show me the query for it" was not rewritten, but was answered correctly |
| "Explain that again" | Opened a quiz at first. Now it explains |
| Hours for a narrow goal (SQL reports, knows Excel) | 133 at first, 62 after the prompt was changed |
| Hours for a new career (AI engineer, beginner) | 155 to 176, with topics from 4 to 20 |
| A second AI pass over new plans | Removed. It added a topic the learner already knew, and dropped topics that were not repeats |

## Full regression test, evening of 25 December

What was tested: every endpoint with odd, oversized and simultaneous requests, and another learner's ids. The largest plan allowed (30 topics, 689 sessions, very long names) and the smallest (one topic, 30 minutes). Every page at 320, 390, 820 and 1440 pixels, in light and dark, in print and with text at 200%. Keyboard, offline, an ended session, downloads, voice and chat.

After the fixes, all API and unit tests pass, no page is wider than its screen, and no accessibility findings are left on the pages checked.

39 faults were found and fixed while building stages 2 to 6 and in this test. No feature was removed or changed in purpose.

1. The star in `SELECT *` was removed from answers
2. Drawing: words wrapped in a box were split ("payme nts")
3. Drawing board asked an outside server for fonts (blocked by CSP, noisy, slow)
4. Phone: opening the board made the page 17 px wider than the screen
5. "Read aloud" sat crooked at the end of the student's text
6. Account button: spoken name did not match the visible label (axe)
7. Practise button left the learner on the list of tests, not in the test
8. Chat beside the page: too many buttons, page 24 px too wide and the close button cut off
9. Topic chat: the topic's name was cut to one or two letters
10. Settings link to the reminders part opened at the top of the page
11. Concept map: lines cut off at the top and running through names
12. A lesson chart showed wrong figures. A chart may now only use figures the lesson states
13. Serious: the largest allowed plan could be saved but then no page opened again (scheduler gave up after 5 years)
14. Deeply nested JSON gave a 500
15. A null character in an address gave a 500
16. Half an emoji in preferences gave a 500
17. Long words made nearly every page wider than a phone or tablet screen
18. More than about 12 topics: test tubes and numbers ran into each other on a phone
19. "Studying now" on Home showed a topic that was already proven
20. Dates most of a year away had no year
21. The deadline slider went past the latest date the server accepts
22. A good password was refused when the email name was very short, such as ol@ with 'violet'
23. "1 topics proven", "1 times", "1 hours", "1 days after" with a single item
24. Progress chart: "Done" label on top of the date on short plans, and past the edge near the end of a plan
25. Printing Home left out the test tubes
26. Printing Control Tower left out the runs and the steps in the flow
27. Topics named "Joins", "Joins" and "Joins 2" shared one address, so the third could not be opened
28. Ticking a session in a tab that still showed an older plan "worked", but changed only the old plan
29. Marking a finished session again moved its finish date to today
30. Progress said 100% while a little work was still left
31. Opening a topic chat at the chat limit could delete the oldest chat, even the one being opened
32. Deleted documents kept using up places among the 10 references
33. One learner's unreadable plan stopped all later reminders in that minute
34. After a finished change, "ok, explain joins" was answered with "That is already done"
35. "No, weekdays only" was taken as a plain no and the request was lost
36. If the recorder could not start, the microphone stayed on and the button stayed stuck
37. The marking model sometimes left out the correction, and that counted against the learner
38. A right correction got no mark when the model's quote also held the student's line
39. The second opinion doubted ideas that were explained well, so full marks became part marks

**With the real AI**, on made-up explanations of one topic, for about ₹1.40:

| What we looked at | Result |
|---|---|
| A learner puts the AI student right, in English | Accepted 9 of 9, after faults 37 to 39 were fixed |
| A learner agrees with the mistake | Never earned the mark, 0 of 6 |
| The same correction in mixed Telugu and English | Part marks, 3 of 3. Later the same evening, 12 of 12 runs with other mixed Telugu replies got full marks, and a second model now also decides whether the right idea was given |
| "I am not sure about that" | No mark 2 of 3, part mark once |
| A question about a picture | Right answer, and an honest "not shown" |

These are spot checks on one topic, not a measurement. The comparison with a human marker still needs a person to fill in `apps/api/test/marking/sheet.csv`.

**Not tested:** migrations 0010 to 0012 on the live PostgreSQL server (they pass on the embedded one), real phones, and browsers other than Chrome.
