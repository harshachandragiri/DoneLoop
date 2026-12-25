import type { AssistantReply, Check, DocumentInfo, Goal, Answer, Reminders, TopicTest } from '@doneloop/shared';
import { z } from 'zod';
import { addDays, daysBetween } from '../goals/scheduler.ts';

/**
 * Answers questions about the learner's own records.
 * The model only picks from the tables and fields described here. Code checks that choice, runs it over rows that were
 * already loaded for this one learner, and does all the arithmetic. No SQL is written, so nothing else can be reached.
 */
type Kind = 'text' | 'date' | 'number' | 'minutes' | 'percent' | 'yesno';
type Value = string | number | boolean | null;
type Row = Record<string, Value>;
interface Table {
  about: string;
  fields: Record<string, [Kind, string]>;
}
export const CATALOGUE = {
  what_next: {
    about: 'Everything still to do, already in the right order, first thing first. Use it for "what is next", "what should I do" and "what is planned today or tomorrow". Never sort it.',
    fields: { order: ['number', '1 is the next thing'], action: ['text', 'study, revise, take the check, or prepare and try the check again'], topic: ['text', 'topic title'], day: ['date', 'planned day. Checks are for today'], length: ['minutes', 'how long, empty for a check'] },
  },
  study: {
    about: 'One row for each planned study block, past and future. Use it for study time in a period, what is planned on a day, and missed work.',
    fields: {
      day: ['date', 'planned day'], week: ['date', 'the Monday of the planned week'], topic: ['text', 'topic title'], topic_number: ['number', 'topic number'],
      kind: ['text', 'learn or revise'], studied_minutes: ['minutes', 'time really studied, 0 if not done'], planned_minutes: ['minutes', 'planned length, done or not'], to_do: ['yesno', 'still ahead, today or later'], status: ['text', 'done, missed, today (still to do today) or upcoming'], done_on: ['date', 'day it was finished, empty if not done'], done_week: ['date', 'the Monday of the week it was finished'],
    },
  },
  topics: {
    about: 'One row for each topic of the plan, with its overall standing.',
    fields: {
      number: ['number', 'topic number'], topic: ['text', 'topic title'], covers: ['text', 'what the learner should be able to do'], builds_on: ['text', 'earlier topics it needs'], planned: ['minutes', 'learning time planned'], studied: ['minutes', 'learning time done'], left: ['minutes', 'learning time still to do'],
      best_check: ['percent', 'best check score, empty if never checked'], state: ['text', 'proven, not passed, ready to prove (studied but not checked), in progress or not started'], finishes: ['date', 'last planned learning day'],
    },
  },
  checks: {
    about: 'One row for each finished check, which is a quiz plus explaining the topic back. Passing one is what makes a topic proven.',
    fields: { day: ['date', 'day it was finished'], topic: ['text', 'topic title'], score: ['percent', 'final score'], quiz: ['percent', 'quiz half'], explaining: ['percent', 'explaining half'], passed: ['yesno', 'reached the pass mark'] },
  },
  quiz_answers: {
    about: 'One row for each quiz question answered, in checks, practice tests and recall checks. Use it for confidence against correctness.',
    fields: { day: ['date', 'day answered'], topic: ['text', 'topic title'], idea: ['text', 'idea tested'], right: ['yesno', 'answered correctly'], sure: ['text', 'guessing, fairly sure or certain'], from: ['text', 'check, practice test or recall check'] },
  },
  weak_points: {
    about: 'What to prepare next, from the latest check of each topic that is not proven.',
    fields: { topic: ['text', 'topic title'], idea: ['text', 'the idea to work on'], why: ['text', 'certain but wrong, wrong, not explained, unclear or lucky guess'] },
  },
  documents: {
    about: 'One row for each uploaded document. This is about the files, not what they say.',
    fields: { name: ['text', 'file name'], folder: ['text', 'folder, empty if none'], pages: ['number', 'number of pages'], added: ['date', 'day it was uploaded'], status: ['text', 'ready, reading or failed'] },
  },
  questions_asked: {
    about: 'One row for each question the learner asked about their documents.',
    fields: { day: ['date', 'day asked'], question: ['text', 'the question'], answered: ['yesno', 'the documents had the answer'] },
  },
  reminders: {
    about: 'One row for each way to be reminded: email and WhatsApp.',
    fields: { channel: ['text', 'email or whatsapp'], state: ['text', 'on, off, not set up, or not available on this server'], time: ['text', 'time of day'], weekly_summary: ['yesno', 'a weekly summary is on'], last_sent: ['date', 'last day one was sent'] },
  },
  plan: {
    about: 'A single row about the plan as a whole.',
    fields: {
      goal: ['text', 'the goal'], daily_time: ['minutes', 'study time per study day'], deadline: ['date', 'deadline'], finishes: ['date', 'day the learning finishes at the present pace'], days_to_spare: ['number', 'days between finishing and the deadline, negative if late'],
      studied: ['percent', 'share of the learning time done'], total_studied: ['minutes', 'all time really studied so far, with revision'], total_planned: ['minutes', 'all time in the plan'], behind: ['minutes', 'study time behind today, 0 if on time'], topics_total: ['number', 'number of topics'], topics_proven: ['number', 'number of proven topics'], pass_mark: ['percent', 'score a check needs'], days_in_a_row: ['number', 'study days in a row, today included once something is done'],
    },
  },
} as const satisfies Record<string, Table>;
type Name = keyof typeof CATALOGUE;
const NAMES = Object.keys(CATALOGUE) as [Name, ...Name[]];
export type Records = Record<Name, Row[]>;

const monday = (day: string) => addDays(day, -((new Date(`${day}T00:00:00Z`).getUTCDay() + 6) % 7));
const SURE = ['', 'guessing', 'fairly sure', 'certain'];
const WHY = { sure_wrong: 'certain but wrong', wrong: 'wrong', missing: 'not explained', unclear: 'unclear', guess: 'lucky guess' };

/** Every row comes from services that are already limited to one learner. */
export function records(goal: Goal | null, checks: Check[], tests: TopicTest[], documents: DocumentInfo[], answers: Answer[], reminders: Reminders): Records {
  const today = goal?.today ?? new Date().toISOString().slice(0, 10);
  const title = (id: string) => goal?.topics.find((t) => t.id === id)?.title ?? '';
  const sessions = goal?.sessions ?? [];
  const finished = checks.filter((c) => c.status === 'finished');
  const sum = (l: { minutes: number }[]) => l.reduce((n, s) => n + s.minutes, 0);
  const on = (s: Goal['sessions'][number]) => (s.done ? (s.doneOn ?? s.day) : null);
  const planned = new Set([...sessions.map((s) => s.day), ...(goal?.missedDays ?? [])]);
  const active = new Set(sessions.flatMap((s) => on(s) ?? []));
  let streak = 0;
  for (let d = today, i = 0; i < 800; d = addDays(d, -1), i++) {
    if (active.has(d)) streak++;
    else if (planned.has(d) && d !== today) break;
  }
  const ahead = sessions.filter((s) => !s.done && s.day >= today).sort((a, b) => (a.day < b.day ? -1 : a.day > b.day ? 1 : 0));
  const left = (id: string) => sessions.some((s) => s.topicId === id && s.kind === 'learn' && !s.done);
  const started = (id: string) => sessions.some((s) => s.topicId === id && s.kind === 'learn' && s.done);
  // Today's study first, then checks that can be taken now, then the days after.
  const block = (s: Goal['sessions'][number]) => ({ action: s.kind === 'learn' ? 'study' : 'revise', topic: title(s.topicId), day: s.day, length: s.minutes });
  const toProve = (goal?.topics ?? []).filter((t) => !t.passed && started(t.id) && !left(t.id)).map((t) => ({ action: t.best === null ? 'take the check' : 'prepare and try the check again', topic: t.title, day: today, length: null }));
  return {
    what_next: [...ahead.filter((s) => s.day === today).map(block), ...toProve, ...ahead.filter((s) => s.day > today).map(block)].map((r, i) => ({ order: i + 1, ...r })),
    study: sessions.map((s) => {
      const d = on(s);
      return { day: s.day, week: monday(s.day), topic: title(s.topicId), topic_number: goal!.topics.findIndex((t) => t.id === s.topicId) + 1, kind: s.kind, studied_minutes: s.done ? s.minutes : 0, planned_minutes: s.minutes, to_do: !s.done && s.day >= today, status: s.done ? 'done' : s.day < today ? 'missed' : s.day === today ? 'today' : 'upcoming', done_on: d, done_week: d && monday(d) };
    }),
    topics: (goal?.topics ?? []).map((t, i) => {
      const mine = sessions.filter((s) => s.topicId === t.id && s.kind === 'learn');
      const done = sum(mine.filter((s) => s.done));
      const all = sum(mine);
      const state = t.passed ? 'proven' : t.best !== null ? 'not passed' : all && done >= all ? 'ready to prove' : done ? 'in progress' : 'not started';
      return { number: i + 1, topic: t.title, covers: t.objective, builds_on: t.requires.map((r) => goal!.topics[r]?.title).join(', ') || null, planned: all, studied: done, left: all - done, best_check: t.best, state, finishes: mine.at(-1)?.day ?? null };
    }),
    checks: finished.map((c) => ({ day: c.finishedOn, topic: title(c.topicId), score: c.score, quiz: c.quizScore, explaining: c.talkScore, passed: c.passed })),
    quiz_answers: [
      ...finished.flatMap((c) => (c.review?.questions ?? []).map((q) => ({ day: c.finishedOn, topic: title(c.topicId), idea: q.about, right: q.choice === q.correct, sure: SURE[q.sure]!, from: 'check' }))),
      ...tests.flatMap((t) => (t.review ?? []).map((q) => ({ day: t.finishedOn, topic: title(q.topicId), idea: q.about, right: q.choice === q.correct, sure: SURE[q.sure]!, from: t.recall ? 'recall check' : 'practice test' }))),
    ],
    weak_points: (goal?.topics ?? []).filter((t) => !t.passed).flatMap((t) => (finished.filter((c) => c.topicId === t.id).at(-1)?.gaps ?? []).map((g) => ({ topic: t.title, idea: g.about, why: WHY[g.kind] }))),
    documents: documents.map((d) => ({ name: d.name, folder: d.folder || null, pages: d.pageCount, added: d.createdAt.slice(0, 10), status: d.status === 'ready' || d.status === 'failed' ? d.status : 'reading' })),
    questions_asked: answers.map((a) => ({ day: a.createdAt.slice(0, 10), question: a.question, answered: a.grounding !== 'not_found' })),
    reminders: (['email', 'whatsapp'] as const).map((channel) => {
      const c = reminders[channel];
      const usable = c.connected && c.verified;
      return { channel, state: !c.connected ? 'not available on this server' : !c.verified ? 'not set up' : c.on ? 'on' : 'off', time: usable ? reminders.time : null, weekly_summary: usable ? reminders.weekly : null, last_sent: reminders.sent.find((x) => x.channel === channel && x.status === 'sent')?.day ?? null };
    }),
    plan: goal
      ? [{ goal: goal.title, daily_time: goal.dailyMinutes, deadline: goal.deadline, finishes: goal.feasibility.finish, days_to_spare: daysBetween(goal.feasibility.finish, goal.deadline), studied: goal.completion, total_studied: sum(sessions.filter((s) => s.done)), total_planned: sum(sessions), behind: Math.max(0, sum(sessions.filter((s) => s.day < today)) - sum(sessions.filter((s) => s.done))), topics_total: goal.topics.length, topics_proven: goal.topics.filter((t) => t.passed).length, pass_mark: goal.passMark, days_in_a_row: streak }]
      : [],
  };
}

/** Models write an unused field as null, an empty string or nothing at all. All of them mean the same. */
const Name = z.string().nullish().transform((v) => v || null);
export const Query = z.object({
  table: z.enum(NAMES),
  /** In plain words, for the heading above the figures. */
  title: z.string(),
  where: z.array(z.object({ field: z.string(), is: z.enum(['=', '!=', '<', '<=', '>', '>=', 'contains', 'empty', 'not empty']), value: z.union([z.string(), z.number(), z.boolean()]).nullish().transform((v) => (v === null || v === undefined ? null : String(v))) })).nullish().transform((v) => v ?? []),
  group_by: Name,
  measure: z.enum(['list', 'count', 'sum', 'average', 'lowest', 'highest']),
  of: Name,
  show: z.array(z.string()).nullish().transform((v) => (v ?? []).slice(0, 6)),
  sort_by: Name,
  descending: z.boolean().nullish().transform((v) => v ?? false),
  limit: z.number().nullish().transform((v) => (v && v >= 1 ? Math.min(30, Math.floor(v)) : null)),
});
export type Query = z.infer<typeof Query>;

const fieldsOf = (t: Name) => CATALOGUE[t].fields as Record<string, [Kind, string]>;
/** Says what is wrong with a query in words the model can act on. Null means it can run. */
export function problem(q: Query): string | null {
  const f = fieldsOf(q.table);
  const unknown = [q.group_by, q.of, ...q.show, ...q.where.map((w) => w.field)].filter((x): x is string => Boolean(x) && !f[x!]);
  if (unknown.length) return `Table ${q.table} has no field ${unknown.join(', ')}. Its fields are ${Object.keys(f).join(', ')}.`;
  if (['sum', 'average', 'lowest', 'highest'].includes(q.measure)) {
    if (!q.of) return `${q.measure} needs a field in "of".`;
    const kind = f[q.of]![0];
    if (['sum', 'average'].includes(q.measure) && !['number', 'minutes', 'percent'].includes(kind)) return `${q.measure} needs a number, and ${q.of} is ${kind}.`;
  }
  for (const w of q.where) {
    if (w.is.includes('empty')) continue;
    const kind = f[w.field]![0];
    if (w.value === null) return `The filter on ${w.field} needs a value.`;
    if (kind === 'date' && !/^\d{4}-\d{2}-\d{2}$/.test(w.value)) return `Dates look like 2026-12-30, not "${w.value}".`;
    if (['number', 'minutes', 'percent'].includes(kind) && Number.isNaN(Number(w.value))) return `${w.field} needs a number, not "${w.value}".`;
  }
  return null;
}

function show(v: Value, kind: Kind): string {
  if (v === null || v === '') return 'None';
  if (kind === 'yesno') return v ? 'Yes' : 'No';
  if (kind === 'percent') return `${Math.round(Number(v))}%`;
  if (kind === 'minutes') {
    const m = Math.round(Number(v));
    return [Math.floor(m / 60) && `${Math.floor(m / 60)} h`, m % 60 && `${m % 60} min`].filter(Boolean).join(' ') || '0 min';
  }
  if (kind === 'date') return new Intl.DateTimeFormat('en-IN', { timeZone: 'UTC', weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' }).format(new Date(`${v}T00:00:00Z`));
  if (kind === 'number') return String(Math.round(Number(v) * 10) / 10);
  return String(v);
}
const word = (s: string) => {
  const t = s.replace(/_/g, ' ');
  return t[0]!.toUpperCase() + t.slice(1);
};

export type Result = AssistantReply['tables'][number];
/** Runs a checked query. Pure: the same rows and query always give the same figures. */
export function run(q: Query, all: Records): Result {
  const f = fieldsOf(q.table);
  const compare = (a: Value, b: Value) => (a === b ? 0 : a === null ? 1 : b === null ? -1 : a < b ? -1 : 1);
  const rows = all[q.table].filter((r) =>
    q.where.every((w) => {
      const v = r[w.field] ?? null;
      if (w.is === 'empty') return v === null || v === '';
      if (w.is === 'not empty') return v !== null && v !== '';
      if (v === null) return w.is === '!=';
      const kind = f[w.field]![0];
      const text = w.value!.trim().toLowerCase();
      if (w.is === 'contains') return String(v).toLowerCase().includes(text);
      const mine = kind === 'text' ? String(v).toLowerCase() : kind === 'yesno' ? Boolean(v) : v;
      const theirs = kind === 'yesno' ? /^(yes|true|1)$/.test(text) : ['number', 'minutes', 'percent'].includes(kind) ? Number(text) : text;
      const c = compare(mine, theirs);
      return { '=': c === 0, '!=': c !== 0, '<': c < 0, '<=': c <= 0, '>': c > 0, '>=': c >= 0 }[w.is];
    }));
  const measured = (list: Row[]): Value => {
    if (q.measure === 'count' || q.measure === 'list') return list.length;
    const values = list.map((r) => r[q.of!] ?? null).filter((v): v is string | number | boolean => v !== null);
    if (q.measure === 'sum') return values.reduce<number>((n, v) => n + Number(v), 0);
    if (!values.length) return null;
    if (q.measure === 'average') return values.reduce<number>((n, v) => n + Number(v), 0) / values.length;
    return values.sort(compare)[q.measure === 'lowest' ? 0 : values.length - 1]!;
  };
  const kind: Kind = q.measure === 'count' || q.measure === 'list' ? 'number' : f[q.of!]![0];
  const label = q.measure === 'count' || q.measure === 'list' ? 'Count' : word(`${q.measure === 'sum' ? 'total' : q.measure} ${q.of}`);
  const turn = q.descending ? -1 : 1;
  const limit = q.limit ?? 30;
  if (q.group_by) {
    const key = q.group_by;
    const groups = new Map<Value, Row[]>();
    for (const r of rows) groups.set(r[key] ?? null, [...(groups.get(r[key] ?? null) ?? []), r]);
    const list = [...groups].map(([k, l]) => [k, measured(l)] as const).sort((a, b) => turn * (q.sort_by && q.sort_by === key ? compare(a[0], b[0]) : q.sort_by || q.limit ? compare(a[1], b[1]) : compare(a[0], b[0]) * turn));
    return { title: q.title, columns: [word(key), label], rows: list.slice(0, limit).map(([k, v]) => [show(k, f[key]![0]), show(v, kind)]) };
  }
  if (q.measure !== 'list') return { title: q.title, columns: [label], rows: [[show(measured(rows), kind)]] };
  const columns = q.show.length ? [...new Set(q.show)] : Object.keys(f).slice(0, 5);
  // This one is in order already, and a reversed list would answer with the last thing instead of the next.
  const by = q.table !== 'what_next' && q.sort_by && f[q.sort_by] ? q.sort_by : null;
  const sorted = by ? [...rows].sort((a, b) => turn * compare(a[by] ?? null, b[by] ?? null)) : rows;
  const shown = sorted.slice(0, limit).map((r) => columns.map((c) => show(r[c] ?? null, f[c]![0])));
  return { title: rows.length > shown.length ? `${q.title} (${shown.length} of ${rows.length})` : q.title, columns: columns.map(word), rows: shown };
}

export const GUIDE = (today: string) => `Tables for records, with their fields:
${NAMES.map((n) => `${n}: ${CATALOGUE[n].about}\n${Object.entries(fieldsOf(n)).map(([k, [kind, about]]) => `  - ${k} (${kind}): ${about}`).join('\n')}`).join('\n')}
How to fill a query:
- measure: list to see rows, count for how many, sum, average, lowest or highest for a field in "of".
- where: conditions that must all hold. Dates are YYYY-MM-DD, yesno values are yes or no.
- group_by: a field, to get one figure for each value. Otherwise null.
- show: for list, the fields to show. Otherwise empty.
- sort_by, descending and limit: for "best", "worst", "next" or "latest".
- What comes next, or what to do: what_next, measure list, limit 3.
- Weakest: weak_points first, then checks with the lowest score. A topic that is not started or not checked is not weak.
- title: 2 to 6 words that name the figure, in the language of the question.
- Time really studied is the sum of study.studied_minutes. For a week or a day, filter by done_on or done_week. The total so far is plan.total_studied. Never report planned time as studied.
Today is ${today}. This week started on ${monday(today)}, and last week was ${addDays(monday(today), -7)} to ${addDays(monday(today), -1)}.`;

/** Digits of the Indian scripts sit in blocks of 128 characters, so all of them map to 0 to 9 the same way. */
export const digits = (s: string): string[] => s.normalize('NFKC').replace(/[\u0966-\u0D6F]/g, (c) => ((n) => (n < 10 ? String(n) : c))((c.charCodeAt(0) - 0x966) % 0x80)).match(/\d+(?:\.\d+)?/g) ?? [];
