# Bug Tracker

| ID | Found | Stage | Severity | Description | Steps to reproduce | Status | Fix |
|---|---|---|---|---|---|---|---|
| B-1 | 2026-12-25 | Day 2 | High | Enforced JSON replies sometimes wrote blank lines until the token limit, so the answer failed. 8 of 30 live questions | Ask a document question repeatedly | Fixed | Later tries describe the schema in words. Tested with a copy of the real reply |
| B-2 | 2026-12-25 | Day 2 | High | "Not found" although the document had the answer, mostly for tables | Ask for a value in a table | Fixed | Second look with reasoning. 9 of 9 live questions correct afterwards, a small sample |
| B-3 | 2026-12-25 | Day 2 | High | Closing the source viewer blanked the page in new Chrome | Open a source, close it | Fixed | The effect no longer returns a promise |

Severity: Critical (data loss, security), High (main journey blocked), Medium (workaround exists), Low (cosmetic).
