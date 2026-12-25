# Bug Tracker

| ID | Found | Stage | Severity | Description | Steps to reproduce | Status | Fix |
|---|---|---|---|---|---|---|---|
| B-1 | 2026-12-25 | Day 2 | High | Enforced JSON replies sometimes wrote blank lines until the token limit, so the answer failed. 8 of 30 live questions | Ask a document question repeatedly | Fixed | Later tries describe the schema in words. Tested with a copy of the real reply |
| B-2 | 2026-12-25 | Day 2 | High | "Not found" although the document had the answer, mostly for tables | Ask for a value in a table | Fixed | Second look with reasoning. 9 of 9 live questions correct afterwards, a small sample |
| B-3 | 2026-12-25 | Day 2 | High | Closing the source viewer blanked the page in new Chrome | Open a source, close it | Fixed | The effect no longer returns a promise |
| B-4 | 2026-12-25 | Day 3 | High | Quiz drifted to neighbouring topics when the documents did not cover the topic | Check a topic with unrelated documents, live | Fixed | The model names useful sources first, and the second solver drops off-topic questions |
| B-5 | 2026-12-25 | Day 3 | Medium | A second attempt repeated old questions word for word | Try a check again, live | Fixed | Only ideas are sent, not wording, and code drops near-repeats |
| B-6 | 2026-12-25 | Day 3 | Medium | Changing the plan hid missed days, so the streak grew | Miss a day, then change the plan | Fixed | Missed days are read from earlier versions |

Severity: Critical (data loss, security), High (main journey blocked), Medium (workaround exists), Low (cosmetic).
