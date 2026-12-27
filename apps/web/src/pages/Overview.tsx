import type { Goal } from '@doneloop/shared';
import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router';
import { api } from '../api.ts';
import { duration, shortDay, WEEKDAYS } from '../format.ts';
import { monday, progress, step, studies, weekday, type Progress, type Study } from '../study.ts';
import { Bars, Legend } from '../ui/Charts.tsx';
import { Greeting, NextUp, today as summary } from '../ui/HomeTop.tsx';
import { ErrorNote, Panel, Skeleton } from '../ui/kit.tsx';
import { SessionRow } from '../ui/SessionRow.tsx';
import { useMark } from '../useMark.ts';
import { CourseOffers } from '../ui/CourseOffer.tsx';
import { RecallDue, recallsDue } from '../ui/Recall.tsx';
import { Tabs, useTab, type Tab } from '../ui/Tabs.tsx';
import { CreatePlan } from '../ui/CreatePlan.tsx';

const LINK = 'inline-flex min-h-11 items-center justify-center rounded-xl bg-accent px-4.5 font-semibold text-on-accent';
const MORE = 'inline-flex min-h-11 items-center font-semibold text-accent';

type Part = 'today' | 'missed' | 'recall' | 'soon' | 'week';
/** The plan in small parts, so that only one list is open at a time. */
function PlanTabs({ goal, all, p }: { goal: Goal; all: Study[]; p: Progress }) {
  const mark = useMark();
  const missed = all.filter((s) => s.day < goal.today && !s.done);
  const today = all.filter((s) => s.day === goal.today);
  const soon = all.filter((s) => s.day > goal.today && !s.done).slice(0, 7);
  const recall = recallsDue(goal).length;
  const late: Tab<Part>[] = missed.length ? [['missed', 'Missed', missed.length]] : [];
  const now: Tab<Part>[] = [['today', 'Today', today.filter((s) => !s.done).length]];
  // On a day without study, missed work is the first thing to see.
  const TABS: Tab<Part>[] = [...(today.length ? [...now, ...late] : [...late, ...now]), ...(recall ? [['recall', 'Recall', recall] as const] : []), ['soon', 'Coming up'], ['week', 'This week']];
  const [tab, setTab] = useTab(TABS, 'show');
  const row = (s: Study, showDay = false) => <SessionRow key={s.key} study={s} showDay={showDay} busy={mark.isPending} onChange={(done) => mark.mutate({ ids: s.ids, done })} />;
  const start = monday(goal.today);
  const minutes = (list: Study[]) => duration(list.reduce((n, s) => n + s.minutes, 0));
  return (
    <section aria-label="Your study" className="flex min-w-0 flex-col gap-4">
      <Tabs tabs={TABS} now={tab} onPick={setTab} label="Your study" />
      {mark.error && <ErrorNote error={mark.error} />}
      {tab === 'recall' ? <RecallDue goal={goal} /> : (
        <Panel>
          {tab === 'today' && (today.length ? <><p className="text-mute">{`${minutes(today)} planned. Tick each one when you finish.`}</p><ul className="mt-1">{today.map((s) => row(s))}</ul></> : <p className="text-mute">No study is planned today.</p>)}
          {tab === 'missed' && <><p className="text-mute">{`${minutes(missed)} from earlier days.`} <Link to="/plan" className="font-semibold text-accent">Spread it over the days left</Link></p><ul className="mt-1">{missed.slice(0, 7).map((s) => row(s, true))}</ul>{missed.length > 7 && <Link to="/schedule" className={MORE}>See all in the schedule</Link>}</>}
          {tab === 'soon' && <><ul>{soon.map((s) => row(s, true))}</ul>{!soon.length && <p className="text-mute">Nothing left in the plan.</p>}<Link to="/schedule" className={MORE}>See the whole schedule</Link></>}
          {tab === 'week' && <><div className="mb-3 flex flex-wrap items-baseline justify-between gap-2"><p className="font-semibold">{`${duration(p.week.done)} of ${duration(p.week.planned)}`}</p><Legend /></div><Bars name="Study this week by day" points={p.days.filter((d) => d.day >= start && d.day < step(start, 7))} label={(d) => WEEKDAYS[weekday(d)]} tip={shortDay} now={goal.today} /><Link to="/progress" className={MORE}>See all progress</Link></>}
        </Panel>
      )}
    </section>
  );
}

export function Overview() {
  const q = useQuery({ queryKey: ['goal'], queryFn: api.goal });
  if (q.isPending) return <Skeleton className="h-96" />;
  if (q.error) return <ErrorNote error={q.error} onRetry={() => void q.refetch()} />;
  const goal = q.data;
  if (!goal)
    return (
      <>
        <Greeting>Make a plan by talking, or fill in a form. You review it before anything is scheduled.</Greeting>
        <CourseOffers hasPlan={false} />
        <CreatePlan />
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
        <CourseOffers hasPlan />
      </>
    );
  const all = studies(goal);
  const p = progress(goal);
  return (
    <>
      <Greeting>{summary(goal, all)}</Greeting>
      <CourseOffers hasPlan />
      <NextUp goal={goal} p={p} all={all} />
      <PlanTabs goal={goal} all={all} p={p} />
    </>
  );
}
