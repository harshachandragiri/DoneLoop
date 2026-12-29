import type { AssistantReply, Check, ConceptInfo, DocumentInfo, Goal, Answer, Reminders, TopicTest } from '@doneloop/shared';
import { addDays, daysBetween } from '../goals/scheduler.ts';

/**
 * The collections a question can be about, as a graph: every collection and field says what it means, and every edge says
 * how two collections belong together. The model reads this to write a query. The rows are loaded for one person beforehand,
 * so a query can never reach anything else.
 */
export type Kind = 'text' | 'date' | 'number' | 'minutes' | 'percent' | 'yesno' | 'id';
export type Value = string | number | boolean | null;
export type Row = Record<string, Value>;
export interface Table {
  about: string;
  /** It always has one row. */
  single?: true;
  /** The same person can be in several rows, so people are counted by this field. */
  person?: string;
  /** A rank that starts again in each of something else. */
  rank?: { field: string; within: string };
  fields: Record<string, [Kind, string]>;
}
/** Two collections that belong together, and every field that has to match. */
export type Edge = [from: string, to: string, on: string[]];
/** What one kind of person may ask about. Learners, admins and super admins each have their own. */
export interface Schema { tables: Record<string, Table>; edges: Edge[] }
export const CATALOGUE = {
  what_next: {
    about: 'Everything still to do, already in the right order, first thing first. Use it for "what is next", "what should I do" and "what is planned today or tomorrow". Always ORDER BY step.',
    fields: { step: ['number', '1 is the next thing'], action: ['text', 'study, revise, take the check, or prepare and try the check again'], topic: ['text', 'topic title'], day: ['date', 'planned day. Checks are for today'], length: ['minutes', 'how long, empty for a check'] },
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
      number: ['number', 'topic number'], topic: ['text', 'topic title'], covers: ['text', 'what the learner should be able to do'], builds_on: ['text', 'earlier topics it needs'], planned: ['minutes', 'learning time planned'], studied: ['minutes', 'learning time done'], minutes_left: ['minutes', 'learning time still to do'],
      best_check: ['percent', 'best check score, empty if never checked'], state: ['text', 'proven, not passed, ready to prove (studied but not checked), in progress or not started'], finishes: ['date', 'last planned learning day'],
    },
  },
  checks: {
    about: 'One row for each finished check, which is a quiz plus explaining the topic back. Passing one is what makes a topic proven.',
    fields: { day: ['date', 'day it was finished'], week: ['date', 'the Monday of that week'], topic: ['text', 'topic title'], score: ['percent', 'final score'], quiz: ['percent', 'quiz half'], explaining: ['percent', 'explaining half'], passed: ['yesno', 'reached the pass mark'] },
  },
  quiz_answers: {
    about: 'One row for each quiz question answered, in checks, practice tests and recall checks. Use it for confidence against correctness.',
    fields: { day: ['date', 'day answered'], topic: ['text', 'topic title'], idea: ['text', 'idea tested'], correct: ['yesno', 'answered correctly'], sure: ['text', 'guessing, fairly sure or certain'], source: ['text', 'check, practice test or recall check'] },
  },
  weak_points: {
    about: 'What to prepare next, from the latest check of each topic that is not proven.',
    fields: { topic: ['text', 'topic title'], idea: ['text', 'the idea to work on'], why: ['text', 'certain but wrong, wrong, not explained, unclear or lucky guess'] },
  },
  ideas: {
    about: 'One row for each idea that was tested, strong or weak now, the same as the concept map on the Understanding page. Use it for strong and weak ideas and for how many there are.',
    fields: { idea: ['text', 'the idea'], topic: ['text', 'topic title'], state: ['text', 'strong or weak'], mistake: ['text', 'a wrong answer they were certain of, empty if none'] },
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
  my_plan: {
    single: true,
    about: 'A single row about the plan as a whole.',
    fields: {
      goal: ['text', 'the goal'], daily_time: ['minutes', 'study time per study day'], deadline: ['date', 'deadline'], finishes: ['date', 'day the learning finishes at the present pace'], days_to_spare: ['number', 'days between finishing and the deadline, negative if late'],
      studied: ['percent', 'share of the learning time done'], total_studied: ['minutes', 'all time really studied so far, with revision'], total_planned: ['minutes', 'all time in the plan'], behind: ['minutes', 'study time behind today, 0 if on time'], topics_total: ['number', 'number of topics'], topics_proven: ['number', 'number of proven topics'], pass_mark: ['percent', 'score a check needs'], days_in_a_row: ['number', 'study days in a row, today included once something is done'],
    },
  },
} as const satisfies Record<string, Table>;
export const LEARNER: Schema = {
  tables: CATALOGUE,
  edges: (['what_next', 'study', 'checks', 'quiz_answers', 'weak_points', 'ideas'] as const).map((t): Edge => [t, 'topics', ['topic']]),
};
type Name = keyof typeof CATALOGUE;
export type Records = Record<Name, Row[]>;

export const monday = (day: string) => addDays(day, -((new Date(`${day}T00:00:00Z`).getUTCDay() + 6) % 7));
const SURE = ['', 'guessing', 'fairly sure', 'certain'];
const WHY = { sure_wrong: 'certain but wrong', wrong: 'wrong', missing: 'not explained', unclear: 'unclear', guess: 'lucky guess' };

/** Every row comes from services that are already limited to one learner. */
export function records(goal: Goal | null, checks: Check[], tests: TopicTest[], documents: DocumentInfo[], answers: Answer[], reminders: Reminders, concepts: ConceptInfo[]): Records {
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
    what_next: [...ahead.filter((s) => s.day === today).map(block), ...toProve, ...ahead.filter((s) => s.day > today).map(block)].map((r, i) => ({ step: i + 1, ...r })),
    study: sessions.map((s) => {
      const d = on(s);
      return { day: s.day, week: monday(s.day), topic: title(s.topicId), topic_number: goal!.topics.findIndex((t) => t.id === s.topicId) + 1, kind: s.kind, studied_minutes: s.done ? s.minutes : 0, planned_minutes: s.minutes, to_do: !s.done && s.day >= today, status: s.done ? 'done' : s.day < today ? 'missed' : s.day === today ? 'today' : 'upcoming', done_on: d, done_week: d && monday(d) };
    }),
    topics: (goal?.topics ?? []).map((t, i) => {
      const mine = sessions.filter((s) => s.topicId === t.id && s.kind === 'learn');
      const done = sum(mine.filter((s) => s.done));
      const all = sum(mine);
      const state = t.passed ? 'proven' : t.best !== null ? 'not passed' : all && done >= all ? 'ready to prove' : done ? 'in progress' : 'not started';
      return { number: i + 1, topic: t.title, covers: t.objective, builds_on: t.requires.map((r) => goal!.topics[r]?.title).join(', ') || null, planned: all, studied: done, minutes_left: all - done, best_check: t.best, state, finishes: mine.at(-1)?.day ?? null };
    }),
    checks: finished.map((c) => ({ day: c.finishedOn, week: c.finishedOn && monday(c.finishedOn), topic: title(c.topicId), score: c.score, quiz: c.quizScore, explaining: c.talkScore, passed: c.passed })),
    quiz_answers: [
      ...finished.flatMap((c) => (c.review?.questions ?? []).map((q) => ({ day: c.finishedOn, topic: title(c.topicId), idea: q.about, correct: q.choice === q.correct, sure: SURE[q.sure]!, source: 'check' }))),
      ...tests.flatMap((t) => (t.review ?? []).map((q) => ({ day: t.finishedOn, topic: title(q.topicId), idea: q.about, correct: q.choice === q.correct, sure: SURE[q.sure]!, source: t.recall ? 'recall check' : 'practice test' }))),
    ],
    weak_points: (goal?.topics ?? []).filter((t) => !t.passed).flatMap((t) => (finished.filter((c) => c.topicId === t.id).at(-1)?.gaps ?? []).map((g) => ({ topic: t.title, idea: g.about, why: WHY[g.kind] }))),
    ideas: concepts.map((c) => ({ idea: c.name, topic: title(c.topicId), state: c.state, mistake: c.misconception })),
    documents: documents.map((d) => ({ name: d.name, folder: d.folder || null, pages: d.pageCount, added: d.createdAt.slice(0, 10), status: d.status === 'ready' || d.status === 'failed' ? d.status : 'reading' })),
    questions_asked: answers.map((a) => ({ day: a.createdAt.slice(0, 10), question: a.question, answered: a.grounding !== 'not_found' })),
    reminders: (['email', 'whatsapp'] as const).map((channel) => {
      const c = reminders[channel];
      const usable = c.connected && c.verified;
      return { channel, state: !c.connected ? 'not available on this server' : !c.verified ? 'not set up' : c.on ? 'on' : 'off', time: usable ? reminders.time : null, weekly_summary: usable ? reminders.weekly : null, last_sent: reminders.sent.find((x) => x.channel === channel && x.status === 'sent')?.day ?? null };
    }),
    my_plan: goal
      ? [{ goal: goal.title, daily_time: goal.dailyMinutes, deadline: goal.deadline, finishes: goal.feasibility.finish, days_to_spare: daysBetween(goal.feasibility.finish, goal.deadline), studied: goal.completion, total_studied: sum(sessions.filter((s) => s.done)), total_planned: sum(sessions), behind: Math.max(0, sum(sessions.filter((s) => s.day < today)) - sum(sessions.filter((s) => s.done))), topics_total: goal.topics.length, topics_proven: goal.topics.filter((t) => t.passed).length, pass_mark: goal.passMark, days_in_a_row: streak }]
      : [],
  };
}

export function show(v: Value, kind: Kind): string {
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
export const word = (s: string) => {
  const t = s.replace(/_/g, ' ');
  return t[0]!.toUpperCase() + t.slice(1);
};

/** The graph in words: what each collection is, its fields, and what it joins with. */
export const describe = ({ tables, edges }: Schema) => Object.entries(tables).map(([n, t]) => {
  const near = edges.filter((e) => e[0] === n || e[1] === n).map(([a, b, on]) => `${a === n ? b : a} ON ${on.join(' and ')}`);
  return `${n}: ${t.about}\n${Object.entries(t.fields).map(([k, [kind, about]]) => `  - ${k} (${kind}): ${about}`).join('\n')}${near.length ? `\n  joins with: ${near.join('; ')}` : ''}`;
}).join('\n');
export const now = (today: string) => `Today is ${today}. This week started on ${monday(today)}, and last week was ${addDays(monday(today), -7)} to ${addDays(monday(today), -1)}. Seven days ago was ${addDays(today, -7)}.`;

/** Digits of the Indian scripts sit in blocks of 128 characters, so all of them map to 0 to 9 the same way. */
export const digits = (s: string): string[] => s.normalize('NFKC').replace(/[\u0966-\u0D6F]/g, (c) => ((n) => (n < 10 ? String(n) : c))((c.charCodeAt(0) - 0x966) % 0x80)).match(/\d+(?:\.\d+)?/g) ?? [];

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
/** Whole dates in a text, however they are written, as 2026-12-30. */
export function dates(s: string): string[] {
  const month = '(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\\.?';
  const day = (y: string, m: number, d: string) => `${y}-${String(m).padStart(2, '0')}-${d.padStart(2, '0')}`;
  const at = (m: string) => MONTHS.indexOf(m.toLowerCase()) + 1;
  return [
    ...[...s.matchAll(/\b(\d{4})-(\d{2})-(\d{2})\b/g)].map((m) => day(m[1]!, Number(m[2]), m[3]!)),
    ...[...s.matchAll(new RegExp(`\\b(\\d{1,2})(?:st|nd|rd|th)?(?: of)? ${month},? (\\d{4})\\b`, 'gi'))].map((m) => day(m[3]!, at(m[2]!), m[1]!)),
    ...[...s.matchAll(new RegExp(`\\b${month} (\\d{1,2})(?:st|nd|rd|th)?,? (\\d{4})\\b`, 'gi'))].map((m) => day(m[3]!, at(m[1]!), m[2]!)),
  ];
}
