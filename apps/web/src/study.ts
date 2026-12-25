import type { Goal, Session } from '@doneloop/shared';

export interface Study {
  key: string;
  ids: string[];
  topicId: string;
  number: number;
  title: string;
  kind: Session['kind'];
  day: string;
  minutes: number;
  done: boolean;
}
const slug = (s: string) => s.toLowerCase().normalize('NFKD').replace(/[^\p{L}\p{M}\p{N}]+/gu, '-').replace(/^-|-$/g, '').slice(0, 60);
/** The readable part of a topic's address, such as "sql-joins". Two topics that would share one get their number. */
export function slugOf(goal: Goal, id: string): string {
  const used = new Set<string>();
  for (const [i, t] of goal.topics.entries()) {
    const own = slug(t.title);
    let name = own && !used.has(own) ? own : `${own || 'topic'}-${i + 1}`;
    while (used.has(name)) name += `-${i + 1}`;
    if (t.id === id) return name;
    used.add(name);
  }
  return 'topic';
}
/** The planner works in blocks of up to 90 minutes. To a learner, two blocks of one topic on one day are one thing to do. */
export function studies(goal: Goal): Study[] {
  const out = new Map<string, Study>();
  for (const s of goal.sessions) {
    const key = `${s.day}|${s.topicId}|${s.kind}`;
    const old = out.get(key);
    if (old) {
      old.ids.push(s.id);
      old.minutes += s.minutes;
      old.done &&= s.done;
    } else {
      const i = goal.topics.findIndex((t) => t.id === s.topicId);
      out.set(key, { key, ids: [s.id], topicId: s.topicId, number: i + 1, title: goal.topics[i]?.title ?? '', kind: s.kind, day: s.day, minutes: s.minutes, done: s.done });
    }
  }
  return [...out.values()];
}
export const step = (day: string, n: number) => new Date(Date.parse(`${day}T00:00:00Z`) + n * 864e5).toISOString().slice(0, 10);
export const daysApart = (a: string, b: string) => Math.round((Date.parse(b) - Date.parse(a)) / 864e5);
export const weekday = (day: string) => new Date(`${day}T00:00:00Z`).getUTCDay();
export const monday = (day: string) => step(day, -((weekday(day) + 6) % 7));

export interface Point {
  day: string;
  planned: number;
  done: number;
}
/** Study finished before dates were recorded counts on its planned day. */
const finishedOn = (s: Session, today: string) => s.doneOn ?? (s.day < today ? s.day : today);

export function progress(goal: Goal) {
  const { sessions, today } = goal;
  const add = (m: Map<string, number>, k: string, n: number) => m.set(k, (m.get(k) ?? 0) + n);
  const planned = new Map<string, number>();
  const done = new Map<string, number>();
  for (const s of sessions) {
    add(planned, s.day, s.minutes);
    if (s.done) add(done, finishedOn(s, today), s.minutes);
  }
  const known = [...planned.keys(), ...done.keys(), today].sort();
  const start = monday(known[0]!);
  const end = step(monday(known.at(-1)!), 6);
  const days: Point[] = [];
  for (let d = start; d <= end; d = step(d, 1)) days.push({ day: d, planned: planned.get(d) ?? 0, done: done.get(d) ?? 0 });
  const weeks: Point[] = [];
  for (let i = 0; i < days.length; i += 7) {
    const w = days.slice(i, i + 7);
    weeks.push({ day: w[0]!.day, planned: w.reduce((n, d) => n + d.planned, 0), done: w.reduce((n, d) => n + d.done, 0) });
  }
  let p = 0;
  let q = 0;
  const total = days.map((d) => ({ day: d.day, planned: (p += d.planned), done: (q += d.done) }));
  const now = total.find((d) => d.day === today)!;
  const before = total.find((d) => d.day === step(today, -1));
  // Days off do not break a streak. Today counts once something is done.
  let streak = 0;
  for (const d of days.filter((x) => x.day <= today && (x.planned || x.done || goal.missedDays.includes(x.day))).reverse()) {
    if (d.done) streak++;
    else if (d.day !== today) break;
  }
  return {
    days, weeks, total, streak,
    week: weeks.find((w) => w.day === monday(today))!,
    /** Minutes ahead (+) or behind (-). Work planned for today is not late yet. */
    lead: now.done >= now.planned ? now.done - now.planned : Math.min(0, now.done - (before?.planned ?? 0)),
    topics: goal.topics.map((t, i) => {
      const mine = sessions.filter((s) => s.topicId === t.id && s.kind === 'learn');
      const sum = (l: Session[]) => l.reduce((n, s) => n + s.minutes, 0);
      return { id: t.id, number: i + 1, title: t.title, objective: t.objective, planned: sum(mine), done: sum(mine.filter((s) => s.done)), sessions: mine.length, finished: mine.filter((s) => s.done).length, best: t.best, passed: t.passed };
    }),
  };
}
export type Progress = ReturnType<typeof progress>;
