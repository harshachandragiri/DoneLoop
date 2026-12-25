import type { Goal } from '@doneloop/shared';
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { Link } from 'react-router';
import { api } from '../api.ts';
import { duration, plural, shortDay, WEEKDAYS } from '../format.ts';
import { monday, progress, step, studies, weekday } from '../study.ts';
import { Bars, Legend } from '../ui/Charts.tsx';
import { Greeting, NextUp, today as summary } from '../ui/HomeTop.tsx';
import { ErrorNote, Panel, Skeleton } from '../ui/kit.tsx';
import { Num, SessionRow } from '../ui/SessionRow.tsx';
import { Vessels } from '../ui/Vessels.tsx';
import { useMark } from '../useMark.ts';
import { standing } from './Check.tsx';
import { OpenSample } from '../ui/Sample.tsx';
import { RecallDue } from '../ui/Recall.tsx';
import { RemindMe } from '../ui/RemindMe.tsx';
import { CreatePlan } from '../ui/CreatePlan.tsx';

const LINK = 'inline-flex min-h-11 items-center justify-center rounded-xl bg-accent px-4.5 font-semibold text-on-accent';
const MORE = 'inline-flex min-h-11 items-center font-semibold text-accent';

function Rack({ goal }: { goal: Goal }) {
  const p = progress(goal);
  // Starts on the topic being studied now.
  const current = p.topics.find((t) => !t.passed && t.done < t.planned) ?? p.topics.find((t) => !t.passed) ?? p.topics.at(-1)!;
  const [picked, setPicked] = useState<string | null>(null);
  const t = p.topics.find((x) => x.id === picked) ?? current;
  return (
    <Panel aria-label="Progress" className="grid grid-cols-[minmax(0,1fr)] items-end gap-x-10 gap-y-7 lg:grid-cols-[minmax(230px,1fr)_minmax(0,3fr)]">
      <div className="flex h-full flex-col justify-between gap-6">
        <div aria-live="polite" className="min-h-32">
          <p className="text-sm text-mute">{t.id === current.id ? 'Studying now' : `Topic ${t.number}`}</p>
          <h2 className="mt-1 text-xl leading-tight font-semibold">{t.title}</h2>
          <p className="mt-1.5 text-[15px] text-mute">{`${duration(t.done)} of ${duration(t.planned)} studied. ${standing(t)?.label ?? 'Not checked yet'}.`}</p>
          <Link to={`/prove?topic=${t.id}`} className={MORE}>{t.passed ? 'See the review' : 'Prove this topic'}</Link>
        </div>
        <div className="flex items-end gap-4">
          <span className="text-[56px] leading-[0.85] font-bold tracking-[-0.03em] sm:text-[72px]">{goal.completion}%</span>
          <span className="text-mute">{`studied, and ${p.topics.filter((x) => x.passed).length} of ${plural(p.topics.length, 'topic')} proven`}</span>
        </div>
      </div>
      <div className="min-w-0">
        <Vessels topics={p.topics} selected={t.id} onSelect={setPicked} proven={Object.fromEntries(p.topics.flatMap((x) => (x.best === null ? [] : [[x.id, x.best]])))} />
        <p className="mt-3 text-sm text-mute">Each marble is study you finished. Green liquid is your best check. A tick means proven.</p>
      </div>
    </Panel>
  );
}

export function Overview() {
  const q = useQuery({ queryKey: ['goal'], queryFn: api.goal });
  const mark = useMark();
  if (q.isPending) return <Skeleton className="h-96" />;
  if (q.error) return <ErrorNote error={q.error} onRetry={() => void q.refetch()} />;
  const goal = q.data;
  if (!goal)
    return (
      <>
        <Greeting>Make a plan by talking, or fill in a form. You review it before anything is scheduled.</Greeting>
        <CreatePlan />
        <Panel aria-label="Sample" className="flex flex-wrap items-center justify-between gap-4"><p className="min-w-0 flex-[1_1_300px] text-mute">Want to look around first? Open a made-up learner with three and a half weeks of study, checks and documents.</p><OpenSample /></Panel>
      </>
    );
  if (goal.status === 'draft')
    return (
      <>
        <Greeting>Your plan is ready to review.</Greeting>
        <Panel>
          <h2 className="text-xl font-semibold break-words first-letter:uppercase">{goal.title}</h2>
          <p className="mt-1 text-mute">Nothing is scheduled until you approve it.</p>
          <Link to="/plan" className={`${LINK} mt-4`}>Review the plan</Link>
        </Panel>
      </>
    );
  const all = studies(goal);
  const p = progress(goal);
  const missed = all.filter((s) => s.day < goal.today && !s.done);
  const today = all.filter((s) => s.day === goal.today);
  const soon = all.filter((s) => s.day > goal.today && !s.done).slice(0, 7);
  const row = (s: (typeof all)[number], showDay = false) => <SessionRow key={s.key} study={s} showDay={showDay} busy={mark.isPending} onChange={(done) => mark.mutate({ ids: s.ids, done })} />;
  const start = monday(goal.today);
  return (
    <>
      <Greeting>{summary(goal, all)}</Greeting>
      <Rack goal={goal} />
      <NextUp goal={goal} p={p} all={all} />
      {missed.length > 0 && <RemindMe goal={goal} />}
      <RecallDue goal={goal} />
      {mark.error && <ErrorNote error={mark.error} />}
      <div className="grid items-start gap-5 xl:grid-cols-2">
        <div className="flex min-w-0 flex-col gap-5">
        <Panel aria-labelledby="today">
          <h2 id="today" className="text-xl font-semibold">Today{today.length ? `, ${duration(today.reduce((n, s) => n + s.minutes, 0))}` : ''}</h2>
          {today.length ? <ul className="mt-2">{today.map((s) => row(s))}</ul> : <p className="mt-1 text-mute">No study planned today.</p>}
          {missed.length > 0 && (
            <>
              <h3 className="mt-5 font-semibold text-warn">{`Missed, ${duration(missed.reduce((n, s) => n + s.minutes, 0))}`}</h3>
              <ul className="mt-1">{missed.slice(0, 4).map((s) => row(s, true))}</ul>
            </>
          )}
        </Panel>
        <Panel aria-labelledby="week">
          <div className="mb-3 flex flex-wrap items-baseline justify-between gap-2">
            <h2 id="week" className="text-xl font-semibold">{`This week, ${duration(p.week.done)} of ${duration(p.week.planned)}`}</h2>
            <Legend />
          </div>
          <Bars name="Study this week by day" points={p.days.filter((d) => d.day >= start && d.day < step(start, 7))} label={(d) => WEEKDAYS[weekday(d)]} tip={shortDay} now={goal.today} />
          <Link to="/progress" className={MORE}>See all progress</Link>
        </Panel>
        </div>
        <Panel aria-labelledby="soon">
          <h2 id="soon" className="text-xl font-semibold">Coming up</h2>
          <ul className="mt-2">
            {soon.map((s) => (
              <li key={s.key} className="flex min-h-14 items-center gap-3 border-t border-line py-2 first:border-0">
                <Num n={s.number} />
                <span className="min-w-0 flex-1">
                  <span className="block font-semibold">{s.title}</span>
                  <span className="text-sm text-mute">{s.kind === 'learn' ? 'Learn and practise' : 'Quick revision'}, {duration(s.minutes)}</span>
                </span>
                <span className="text-sm whitespace-nowrap text-mute">{shortDay(s.day)}</span>
              </li>
            ))}
            {!soon.length && <li className="py-2 text-mute">Nothing left in the plan.</li>}
          </ul>
          <Link to="/schedule" className={MORE}>See the whole schedule</Link>
        </Panel>
      </div>
    </>
  );
}
