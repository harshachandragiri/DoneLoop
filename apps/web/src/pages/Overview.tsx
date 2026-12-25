import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router';
import { api } from '../api.ts';
import { duration, shortDay } from '../format.ts';
import { ErrorNote, PageHeader, Panel, Skeleton } from '../ui/kit.tsx';
import { SessionRow } from '../ui/SessionRow.tsx';
import { useMark } from '../useMark.ts';
import { Vessels } from '../ui/Vessels.tsx';
import { GoalForm } from './Goal.tsx';

const LINK = 'inline-flex min-h-11 items-center justify-center rounded-xl bg-accent px-4.5 font-semibold text-on-accent';

export function Overview() {
  const q = useQuery({ queryKey: ['goal'], queryFn: api.goal });
  const mark = useMark();
  if (q.isPending) return <Skeleton className="h-96" />;
  if (q.error) return <ErrorNote error={q.error} onRetry={() => void q.refetch()} />;
  const goal = q.data;
  if (!goal)
    return (
      <>
        <PageHeader title="Finished isn't the same as understood">Set a goal. DoneLoop plans it, then checks what you can prove you understand.</PageHeader>
        <GoalForm />
      </>
    );
  if (goal.status === 'draft')
    return (
      <>
        <PageHeader title="Your plan is ready to review">{goal.title}</PageHeader>
        <Panel>
          <p className="text-mute">Nothing is scheduled until you approve it.</p>
          <Link to="/goal" className={`${LINK} mt-4`}>Review the plan</Link>
        </Panel>
      </>
    );
  const missed = goal.sessions.filter((s) => s.day < goal.today && !s.done);
  const today = goal.sessions.filter((s) => s.day === goal.today);
  const soon = goal.sessions.filter((s) => s.day > goal.today && !s.done).slice(0, 3);
  const next = goal.sessions.find((s) => s.day > goal.today && !s.done);
  const title = (id: string) => goal.topics.find((t) => t.id === id)?.title ?? '';
  return (
    <>
      <PageHeader title={goal.title}>{`Deadline ${shortDay(goal.deadline)}. The plan finishes ${shortDay(goal.feasibility.finish)}.`}</PageHeader>
      <Panel aria-label="Progress" className="flex flex-wrap items-end gap-x-8 gap-y-6">
        <div className="flex flex-[1_1_180px] flex-wrap gap-x-9 gap-y-4">
          <div>
            <div className="text-[56px] leading-[0.95] font-bold tracking-[-0.03em] sm:text-[76px]">{goal.completion}%</div>
            <div className="mt-1.5 text-mute">syllabus completed</div>
          </div>
          <div>
            <div className="text-2xl leading-tight font-semibold">Not assessed</div>
            <div className="text-mute">demonstrated mastery</div>
          </div>
        </div>
        <div className="min-w-0 flex-[4_1_320px]">
          <Vessels goal={goal} />
          <p className="mt-3 text-sm text-mute lg:mt-9">A marble drops in as you finish studying. Liquid rises only when you prove you understand.</p>
        </div>
      </Panel>
      {mark.error && <ErrorNote error={mark.error} />}
      <div className="grid items-start gap-5 xl:grid-cols-2">
        <Panel aria-labelledby="today">
          <h2 id="today" className="text-xl font-semibold">Today{today.length ? `, ${duration(today.reduce((n, s) => n + s.minutes, 0))}` : ''}</h2>
          {today.length ? (
            <ul className="mt-2">{today.map((s) => <SessionRow key={s.id} session={s} title={title(s.topicId)} busy={mark.isPending} onChange={(done) => mark.mutate({ id: s.id, done })} />)}</ul>
          ) : (
            <p className="mt-1 text-mute">No study planned today.{next && ` Next is ${title(next.topicId)} on ${shortDay(next.day)}.`}</p>
          )}
          <Link to="/schedule" className="mt-3 inline-flex min-h-11 items-center font-semibold text-accent">See the whole schedule</Link>
        </Panel>
        {soon.length > 0 && (
          <Panel aria-labelledby="soon">
            <h2 id="soon" className="text-xl font-semibold">Coming up</h2>
            <ul className="mt-2">
              {soon.map((s) => (
                <li key={s.id} className="flex min-h-14 items-center justify-between gap-3 border-t border-line py-2 first:border-0">
                  <span className="min-w-0">
                    <span className="block font-semibold">{title(s.topicId)}</span>
                    <span className="text-sm text-mute">{s.kind === 'learn' ? 'Learn and practise' : 'Quick revision'}, {duration(s.minutes)}</span>
                  </span>
                  <span className="text-sm whitespace-nowrap text-mute">{shortDay(s.day)}</span>
                </li>
              ))}
            </ul>
          </Panel>
        )}
        {missed.length > 0 && (
          <Panel aria-labelledby="missed">
            <h2 id="missed" className="text-xl font-semibold">Missed, {duration(missed.reduce((n, s) => n + s.minutes, 0))}</h2>
            <ul className="mt-2">{missed.slice(0, 5).map((s) => <SessionRow key={s.id} session={s} title={title(s.topicId)} showDay busy={mark.isPending} onChange={(done) => mark.mutate({ id: s.id, done })} />)}</ul>
          </Panel>
        )}
      </div>
    </>
  );
}
