import type { Goal } from '@doneloop/shared';
import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router';
import { api } from '../api.ts';
import { duration, plural, shortDay } from '../format.ts';
import { daysApart, type Progress, type Study } from '../study.ts';
import { PageHeader, Panel } from './kit.tsx';

const part = (hour: number) => (hour >= 5 && hour < 12 ? 'Good morning' : hour >= 12 && hour < 17 ? 'Good afternoon' : 'Good evening');
/** "Learner" is not a chosen name, so it is left out here. */
export function Greeting({ children }: { children: string }) {
  const name = useQuery({ queryKey: ['me'], queryFn: api.me }).data?.displayName;
  return <PageHeader title={`${part(new Date().getHours())}${name && name !== 'Learner' ? `, ${name}` : ''}`}>{children}</PageHeader>;
}

const sum = (list: Study[]) => list.reduce((n, s) => n + s.minutes, 0);
export function today(goal: Goal, all: Study[]): string {
  const planned = all.filter((s) => s.day === goal.today);
  const left = planned.filter((s) => !s.done);
  const missed = all.filter((s) => s.day < goal.today && !s.done);
  const now = left.length ? `You have ${duration(sum(left))} of study left today.` : planned.length ? "Today's study is done." : 'No study is planned for today.';
  return missed.length ? `${now} ${duration(sum(missed))} from earlier days is still open.` : now;
}

interface Next { label: string; title: string; why: string; to: string; action: string }
/** The one thing worth doing now. Proving comes first, because only that finishes a topic. */
export function nextStep(goal: Goal, p: Progress, all: Study[]): Next {
  const prove = (id: string) => `/prove?topic=${id}`;
  const ready = p.topics.find((t) => !t.passed && t.planned && t.done >= t.planned);
  if (ready)
    return ready.best === null
      ? { label: 'Ready to prove', title: ready.title, why: 'You have studied it. Answer questions set in real situations, then explain it in an interview.', to: prove(ready.id), action: 'Start the check' }
      : { label: 'Try again', title: ready.title, why: `Your best is ${ready.best}% and you need ${goal.passMark}%. See what to prepare first.`, to: prove(ready.id), action: 'Prepare' };
  const open = all.filter((s) => !s.done);
  const now = open.find((s) => s.day === goal.today);
  if (now) return { label: 'Study today', title: now.title, why: `${now.kind === 'learn' ? 'Learn and practise' : 'Quick revision'}, ${duration(now.minutes)}. Tick it when you finish.`, to: prove(now.topicId), action: 'Open this topic' };
  const missed = open.filter((s) => s.day < goal.today);
  if (missed.length) return { label: 'Catch up', title: missed[0]!.title, why: `${duration(sum(missed))} was missed. You can spread it over the days left.`, to: '/plan', action: 'Change the plan' };
  const later = open[0];
  if (later) return { label: `Next, on ${shortDay(later.day)}`, title: later.title, why: 'Nothing else is due now. You can look ahead if you like.', to: prove(later.topicId), action: 'Open this topic' };
  const unproven = p.topics.find((t) => !t.passed);
  if (unproven) return { label: 'Left to prove', title: unproven.title, why: 'All study is finished. This topic still needs a check.', to: prove(unproven.id), action: 'Start the check' };
  return { label: 'Goal finished', title: 'You proved every topic', why: 'Choose what you want to learn next.', to: '/plan?new=1', action: 'Set a new goal' };
}

function finish(goal: Goal): string {
  const gap = daysApart(goal.feasibility.finish, goal.deadline);
  const day = shortDay(goal.feasibility.finish);
  return gap === 0 ? `Learning finishes on your deadline, ${day}.` : `Learning finishes ${day}, ${plural(Math.abs(gap), 'day')} ${gap > 0 ? 'before' : 'after'} your deadline.`;
}

export function NextUp({ goal, p, all }: { goal: Goal; p: Progress; all: Study[] }) {
  const next = nextStep(goal, p, all);
  const facts = [
    ['This week', duration(p.week.done), `of ${duration(p.week.planned)} planned`],
    ['Against the plan', p.lead ? duration(Math.abs(p.lead)) : 'On time', p.lead > 0 ? 'ahead' : p.lead < 0 ? 'behind' : 'nothing is late'],
    ['Study days in a row', String(p.streak), 'days off do not break it'],
    ['Topics proven', `${p.topics.filter((t) => t.passed).length} of ${p.topics.length}`, `${goal.completion}% studied`],
  ];
  return (
    <div className="grid gap-5 [grid-template-columns:repeat(auto-fit,minmax(min(100%,380px),1fr))]">
      <Panel aria-labelledby="next" className="flex flex-col items-start border-accent!">
        <p className="text-sm font-semibold text-accent">{next.label}</p>
        <h2 id="next" className="mt-1 text-2xl leading-tight font-bold">{next.title}</h2>
        <p className="mt-2 mb-5 text-mute">{next.why}</p>
        <Link to={next.to} className="mt-auto inline-flex min-h-12 items-center rounded-xl bg-accent px-5 font-semibold text-on-accent">{next.action}</Link>
      </Panel>
      <Panel aria-labelledby="my-goal">
        <div className="flex items-start justify-between gap-4">
          <div className="min-w-0">
            <p className="text-sm text-mute">Your goal</p>
            <h2 id="my-goal" className="mt-1 text-xl leading-tight font-semibold break-words first-letter:uppercase">{goal.title}</h2>
          </div>
          <Link to="/plan" className="inline-flex min-h-11 shrink-0 items-center font-semibold text-accent">See the plan</Link>
        </div>
        <p className="mt-1 text-[15px] text-mute">{finish(goal)}</p>
        <dl className="mt-4 grid gap-x-6 gap-y-4 border-t border-line pt-4 [grid-template-columns:repeat(auto-fit,minmax(130px,1fr))]">
          {facts.map(([k, v, note]) => (
            <div key={k} className="min-w-0">
              <dt className="text-sm text-mute">{k}</dt>
              <dd className="mt-0.5"><span className="block text-xl leading-tight font-bold">{v}</span><span className="text-sm text-mute">{note}</span></dd>
            </div>
          ))}
        </dl>
      </Panel>
    </div>
  );
}
