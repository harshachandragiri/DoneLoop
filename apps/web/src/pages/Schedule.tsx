import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { Link } from 'react-router';
import { api } from '../api.ts';
import { duration, longDay, shortDay } from '../format.ts';
import { Button, ErrorNote, PageHeader, Panel, Skeleton } from '../ui/kit.tsx';
import { SessionRow } from '../ui/SessionRow.tsx';
import { useMark } from '../useMark.ts';

const DAYS_SHOWN = 8;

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
      <div className="grid items-start gap-4 md:grid-cols-2">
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
      {days.length > DAYS_SHOWN && <Button kind="secondary" className="self-start" onClick={() => setAll(!all)}>{all ? 'Show fewer days' : `Show all ${days.length} days`}</Button>}
    </>
  );
}
