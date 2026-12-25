import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { Link } from 'react-router';
import { api } from '../api.ts';
import { duration, longDay, shortDay } from '../format.ts';
import { Button, ErrorNote, PageHeader, Panel, Skeleton } from '../ui/kit.tsx';
import { monday, step, studies, weekday, type Study } from '../study.ts';
import { Num, SessionRow } from '../ui/SessionRow.tsx';
import { RecallDue } from '../ui/Recall.tsx';
import { RemindMe } from '../ui/RemindMe.tsx';
import { ReadyToProve } from './Check.tsx';
import { useMark } from '../useMark.ts';

const DAYS_SHOWN = 8;
const WEEKS_SHOWN = 4;

/** The wide layout: one row per week, one column per day that is ever studied. */
function Board({ all, days, today, busy, onMark }: { all: Study[]; days: string[]; today: string; busy: boolean; onMark: (ids: string[], done: boolean) => void }) {
  const columns = [1, 2, 3, 4, 5, 6, 0].filter((d) => days.some((x) => weekday(x) === d));
  const weeks = [...new Set(days.map(monday))];
  return (
    <Panel aria-label="Weeks" className="hidden overflow-hidden p-0! lg:block">
      {weeks.map((w) => (
        <section key={w} aria-label={`Week of ${longDay(w)}`} className="grid divide-x divide-line border-t border-line first:border-0" style={{ gridTemplateColumns: `repeat(${columns.length}, minmax(0, 1fr))` }}>
          {columns.map((c) => {
            const day = step(w, (c + 6) % 7);
            return (
              <div key={c} className={`flex min-h-36 min-w-0 flex-col gap-2 p-2.5 ${day === today ? 'bg-tint' : day < today ? 'bg-well' : ''}`}>
                <h2 className={`text-sm font-semibold ${day === today ? 'text-accent' : 'text-mute'}`}>{day === today ? `Today, ${shortDay(day).split(', ')[1]}` : shortDay(day)}</h2>
                {all.filter((s) => s.day === day).map((s) => (
                  <label key={s.key} title={s.title} className={`block-item ${s.kind === 'revise' ? 'block-revise' : ''} ${s.done ? 'block-done' : ''}`}>
                    <span className="flex items-center justify-between gap-1"><Num n={s.number} /><input type="checkbox" aria-label={`${s.title}, done`} className="tick size-5 shrink-0" checked={s.done} disabled={busy} onChange={(e) => onMark(s.ids, e.target.checked)} /></span>
                    <span className="line-clamp-3 text-[14px] leading-tight font-semibold break-words">{s.title}</span>
                    <span className="text-[13px] text-mute">{s.kind === 'revise' ? `Revise, ${duration(s.minutes)}` : duration(s.minutes)}</span>
                  </label>
                ))}
              </div>
            );
          })}
        </section>
      ))}
    </Panel>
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
        <PageHeader title="Schedule" />
        <Panel>
          <h2 className="text-xl font-semibold">{goal ? 'Your plan is waiting for approval' : 'No plan yet'}</h2>
          <p className="mt-1 text-mute">Your study days appear here once you approve a plan.</p>
          <Link to={goal ? '/plan' : '/'} className="mt-4 inline-flex min-h-11 items-center rounded-xl bg-accent px-4.5 font-semibold text-on-accent">{goal ? 'Review the plan' : 'Set a goal'}</Link>
        </Panel>
      </>
    );
  const days = [...new Set(goal.sessions.map((s) => s.day))];
  const firstOpen = days.findIndex((d) => d >= goal.today || goal.sessions.some((s) => s.day === d && !s.done));
  const shown = all ? days : days.slice(Math.max(0, firstOpen), Math.max(0, firstOpen) + DAYS_SHOWN);
  const list = studies(goal);
  return (
    <>
      <PageHeader title="Schedule">{`${duration(goal.dailyMinutes)} a day at most. New learning finishes ${shortDay(goal.feasibility.finish)}. Your deadline is ${shortDay(goal.deadline)}.`}</PageHeader>
      {mark.error && <ErrorNote error={mark.error} />}
      <RemindMe goal={goal} />
      <ReadyToProve goal={goal} />
      <RecallDue goal={goal} />
      <p className="-mt-1"><Link to="/plan" className="inline-flex min-h-11 items-center font-semibold text-accent">Missed a day, or need a different pace? Change the plan</Link></p>
      <Board all={list} today={goal.today} days={all ? days : days.filter((d) => d >= monday(days[Math.max(0, firstOpen)]!) && d < step(monday(days[Math.max(0, firstOpen)]!), 7 * WEEKS_SHOWN))} busy={mark.isPending} onMark={(ids, done) => mark.mutate({ ids, done })} />
      <div className="grid items-start gap-4 md:grid-cols-2 lg:hidden">
        {shown.map((d) => {
          const items = list.filter((s) => s.day === d);
          return (
            <section key={d} aria-label={longDay(d)} className={`rounded-2xl border bg-solid p-4 ${d === goal.today ? 'border-accent' : 'border-line'}`}>
              <h2 className="flex justify-between gap-3 text-[17px] font-semibold">
                <span>{d === goal.today ? `Today, ${shortDay(d)}` : longDay(d)}</span>
                <span className="font-medium text-mute">{duration(items.reduce((n, s) => n + s.minutes, 0))}</span>
              </h2>
              <ul className="mt-1">{items.map((s) => <SessionRow key={s.key} study={s} busy={mark.isPending} onChange={(done) => mark.mutate({ ids: s.ids, done })} />)}</ul>
            </section>
          );
        })}
      </div>
      {days.length > DAYS_SHOWN && <Button kind="secondary" className="self-start" onClick={() => setAll(!all)}>{all ? 'Show less' : 'Show the whole plan'}</Button>}
    </>
  );
}
