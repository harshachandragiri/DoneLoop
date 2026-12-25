import type { Goal } from '@doneloop/shared';
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { Link } from 'react-router';
import { api } from '../api.ts';
import { duration, longDay, shortDay } from '../format.ts';
import { Button, ErrorNote, PageHeader, Panel, Skeleton } from '../ui/kit.tsx';
import { SessionRow } from '../ui/SessionRow.tsx';
import { useMark } from '../useMark.ts';

const DAYS_SHOWN = 8;
const WEEKS_SHOWN = 4;
const step = (day: string, n: number) => new Date(Date.parse(`${day}T00:00:00Z`) + n * 864e5).toISOString().slice(0, 10);
const weekday = (day: string) => new Date(`${day}T00:00:00Z`).getUTCDay();
const monday = (day: string) => step(day, -((weekday(day) + 6) % 7));

/** The wide layout: one row per week, one column per day that is ever studied. */
function Board({ goal, days, busy, onMark }: { goal: Goal; days: string[]; busy: boolean; onMark: (id: string, done: boolean) => void }) {
  const columns = [1, 2, 3, 4, 5, 6, 0].filter((d) => days.some((x) => weekday(x) === d));
  const weeks = [...new Set(days.map(monday))];
  const hue = new Map(goal.topics.map((t, i) => [t.id, 185 + ((i * 47) % 150)]));
  const title = (id: string) => goal.topics.find((t) => t.id === id)?.title ?? '';
  return (
    <div className="hidden flex-col gap-3 lg:flex">
      {weeks.map((w) => (
        <section key={w} aria-label={`Week of ${longDay(w)}`} className="glass p-3">
          <div className="grid gap-2" style={{ gridTemplateColumns: `repeat(${columns.length}, minmax(0, 1fr))` }}>
            {columns.map((c) => {
              const day = step(w, (c + 6) % 7);
              const items = goal.sessions.filter((s) => s.day === day);
              return (
                <div key={c} className={`flex min-h-32 min-w-0 flex-col gap-1.5 rounded-xl p-2 ${day === goal.today ? 'today' : ''}`}>
                  <h2 className={`text-sm font-semibold ${day === goal.today ? 'text-ink' : 'text-mute'}`}>{day === goal.today ? `Today, ${shortDay(day).split(', ')[1]}` : shortDay(day)}</h2>
                  {items.map((s) => (
                    <label key={s.id} title={title(s.topicId)} className={`block3d flex cursor-pointer flex-col gap-1 rounded-xl p-2 ${s.done ? 'block-done' : ''}`} style={{ '--h': hue.get(s.topicId) } as React.CSSProperties}>
                      <span className={`line-clamp-2 text-[14px] leading-tight font-semibold break-words ${s.done ? 'line-through' : ''}`}>{title(s.topicId)}</span>
                      <span className="mt-auto flex items-center justify-between gap-1 text-[13px]">
                        {s.kind === 'revise' ? 'Revise' : duration(s.minutes)}
                        <input type="checkbox" className="tick size-5 shrink-0" checked={s.done} disabled={busy} onChange={(e) => onMark(s.id, e.target.checked)} />
                      </span>
                    </label>
                  ))}
                </div>
              );
            })}
          </div>
        </section>
      ))}
    </div>
  );
}

export function Schedule() {
  const q = useQuery({ queryKey: ['goal'], queryFn: api.goal });
  const [all, setAll] = useState(false);
  const mark = useMark();
  if (q.isPending) return <Skeleton className="h-96" />;
  if (q.error) return <ErrorNote error={q.error} onRetry={() => void q.refetch()} />;
  const goal = q.data;
  if (!goal?.sessions.length)
    return (
      <>
        <PageHeader title="My Schedule" />
        <Panel>
          <h2 className="text-xl font-semibold">{goal ? 'Your plan is waiting for approval' : 'No plan yet'}</h2>
          <p className="mt-1 text-mute">Your study days appear here once you approve a plan.</p>
          <Link to={goal ? '/goal' : '/'} className="mt-4 inline-flex min-h-11 items-center rounded-xl bg-accent px-4.5 font-semibold text-on-accent">{goal ? 'Review the plan' : 'Set a goal'}</Link>
        </Panel>
      </>
    );
  const days = [...new Set(goal.sessions.map((s) => s.day))];
  const firstOpen = days.findIndex((d) => d >= goal.today || goal.sessions.some((s) => s.day === d && !s.done));
  const shown = all ? days : days.slice(Math.max(0, firstOpen), Math.max(0, firstOpen) + DAYS_SHOWN);
  const title = (id: string) => goal.topics.find((t) => t.id === id)?.title ?? '';
  return (
    <>
      <PageHeader title="My Schedule">{`${duration(goal.dailyMinutes)} a day at most. New learning finishes ${shortDay(goal.feasibility.finish)}. Your deadline is ${shortDay(goal.deadline)}.`}</PageHeader>
      {mark.error && <ErrorNote error={mark.error} />}
      <Board goal={goal} days={all ? days : days.filter((d) => d >= monday(days[Math.max(0, firstOpen)]!) && d < step(monday(days[Math.max(0, firstOpen)]!), 7 * WEEKS_SHOWN))} busy={mark.isPending} onMark={(id, done) => mark.mutate({ id, done })} />
      <div className="grid items-start gap-4 md:grid-cols-2 lg:hidden">
        {shown.map((d) => {
          const items = goal.sessions.filter((s) => s.day === d);
          return (
            <section key={d} aria-label={longDay(d)} className={`rounded-2xl border bg-solid p-4 ${d === goal.today ? 'border-accent' : 'border-line'}`}>
              <h2 className="flex justify-between gap-3 text-[17px] font-semibold">
                <span>{d === goal.today ? `Today, ${shortDay(d)}` : longDay(d)}</span>
                <span className="font-medium text-mute">{duration(items.reduce((n, s) => n + s.minutes, 0))}</span>
              </h2>
              <ul className="mt-1">{items.map((s) => <SessionRow key={s.id} session={s} title={title(s.topicId)} busy={mark.isPending} onChange={(done) => mark.mutate({ id: s.id, done })} />)}</ul>
            </section>
          );
        })}
      </div>
      {days.length > DAYS_SHOWN && <Button kind="secondary" className="self-start" onClick={() => setAll(!all)}>{all ? 'Show less' : 'Show the whole plan'}</Button>}
    </>
  );
}
