# Plan: institutes, teachers and a super admin

Status: approved on 26 December. Stages 0 to 7 are built and tested on the laptop, but not committed or live.

Changed while building:

- Added at the owner's request: institute type and city, last active date, pausing an institute, an activity log, and AI cost for each institute.
- Admins and super admins do have the assistant. It has its own tables for each role and only reads. This replaces the sentence in section 6 that keeps it for students.
- Changed on 26 Dec after the owner tried it: groups with words that follow the institute's type, a separate dashboard for staff, tabs instead of long pages, and tubes that open their topic. Where sections below say "Class page", it is now Overview.
- The demo teacher gets a private class for each visitor. In it, nobody can add accounts, make passwords or join.
- Changing a course's due date does not move the deadline of students who already started.

## 1. What we are solving

A teacher with 60 students finds out who did not understand only after the exam. With DoneLoop, each student explains a topic aloud in their own language, and the teacher sees today what the class got wrong.

People who learn on their own keep using DoneLoop exactly as now.

## 2. Who can do what

| | Super admin | Admin (teacher) | Student in an institute | Individual |
|---|---|---|---|---|
| Sign in | Email and password | Same | Same | Same, or signs up |
| See all institutes | Yes, names and counts | No | No | No |
| Create an institute | Yes | No | No | No |
| Add an admin | Yes, to any institute | No | No | No |
| Add a student | Yes, to any institute | Yes, to their own | No | No |
| Make and publish a course | No | Yes | No | No |
| See class results | No | Their own institute, course work only | Own only | Own only |
| Read chats, notes, documents | Nobody but the owner | Nobody but the owner | Own | Own |
| Plan, prove, chat, progress | No | No | Yes | Yes, as today |

Rules that code enforces, not only the screens:

- The first super admin is made by a command on the server. No page or request can make one.
- An account belongs to one institute at most.
- An admin cannot add an email that already has an account. That person joins with the link, sees what the teacher will see, and agrees.
- An admin can give a new temporary password only to accounts the institute created. Otherwise a teacher could take over a person's own account.
- Removing a student ends the membership. It never deletes their work.

## 3. Decisions that keep the rest safe

**A course becomes the student's plan.** Today a check needs a topic in the student's one current plan. If courses were separate, the schedule, checks, progress, chat and reminders would all have to change. Instead, a student who starts a course gets a normal plan made from the course topics, and chooses their own daily time. Everything existing then works unchanged.

The cost: one plan at a time. A student who already has a plan is told that the course will replace it, and chooses.

**The class shares its concepts.** Today the AI names concepts separately for each student, so two students' results could not be compared. For a course, concepts are written once when the teacher publishes, then copied to each student. The class page can then count exactly, and it costs less AI.

**Only additions to the database.** One migration adds tables and optional columns. Nothing is renamed or removed, so the previous version still runs on the new database if we have to go back.

**With no institutes, nothing changes.** Every existing account becomes an ordinary individual.

## 4. Database

New tables:

| Table | Holds |
|---|---|
| `institutes` | Name, join link token, demo flag, created date |
| `courses` | Institute, teacher, title, due date, status (draft or published) |
| `course_topics` | Course, order, title, objective, minutes, what it depends on |
| `course_concepts` | Course topic, order, name, idea, what it rests on |

New columns, all optional or with a default:

| Table | Column | Default |
|---|---|---|
| `users` | `role` (`learner`, `admin`, `super`) | `learner` |
| `users` | `institute_id` | none |
| `users` | `managed` (made by an institute) | false |
| `users` | `must_change_password` | false |
| `goals` | `course_id` | none |
| `topics` | `course_topic_id` | none |
| `concepts` | `course_concept_id` | none |

The database itself also checks that an admin has an institute and a super admin has none.

## 5. Sample accounts: sign-in only

Every way of opening a sample without signing in is removed:

| Place | Change |
|---|---|
| Front page, "Or look around first" | Removed |
| Home, "Want to look around first?" | Removed |
| Settings, "Sample learners" | Removed |
| Menu, "Sample learner" | Removed |
| Address `/sample` | Goes to the sign-in page, so old links still work |
| Request `POST /sample` | Removed |

The accounts stay, and open with email and password on the normal sign-in page.

**A problem this avoids.** If many visitors share one real account, they change each other's data, block each other's checks and share one daily AI limit of ₹50. So signing in with a demo email and password gives each visitor their own private copy, using the code we already have. The visitor sees an ordinary sign-in.

Demo accounts: Asha, Ravi, Meera and one teacher with a made-up class. The super admin login is never published.

**Needs a decision:** posts already published say "Try the sample learner, no sign-up". Judges need to find the login. I suggest showing the demo email and password in the README and as one small line on the sign-in page.

## 6. Screens

| Who | Menu |
|---|---|
| Super admin | Institutes, Settings |
| Admin | Class, Courses, Students, Documents, Settings |
| Student and individual | As today. A student also sees the institute's name and, on Home, the course to start |

- **Institutes (super admin):** totals at the top, then a list with each institute's admins, students and courses. Create an institute. Open one to add admins or students.
- **Students (admin):** add one, paste a list of names and emails, or copy the join link. Temporary passwords are shown once.
- **Courses (admin):** choose a syllabus from Documents, let Sarvam suggest topics, edit them, set a due date, publish.
- **Class (admin):** ideas most of the class got wrong, who needs help, who has not started, and scores by topic.
- **Settings:** name, role, institute, change password. A student can leave the institute.

The chat and voice assistant stay for students and individuals only, because they open student pages.

Not now: profile pictures, several teachers with separate classes, email invitations, sharing the teacher's documents for search.

## 7. What could break, and how we prevent it

| Risk | Protection |
|---|---|
| One institute sees another's data | Every admin query takes the institute from the signed-in account, never from the request. Tests try every admin request with another institute's ids |
| A student opens an admin request | Role is checked on the server for each request. One test lists every address in the app and fails if a new one has no rule |
| Existing sign-in breaks | Sign-up and login keep their requests and answers. Existing tests for them must pass unedited |
| Existing plans or checks change | The code for them is only added to, and new columns are empty for existing people |
| Someone skips the password change | The server refuses everything else until it is changed |
| Many bad temporary passwords | They are random, 14 characters, stored only as a hash, and old sessions end when one is replaced |
| A failed live update | Backup, rehearsal on a copy, and the server script puts the old version back if the new one does not start |
| AI cost | Topics and concepts are written once for each course. Present limits stay. The live total is ₹300 and a real class would need more |

## 8. Stages

Each stage ends with all tests passing. The next one starts only then.

| Stage | Work | Done when |
|---|---|---|
| 0 | Record the starting point: all 174 tests, page pictures, copy of the local database | Everything passes before any change |
| 1 | Migration, roles, password change, super admin command | Old tests pass unedited. Migration runs on a copy of real data |
| 2 | Super admin dashboard: institutes, admins, students | A super admin can set up an institute. Nobody else can open it |
| 3 | Admin's students, join link and consent, institute name in Settings and the menu | Two institutes cannot see each other in any test |
| 4 | Sample accounts by sign-in only | No link or address opens one without a password |
| 5 | Courses: syllabus, topics, publish, student starts | A student proves a course topic with the existing check |
| 6 | Class page | Figures match a hand-counted test class |
| 7 | Demo teacher, README, full regression, live update | See section 9 |

| Day | Stages |
|---|---|
| 26 Dec | 0 to 3 |
| 27 Dec | 4 and 5 |
| 28 Dec | 6 and 7, then no more features |
| 29 Dec | Testing on phones, new video, submission |

If we fall behind, we cut in this order: pasting a list of students, editing course topics after publishing, the totals on the super admin page. The class page is never cut, because it is what solves the problem. If stage 5 is not finished by the night of 27 Dec, we stop and ship stages 1 to 4 only if they are fully tested.

## 9. Testing before going live

- All API tests, old and new, with simulated AI.
- Every page as super admin, admin, student, individual and signed out, at 320, 390, 820 and 1440 pixels, in light and dark.
- The present journeys again: sign up, plan, study, prove, documents, chat, voice, Control Tower, downloads.
- A small run with the real AI: one 1 to 2 page syllabus and one student check.
- The migration rehearsed on a copy of the live database, comparing the counts before and after.
- The live update needs a clear yes, a backup and the hotspot.

## 10. Commits

Nothing is committed before midnight. Then one commit for each finished stage, and at least one pushed every day to 29 Dec.
