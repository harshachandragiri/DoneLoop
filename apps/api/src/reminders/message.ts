import type { Goal } from '@doneloop/shared';
import { addDays } from '../goals/scheduler.ts';

const time = (m: number) => [Math.floor(m / 60) && `${Math.floor(m / 60)} h`, m % 60 && `${m % 60} min`].filter(Boolean).join(' ');
const plural = (n: number, one: string) => `${n} ${one}${n === 1 ? '' : 's'}`;
const sum = (l: { minutes: number }[]) => l.reduce((n, s) => n + s.minutes, 0);

/** Written by code from saved data, so a reminder can never claim something that is not true. Null when there is nothing to say. */
export function compose(goal: Goal | null, weekly: boolean): string[] | null {
  if (goal?.status !== 'active') return null;
  const { today, sessions, topics } = goal;
  const name = (id: string) => topics.find((t) => t.id === id)!.title;
  const lines: string[] = [];
  const due = sessions.filter((s) => s.day === today && !s.done);
  if (due.length) lines.push(`Today, ${time(sum(due))}: ${[...new Set(due.map((s) => (s.kind === 'revise' ? `revise ${name(s.topicId)}` : name(s.topicId))))].join(', ')}.`);
  const missed = sessions.filter((s) => s.day < today && !s.done && s.kind === 'learn' && !topics.find((t) => t.id === s.topicId)!.passed);
  if (missed.length) lines.push(`Missed so far: ${time(sum(missed))}. You can spread it over the days left on the Your goal page.`);
  const ready = topics.filter((t) => {
    const mine = sessions.filter((s) => s.topicId === t.id && s.kind === 'learn');
    return !t.passed && mine.length > 0 && mine.every((s) => s.done);
  });
  if (ready.length) lines.push(`Studied but not proven yet: ${ready.map((t) => t.title).join(', ')}.`);
  if (weekly && new Date(`${today}T00:00:00Z`).getUTCDay() === 1) {
    const from = addDays(today, -7);
    const done = sessions.filter((s) => s.done && (s.doneOn ?? s.day) >= from && (s.doneOn ?? s.day) < today);
    const planned = sessions.filter((s) => s.day >= from && s.day < today);
    if (planned.length || done.length) lines.unshift(`Last week you studied ${time(sum(done)) || '0 min'} of ${time(sum(planned)) || '0 min'} planned. ${plural(topics.filter((t) => t.passed).length, 'topic')} of ${topics.length} proven so far.`);
  }
  return lines.length ? lines : null;
}
