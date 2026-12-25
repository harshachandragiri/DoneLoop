# UI and UX Specification

## 1. Direction

Dark-first, calm and precise. One accent colour, clear type and few decorations. A chart appears only when it answers a question the learner has.

## 2. Design tokens

CSS variables consumed by Tailwind. Components never use raw hex values.

| Token | Dark | Light | Use |
|---|---|---|---|
| `bg` | `#0A0F1C` | `#F7F9FC` | Page |
| `surface` | `#111827` | `#FFFFFF` | Cards, sidebar |
| `surface-raised` | `#1A2336` | `#FFFFFF` with shadow | Modals, menus |
| `border` | `#273349` | `#DCE3ED` | Dividers |
| `text` | `#E8EDF6` | `#101828` | Body |
| `text-muted` | `#9AA8BF` | `#516079` | Secondary |
| `accent` | `#4D8DFF` | `#1F5FE0` | Primary action, focus, active |
| `success` | `#3FB68B` | `#157A55` | Completed, mastered |
| `warning` | `#E0A93B` | `#8F5F00` | Needs attention |
| `danger` | `#F0716C` | `#C0312B` | Errors, destructive |

Contrast is checked in Stage 1, and values are adjusted if any text pair is below 4.5:1.

- **Type:** Inter for UI, JetBrains Mono for code, self-hosted. Scale 12, 14, 16, 20, 24, 32.
- **Spacing:** multiples of 4 px. **Radius:** 6 px controls, 10 px cards.
- **Motion:** 120–200 ms, disabled under `prefers-reduced-motion`.
- Status always has an icon and a word, never colour alone.

## 3. Layout

- 1024 px and wider: 240 px sidebar, collapsible to 64 px. 640–1023 px: icon rail. Below 640 px: top bar and drawer.
- Top bar: goal switcher, pending approvals, notifications, account menu.
- The selected goal is stored in the URL, so links and refreshes keep it.

| Navigation | Route |
|---|---|
| Overview | `/` |
| My Learning Goals | `/goals`, `/goals/:id` |
| My Schedule | `/schedule` |
| Document Manager | `/documents` |
| Learning Studio | `/studio` |
| Doubt Centre | `/doubts` |
| Knowledge Workspace | `/workspace` |
| Assessments | `/assessments` |
| Voice Interviews | `/interviews` |
| My Mastery | `/mastery` |
| Agent Control Tower | `/control-tower` |
| Settings | `/settings` |

Routes for unbuilt stages show "Not available yet" with the planned stage. They never show sample data.

## 4. Screens

| Screen | Main content | Key actions |
|---|---|---|
| Overview | Today's sessions, pending approvals, completion beside mastery, next assessment | Start session, review proposal |
| Goals | Goal list; detail with syllabus outline, dependency view and milestones | Create, edit, approve, regenerate |
| Onboarding | Conversation on the left; live profile summary on the right | Answer, edit a field, approve |
| Schedule | Day, week and list views; proposal comparison | Approve, reject, request reschedule |
| Documents | Folder tree, list, preview, ingestion status | Upload, move, tag, ask, reprocess |
| Studio | Explanation, resources, exercise, session timer | Complete, ask a doubt, mark unfinished |
| Doubts | Conversation with source panel | Attach, record, answer the check |
| Workspace | Notes, cards and mind map by topic | Generate, edit, review due cards |
| Assessments | Builder, attempt view, result with evidence | Create, submit, retry failed evaluation |
| Interviews | Setup and microphone test; live session with captions; report | Start, pause, switch to text, end |
| Mastery | Topic table with score, confidence, state and evidence | Open evidence, practise |
| Control Tower | Run list, live graph, step inspector, metrics | Cancel, resume, replay, inject fault |
| Settings | Profile, availability, reminders, adaptation, privacy | Save, export, delete account |

## 5. Critical interactions

**Completion and mastery** always appear as two separately labelled figures, for example "Completed 80%" and "Demonstrated mastery 62%, 14 of 20 topics assessed".

**Plan proposal** shows what changed, why, the supporting evidence, the effect on daily time and finish date, then Approve and Reject.

**Citation** opens the document at the cited page with the quote beside it.

**Grounding label** is on every answer: "From your documents", "Partly from your documents", "Not found in your documents" or "General explanation, not from your documents".

**Control Tower graph** has a node per step with name, type, status, duration and attempt count. Dashed edges are untaken branches. Selecting a node opens attempts, calls and redacted input and output. A table view offers the same information for keyboard and screen-reader use.

## 6. States

| State | Requirement |
|---|---|
| Loading | Skeleton that matches the final layout; no spinner before 300 ms |
| Long-running | Current step name and a Cancel button. No invented percentage |
| Empty | One sentence on what belongs here, and the action that creates it |
| Error | What failed, whether work was saved, what to do next, and a copyable reference id |
| Offline | Banner, and disabled actions that need the server |
| Degraded | Names the reduced capability, for example "Voice is unavailable. You can type your answers." |

## 7. Component inventory (Stage 1)

Button, IconButton, Link, Input, Textarea, Select, Combobox, Checkbox, Radio, Switch, DatePicker, FormField, Card, Table, Tabs, Badge, StatusBadge, ProgressBar, Tooltip, Menu, Modal, Drawer, Toast, Skeleton, EmptyState, ErrorState, PageHeader, AppShell, ThemeToggle.

Radix primitives supply dialogs, menus and comboboxes, because correct focus handling is costly to rebuild. Forms use React Hook Form with the shared Zod schemas. TanStack Query owns server data. Zustand holds only UI state such as sidebar, theme and interview audio.
