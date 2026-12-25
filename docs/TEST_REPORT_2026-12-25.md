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
