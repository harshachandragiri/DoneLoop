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
const MAX_DAYS = 365 * 5;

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
export function plan({ topics, dailyMinutes, studyDays, start }: PlanInput): PlannedSession[] {
  const order = studyOrder(topics);
  if (!order) throw new Error('Topics depend on each other in a loop');
  const queue = order.map((topic) => ({ topic, left: Math.ceil(topics[topic]!.minutes / BLOCK) * BLOCK }));
  const revisions: { topic: number; due: string }[] = [];
  const out: PlannedSession[] = [];
  for (let i = 0; i < MAX_DAYS && (queue.length || revisions.length); i++) {
    const day = addDays(start, i);
    if (!studyDays.includes(weekday(day))) continue;
    let left = dailyMinutes;
    // Revision may use at most a quarter of a day, so it never crowds out learning.
    let reviseLeft = Math.floor(dailyMinutes / 4);
    for (let r = revisions.findIndex((x) => x.due <= day); r >= 0 && reviseLeft >= REVISE; r = revisions.findIndex((x) => x.due <= day)) {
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

export function feasibility(input: PlanInput, deadline: string): Feasibility {
  const finish = finishDay(plan(input));
  let dailyMinutesToFit: number | null = null;
  for (let m = 60; m <= 480; m += BLOCK) {
    if (finishDay(plan({ ...input, dailyMinutes: m })) <= deadline) {
      dailyMinutesToFit = m;
      break;
    }
  }
  return {
    fits: finish <= deadline,
    neededMinutes: input.topics.reduce((n, t) => n + t.minutes, 0),
    finish,
    daysLate: Math.max(0, daysBetween(deadline, finish)),
    dailyMinutesToFit,
  };
}
