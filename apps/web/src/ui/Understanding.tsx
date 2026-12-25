import { type Check, type Goal, SURE } from '@doneloop/shared';
import { Link } from 'react-router';
import { duration, plural, shortDay } from '../format.ts';
import type { Progress } from '../study.ts';
import { Panel, Pill } from './kit.tsx';
import { Num } from './SessionRow.tsx';

const Key = ({ colour, children }: { colour: string; children: string }) => <span className="flex items-center gap-2"><span className={`size-3 rounded-[3px] ${colour}`} />{children}</span>;

/** Two bars on one 0 to 100 scale: time put in, and what a check proved. The gap between them is the point. */
export function Understanding({ goal, topics }: { goal: Goal; topics: Progress['topics'] }) {
  const proven = topics.filter((t) => t.passed).length;
  const studied = topics.filter((t) => t.planned && t.done >= t.planned).length;
  return (
    <Panel aria-labelledby="understanding">
      <div className="flex flex-wrap items-baseline justify-between gap-x-6 gap-y-2">
        <h2 id="understanding" className="text-xl font-semibold">{`${plural(studied, 'topic')} studied, ${proven} proven`}</h2>
        <p className="flex flex-wrap gap-x-5 gap-y-1 text-sm text-mute"><Key colour="bg-(--done)">Studied</Key><Key colour="bg-(--proven)">Best check</Key><span className="flex items-center gap-2"><span className="h-3.5 w-0.5 bg-ink" />{`Pass mark ${goal.passMark}%`}</span></p>
      </div>
      <ol className="mt-3">
        {topics.map((t) => {
          const share = t.planned ? Math.round((100 * t.done) / t.planned) : t.passed ? 100 : 0;
          return (
            <li key={t.id} className="grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-x-4 gap-y-2 border-t border-line py-3 first:border-0 md:grid-cols-[auto_minmax(0,1.1fr)_minmax(0,1.6fr)_170px]">
              <Num n={t.number} />
              <Link to={`/prove?topic=${t.id}`} className="inline-block min-h-6 font-semibold hover:text-accent">{t.title}</Link>
              <span aria-hidden="true" className="relative col-span-3 row-start-2 flex flex-col gap-0.5 md:col-span-1 md:row-start-auto">
                <span className="h-2.5 rounded-r-[4px] bg-(--planned)"><span className="block h-full rounded-r-[4px] bg-(--done)" style={{ width: `${share}%` }} /></span>
                <span className="h-2.5 rounded-r-[4px] bg-(--planned)"><span className="block h-full rounded-r-[4px] bg-(--proven)" style={{ width: `${t.best ?? 0}%` }} /></span>
                <span className="absolute -inset-y-1 w-0.5 bg-ink" style={{ left: `calc(${goal.passMark}% - 1px)` }} />
              </span>
              <span className="text-right text-sm text-mute tabular-nums">{`${duration(t.done)} of ${duration(t.planned)}`}<br />{t.best === null ? 'Not checked' : `${t.best}%, ${t.passed ? 'proven' : 'not yet'}`}</span>
            </li>
          );
        })}
      </ol>
    </Panel>
  );
}

/** How often each feeling of certainty was right. */
export function Confidence({ checks }: { checks: Check[] }) {
  const all = checks.flatMap((c) => c.review?.questions ?? []);
  if (!all.length) return null;
  const rows = ([3, 2, 1] as const).map((n) => {
    const mine = all.filter((q) => q.sure === n);
    return { n, of: mine.length, right: mine.filter((q) => q.choice === q.correct).length };
  });
  const certain = rows[0]!;
  return (
    <Panel aria-labelledby="confidence">
      <h2 id="confidence" className="text-xl font-semibold">{certain.of ? `When you feel certain, you are right ${plural(certain.right, 'time')} out of ${certain.of}` : 'How sure you were, against how right'}</h2>
      <ul className="mt-3">
        {rows.map((r) => (
          <li key={r.n} className="grid grid-cols-[96px_minmax(0,1fr)_110px] items-center gap-4 border-t border-line py-3 first:border-0">
            <span className="font-semibold">{SURE[r.n]}</span>
            <span aria-hidden="true" className="h-4 overflow-hidden rounded-r-[4px] bg-(--planned)"><span className="block h-full rounded-r-[4px] bg-(--proven)" style={{ width: `${r.of ? (100 * r.right) / r.of : 0}%` }} /></span>
            <span className="text-right text-sm text-mute tabular-nums">{r.of ? `${r.right} of ${r.of} right` : 'Not used yet'}</span>
          </li>
        ))}
      </ul>
      {certain.of > certain.right && <p className="mt-2 text-[15px] text-mute">The answers you were certain about and got wrong come first in what to prepare.</p>}
    </Panel>
  );
}

export function CheckLog({ goal, checks }: { goal: Goal; checks: Check[] }) {
  const done = checks.filter((c) => c.status === 'finished').reverse();
  return (
    <Panel aria-labelledby="checks">
      <h2 id="checks" className="text-xl font-semibold">Checks</h2>
      {!done.length && <p className="mt-1 text-mute">No checks yet. <Link to="/prove" className="font-semibold text-accent">Prove a topic</Link></p>}
      <ul className="mt-2">
        {done.map((c) => (
          <li key={c.id} className="flex flex-wrap items-center gap-x-4 gap-y-1 border-t border-line py-3 first:border-0">
            <Num n={goal.topics.findIndex((t) => t.id === c.topicId) + 1} />
            <span className="min-w-0 flex-[1_1_180px]"><span className="block font-semibold">{goal.topics.find((t) => t.id === c.topicId)?.title}</span><span className="text-sm text-mute">{`${c.finishedOn ? shortDay(c.finishedOn) : ''}. Quiz ${c.quizScore}%, explaining ${c.talkScore}%`}</span></span>
            <Pill tone={c.passed ? 'ok' : 'warn'}>{`${c.score}%, ${c.passed ? 'passed' : 'not yet'}`}</Pill>
          </li>
        ))}
      </ul>
    </Panel>
  );
}
