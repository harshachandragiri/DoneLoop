import type { Goal, Replan as Change } from '@doneloop/shared';
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { api } from '../api.ts';
import { duration, plural, shortDay, WEEKDAYS } from '../format.ts';
import { daysApart } from '../study.ts';
import { Button, ErrorNote, Panel, Pill, Skeleton } from './kit.tsx';
import { Num } from './SessionRow.tsx';

type Settings = Omit<Change, 'version'>;
/** Shows what a change would do to the running plan. Nothing is saved until the learner accepts. */
export function ReplanPreview({ goal, change, accept, onDone, onCancel }: { goal: Goal; change: Settings; accept: string; onDone?: () => void; onCancel?: () => void }) {
  const qc = useQueryClient();
  const full: Change = { version: goal.planVersion!, ...change };
  const q = useQuery({ queryKey: ['replan', goal.id, goal.completion, full], queryFn: () => api.previewReplan(goal.id, full), placeholderData: keepPreviousData });
  const save = useMutation({
    mutationFn: () => api.replan(goal.id, full),
    onSuccess: (g) => {
      qc.setQueryData(['goal'], g);
      onDone?.();
    },
  });
  if (q.isPending) return <Skeleton className="h-52" />;
  if (q.error) return <ErrorNote error={q.error} onRetry={() => void q.refetch()} />;
  const p = q.data;
  const deadline = change.deadline ?? goal.deadline;
  const span = Math.max(1, daysApart(goal.today, p.finish > deadline ? p.finish : deadline));
  const at = (day: string) => `${Math.min(100, Math.max(0, (100 * daysApart(goal.today, day)) / span))}%`;
  const moved = daysApart(p.finishNow, p.finish);
  return (
    <div className={q.isPlaceholderData ? 'opacity-70' : ''}>
      <div aria-live="polite">
        <p className="flex flex-wrap items-center gap-3 text-xl font-semibold">{`Finishes ${shortDay(p.finish)}`}<Pill tone={p.fits ? 'ok' : 'warn'}>{p.fits ? (p.spareDays ? `${plural(p.spareDays, 'day')} to spare` : 'Just in time') : `${plural(p.daysLate, 'day')} late`}</Pill></p>
        <p className="mt-1 text-mute">
          {moved ? `${plural(Math.abs(moved), 'day')} ${moved < 0 ? 'earlier' : 'later'} than now. ` : ''}{`${duration(p.leftMinutes)} left to learn.`}
          {p.missedMinutes > 0 && ` ${duration(p.missedMinutes)} of missed work is spread over the days left.`}
          {p.freedMinutes > 0 && ` ${duration(p.freedMinutes)} is freed by topics you have proven.`}
        </p>
      </div>
      <div aria-hidden="true" className="relative mt-5 mb-9 h-3 rounded-full bg-(--planned)">
        <span className={`absolute inset-y-0 left-0 rounded-full transition-[width] ${p.fits ? 'bg-(--done)' : 'bg-warn'}`} style={{ width: at(p.finish) }} />
        <span className="absolute -inset-y-1.5 w-0.5 bg-ink" style={{ left: `calc(${at(deadline)} - 2px)` }} />
        <span className="absolute top-full left-0 mt-1.5 text-[13px] text-mute">Today</span>
        <span className="absolute top-full mt-1.5 -translate-x-full text-[13px] whitespace-nowrap text-mute" style={{ left: `max(${at(deadline)}, 12rem)` }}>{`Deadline ${shortDay(deadline)}`}</span>
      </div>
      {p.nextDays.length > 0 && (
        <>
          <h3 className="font-semibold">Your next study days</h3>
          <ul className="mt-1">
            {p.nextDays.map((d) => (
              <li key={d.day} className="flex flex-wrap items-center gap-x-4 gap-y-1.5 border-t border-line py-2.5 first:border-0">
                <span className="w-28 text-[15px] text-mute">{shortDay(d.day)}</span>
                {d.items.map((s, i) => {
                  const n = goal.topics.findIndex((t) => t.id === s.topicId);
                  return <span key={i} className="flex min-w-0 items-center gap-2 text-[15px]"><Num n={n + 1} />{`${s.kind === 'revise' ? 'Revise ' : ''}${goal.topics[n]?.title}, ${duration(s.minutes)}`}</span>;
                })}
              </li>
            ))}
          </ul>
        </>
      )}
      {save.error && <div className="mt-3"><ErrorNote error={save.error} /></div>}
      <div className="mt-4 flex flex-wrap items-center gap-3">
        <Button busy={save.isPending} disabled={!p.fits || q.isPlaceholderData} onClick={() => save.mutate()}>{accept}</Button>
        {onCancel && <Button kind="secondary" onClick={onCancel}>Keep the plan as it is</Button>}
        <span className="text-sm text-mute">{p.fits ? 'Finished sessions stay as they are.' : p.dailyMinutesToFit ? `It would fit at ${duration(p.dailyMinutesToFit)} a day, or with a later deadline.` : 'Even 8 hours a day is not enough. Move the deadline.'}</span>
      </div>
    </div>
  );
}

/** The server accepts a deadline up to two years away. */
const LATEST = 730;
const track = 'mt-2 block h-11 w-full cursor-pointer accent-(--accent)';
export function WhatIf({ goal }: { goal: Goal }) {
  const now = { dailyMinutes: goal.dailyMinutes, studyDays: goal.studyDays, deadline: goal.deadline };
  const [v, setV] = useState(now);
  const [saved, setSaved] = useState(false);
  const days = [...v.studyDays].sort();
  const change: Settings = {
    ...(v.dailyMinutes !== now.dailyMinutes && { dailyMinutes: v.dailyMinutes }),
    ...(days.join() !== [...now.studyDays].sort().join() && { studyDays: days }),
    ...(v.deadline !== now.deadline && { deadline: v.deadline }),
  };
  const set = (x: Partial<typeof now>) => {
    setSaved(false);
    setV({ ...v, ...x });
  };
  const changed = Object.keys(change).length > 0;
  const missed = goal.sessions.some((s) => s.day < goal.today && !s.done);
  const ahead = daysApart(goal.today, v.deadline);
  return (
    <Panel aria-labelledby="what-if">
      <h2 id="what-if" className="text-xl font-semibold">What if you changed the plan?</h2>
      <p className="mt-1 text-mute">Move a slider to see the result. Nothing is saved until you accept.</p>
      <div className="mt-5 grid gap-x-10 gap-y-6 lg:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
        <div className="flex flex-col gap-5">
          <label className="font-medium">
            <span className="flex justify-between gap-3">Time per study day<strong>{duration(v.dailyMinutes)}</strong></span>
            <input type="range" className={track} min={60} max={480} step={30} value={v.dailyMinutes} aria-valuetext={duration(v.dailyMinutes)} onChange={(e) => set({ dailyMinutes: Number(e.target.value) })} />
          </label>
          <label className="font-medium">
            <span className="flex justify-between gap-3">Deadline<strong>{shortDay(v.deadline)}</strong></span>
            <input type="range" className={track} min={1} max={Math.min(LATEST, Math.max(120, daysApart(goal.today, now.deadline) + 60))} value={Math.max(1, ahead)} aria-valuetext={shortDay(v.deadline)} onChange={(e) => set({ deadline: new Date(Date.parse(`${goal.today}T00:00:00Z`) + Number(e.target.value) * 864e5).toISOString().slice(0, 10) })} />
          </label>
          <fieldset className="m-0 border-0 p-0">
            <legend className="mb-1.5 font-medium">Study days</legend>
            <div className="flex flex-wrap gap-2">
              {[1, 2, 3, 4, 5, 6, 0].map((d) => (
                <label key={d} className="inline-flex min-h-11 min-w-13 cursor-pointer items-center justify-center rounded-xl border border-line bg-well px-2 font-semibold text-mute has-checked:border-accent has-checked:bg-tint has-checked:text-ink has-focus-visible:outline-3 has-focus-visible:outline-accent">
                  <input type="checkbox" className="sr-only" checked={v.studyDays.includes(d)} disabled={v.studyDays.length === 1 && v.studyDays[0] === d} onChange={(e) => set({ studyDays: e.target.checked ? [...v.studyDays, d] : v.studyDays.filter((x) => x !== d) })} />
                  {WEEKDAYS[d]}
                </label>
              ))}
            </div>
          </fieldset>
          {changed && <button type="button" className="min-h-11 self-start font-semibold text-accent" onClick={() => setV(now)}>Back to the current plan</button>}
        </div>
        <div className="min-w-0">
          {saved && <p role="status" className="mb-3 font-semibold text-ok">Your plan is updated.</p>}
          {changed || missed ? (
            <ReplanPreview goal={goal} change={change} accept={changed ? 'Use this plan' : 'Spread the missed work'} onDone={() => setSaved(true)} />
          ) : (
            <p className="text-lg font-semibold">{`Now: finishes ${shortDay(goal.feasibility.finish)}, deadline ${shortDay(goal.deadline)}.`}</p>
          )}
        </div>
      </div>
    </Panel>
  );
}
