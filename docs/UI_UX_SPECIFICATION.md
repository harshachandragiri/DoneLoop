# UI and UX Specification

> This is an early design from the start of the project, and the app changed while we built it. For how DoneLoop works today, read the [technical overview](TECHNICAL_OVERVIEW.md).

## 1. Direction

Visual reference: [DoneLoop app design](https://claude.ai/artifact/Q51zRrVY2rHwCMUBBdG2TH) (private to the owner until shared).

Glassmorphism, dark-first, with an equal light theme. **Glass carries meaning:** each topic is a glass vessel that fills only with proven understanding. A finished but unproven topic is visibly empty. Panels are frosted glass over contour lines, so the blur has something to refract.

**Rules that keep glass usable**

- Blur is used on at most 6 panels per screen, never on list items or nested inside another blurred panel. Phones use 12 px.
- Where `backdrop-filter` is unsupported, or the user prefers reduced transparency or more contrast, panels use `surface-solid`.
- Never animate a blurred element.

## 2. Design tokens

CSS variables consumed by Tailwind. Components never use raw hex values. The theme follows the system until the user picks one, and is applied before first paint.

| Token | Dark | Light | Use |
|---|---|---|---|
| `bg` | `#0A1020` | `#CFE0F8` | Page |
| `glass` | `rgba(28,42,74,0.58)` | `rgba(255,255,255,0.66)` | Panels, with 18 px blur |
| `surface-solid` | `#16223D` | `#F5F9FF` | Fallback without blur, menus, graph nodes |
| `well` | `rgba(6,12,26,0.45)` | `rgba(255,255,255,0.60)` | Inputs and tracks |
| `border` | `rgba(170,198,255,0.18)` | `rgba(20,50,110,0.18)` | Dividers |
| `border-lit` | `rgba(214,228,255,0.30)` | `rgba(255,255,255,0.95)` | Top edge of glass |
| `text` | `#EAF0FB` | `#0D1830` | Body |
| `text-muted` | `#A9B7D0` | `#36435C` | Secondary |
| `accent` | `#8DB8FF` | `#1A52CC` | Actions, focus, active |
| `on-accent` | `#06101F` | `#FFFFFF` | Text on accent |
| `success` | `#5CD0A4` | `#0C6243` | Mastered, done |
| `warning` | `#EDBD5C` | `#744B00` | Needs attention, close to target |
| `danger` | `#FFA7A1` | `#A62520` | Errors, below target |
| `proof` | `#4D8DFF` | `#2F6BE6` | Liquid in a mastery vessel |

The lowest calculated text contrast is 4.77:1, including text on tinted labels over the brightest background area. Rendered screens are checked again in Stage 1.

- **Type:** Anek Latin and Anek Devanagari, self-hosted. Anek is one family across Indian scripts, so mixed Hindi and English text looks consistent. Other scripts are added as needed. JetBrains Mono for code. Scale 13, 14, 16, 20, 27, 34, 50, 76.
- **Spacing:** multiples of 4 px. **Radius:** 12 px controls, 18 px panels.
- **Motion:** 120–200 ms, disabled under `prefers-reduced-motion`.
- Status always has an icon and a word, never colour alone.

## 3. Layout

- 1024 px and wider: 240 px sidebar, collapsible to 64 px. 640–1023 px: icon rail. Below 640 px: bottom bar with Home, Plan, Learn, Ask and Mastery; everything else in a drawer. Primary actions sit within thumb reach.
- Top bar: goal switcher, pending approvals, notifications, account menu.
- The selected goal is stored in the URL, so links and refreshes keep it.

**Built pages.** One name each, the same in the menu, the title, the address and the assistant: Home `/`, Schedule `/schedule`, Plan `/plan`, Prove it `/prove`, Practice test `/practice-test`, Progress `/progress`, Documents `/documents`, Trace Panel `/trace-panel`, Settings `/settings`. The old `/goal`, `/control-tower`, `/check` and `/check/test` redirect.

The full blueprint planned these:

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
| Teach back | AI student, live transcript, ideas understood so far | Speak, type, pause, end |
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
