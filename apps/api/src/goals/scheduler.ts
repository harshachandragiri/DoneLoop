import type { Feasibility } from '@doneloop/shared';

/** Pure and deterministic: the same input always gives the same plan. No model calls. */
export interface PlanTopic {
  minutes: number;
  requires: number[];
}
export interface PlanInput {
  topics: PlanTopic[];
  dailyMinutes: number;
  /** 0 is Sunday. */
  studyDays: number[];
  start: string;
  /** Minutes of the first day that are already used. */
  used?: number;
  /** Revisions still owed from an earlier version of the plan. */
  revisions?: { topic: number; due: string }[];
}
export interface PlannedSession {
  topic: number;
  kind: 'learn' | 'revise';
  day: string;
  minutes: number;
}

const BLOCK = 30;
const MAX_BLOCK = 90;
const REVISE = 15;
const REVISE_AFTER_DAYS = [3, 10];
/** Longer than the largest plan allowed: 30 topics of 20 hours, with one hour on one day a week, take 12 years. A plan that is saved must always open. */
const MAX_DAYS = 365 * 16;

export const addDays = (day: string, n: number) => new Date(Date.parse(`${day}T00:00:00Z`) + n * 864e5).toISOString().slice(0, 10);
export const daysBetween = (a: string, b: string) => Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 864e5);
const weekday = (day: string) => new Date(`${day}T00:00:00Z`).getUTCDay();

/** Topics in an order that respects prerequisites, otherwise keeping the given order. Null if there is a cycle. */
export function studyOrder(topics: Pick<PlanTopic, 'requires'>[]): number[] | null {
  const done = new Set<number>();
  const order: number[] = [];
  while (order.length < topics.length) {
    const next = topics.findIndex((t, i) => !done.has(i) && t.requires.every((r) => done.has(r)));
    if (next < 0) return null;
    done.add(next);
    order.push(next);
  }
  return order;
}

/** Plans until all learning is placed. Revisions that would fall after the last learning day are included too. */
export function plan({ topics, dailyMinutes, studyDays, start, used = 0, revisions: owed = [] }: PlanInput): PlannedSession[] {
  const order = studyOrder(topics);
  if (!order) throw new Error('Topics depend on each other in a loop');
  const queue = order.map((topic) => ({ topic, left: Math.ceil(topics[topic]!.minutes / BLOCK) * BLOCK })).filter((q) => q.left > 0);
  const revisions = [...owed].sort((a, b) => (a.due < b.due ? -1 : a.due > b.due ? 1 : 0));
  const out: PlannedSession[] = [];
  for (let i = 0; i < MAX_DAYS && (queue.length || revisions.length); i++) {
    const day = addDays(start, i);
    if (!studyDays.includes(weekday(day))) continue;
    let left = dailyMinutes - (i === 0 ? used : 0);
    // Revision may use at most a quarter of a day, so it never crowds out learning.
    let reviseLeft = Math.floor(dailyMinutes / 4);
    for (let r = revisions.findIndex((x) => x.due <= day); r >= 0 && reviseLeft >= REVISE && left >= REVISE; r = revisions.findIndex((x) => x.due <= day)) {
      out.push({ topic: revisions.splice(r, 1)[0]!.topic, kind: 'revise', day, minutes: REVISE });
      left -= REVISE;
      reviseLeft -= REVISE;
    }
    while (queue.length && left >= BLOCK) {
      const head = queue[0]!;
      const minutes = Math.min(head.left, MAX_BLOCK, Math.floor(left / BLOCK) * BLOCK);
      out.push({ topic: head.topic, kind: 'learn', day, minutes });
      head.left -= minutes;
      left -= minutes;
      if (head.left === 0) {
        queue.shift();
        for (const n of REVISE_AFTER_DAYS) revisions.push({ topic: head.topic, due: addDays(day, n) });
        revisions.sort((a, b) => (a.due < b.due ? -1 : a.due > b.due ? 1 : 0));
      }
    }
  }
  if (queue.length) throw new Error('The plan is too long to schedule');
  return out;
}

export const finishDay = (sessions: PlannedSession[]) => sessions.reduce((max, s) => (s.kind === 'learn' && s.day > max ? s.day : max), '');

/** `already` is the finish day to report when nothing is left to learn. */
export function feasibility(input: PlanInput, deadline: string, already = input.start): Feasibility {
  const finish = finishDay(plan(input)) || already;
  let dailyMinutesToFit: number | null = null;
  for (let m = 60; m <= 480; m += BLOCK) {
    if (finishDay(plan({ ...input, dailyMinutes: m })) <= deadline) {
      dailyMinutesToFit = m;
      break;
    }
  }
  let topicsThatFit = input.topics.length;
  if (finish > deadline) while (topicsThatFit > 0 && finishDay(plan({ ...input, topics: input.topics.slice(0, topicsThatFit).map((t) => ({ ...t, requires: t.requires.filter((r) => r < topicsThatFit) })), revisions: [] })) > deadline) topicsThatFit--;
  return {
    topicsThatFit,
    fits: finish <= deadline,
    neededMinutes: input.topics.reduce((n, t) => n + t.minutes, 0),
    finish,
    daysLate: Math.max(0, daysBetween(deadline, finish)),
    dailyMinutesToFit,
  };
}

export interface Running {
  topics: (PlanTopic & { passed: boolean })[];
  sessions: PlannedSession[];
  done: boolean[];
  today: string;
  dailyMinutes: number;
  studyDays: number[];
}
/** What is still left to study. Finished work stays finished, and a topic already proven needs no more learning. */
export function remaining({ topics, sessions, done, today, dailyMinutes, studyDays }: Running) {
  const learnt = topics.map(() => 0);
  let used = 0;
  const revisions: { topic: number; due: string }[] = [];
  sessions.forEach((s, i) => {
    if (done[i]) {
      if (s.kind === 'learn') learnt[s.topic]! += s.minutes;
      if (s.day === today) used += s.minutes;
    }
  });
  const left = topics.map((t, i) => (t.passed ? 0 : Math.max(0, t.minutes - learnt[i]!)));
  // Revision of a topic that still needs learning is planned again after that learning.
  sessions.forEach((s, i) => {
    if (s.kind === 'revise' && !done[i] && left[s.topic] === 0) revisions.push({ topic: s.topic, due: s.day < today ? today : s.day });
  });
  const input: PlanInput = { topics: topics.map((t, i) => ({ minutes: left[i]!, requires: t.requires })), dailyMinutes, studyDays, start: today, used: Math.min(used, dailyMinutes), revisions };
  const missed = sessions.reduce((n, s, i) => n + (!done[i] && s.day < today && left[s.topic]! > 0 && s.kind === 'learn' ? s.minutes : 0), 0);
  const freed = topics.reduce((n, t, i) => n + (t.passed ? sessions.reduce((m, s, k) => m + (s.topic === i && s.kind === 'learn' && !done[k] ? s.minutes : 0), 0) : 0), 0);
  return { input, left: left.reduce((n, m) => n + m, 0), missed, freed };
}
