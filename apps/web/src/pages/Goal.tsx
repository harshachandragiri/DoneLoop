import type { Goal, TopicInput } from '@doneloop/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { FormEvent } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router';
import { api } from '../api.ts';
import { useAssist } from '../assist.tsx';
import { duration, localDay, plural, shortDay, WEEKDAYS } from '../format.ts';
import { CreatePlan } from '../ui/CreatePlan.tsx';
import { WhatIf } from '../ui/Replan.tsx';
import { Button, ErrorNote, Icon, PageHeader, Panel, Pill, Skeleton } from '../ui/kit.tsx';

const FIELD = 'w-full rounded-xl border border-line bg-well px-4 text-ink';
const HOURS = Array.from({ length: 15 }, (_, i) => 60 + i * 30);

function Days({ value, onChange }: { value: number[]; onChange: (d: number[]) => void }) {
  return (
    <fieldset className="m-0 border-0 p-0">
      <legend className="mb-1.5 font-medium">Study days</legend>
      <div className="flex flex-wrap gap-2">
        {[1, 2, 3, 4, 5, 6, 0].map((d) => (
          <label key={d} className="inline-flex min-h-11 min-w-13 cursor-pointer items-center justify-center rounded-xl border border-line bg-well px-2 font-semibold text-mute has-checked:border-accent has-checked:bg-tint has-checked:text-ink has-focus-visible:outline-3 has-focus-visible:outline-accent">
            <input type="checkbox" className="sr-only" checked={value.includes(d)} onChange={(e) => onChange(e.target.checked ? [...value, d] : value.filter((x) => x !== d))} />
            {WEEKDAYS[d]}
          </label>
        ))}
      </div>
    </fieldset>
  );
}

function DailyTime({ value, onChange, id }: { value: number; onChange: (n: number) => void; id: string }) {
  return (
    <label htmlFor={id} className="flex flex-col gap-1.5 font-medium">
      Time per study day
      <select id={id} className={`${FIELD} h-12`} value={value} onChange={(e) => onChange(Number(e.target.value))}>
        {HOURS.map((m) => <option key={m} value={m}>{duration(m)}</option>)}
      </select>
    </label>
  );
}

export function GoalForm({ onChat }: { onChat: () => void }) {
  const { form, setForm, filled, build: create } = useAssist();
  const { title, background, dailyMinutes, studyDays, deadline } = form;
  const submit = (e: FormEvent) => {
    e.preventDefault();
    create.mutate(form);
  };
  return (
    <Panel key={filled} aria-label="Set a goal" className={filled ? 'just-filled' : ''}>
      <form className="grid gap-5 md:grid-cols-2" onSubmit={submit}>
        <label className="flex flex-col gap-1.5 font-medium md:col-span-2">
          What do you want to be able to do?
          <input className={`${FIELD} h-13 text-lg`} required minLength={8} maxLength={160} value={title} placeholder="Become a production-ready AI engineer" onChange={(e) => setForm({ title: e.target.value })} />
        </label>
        <label className="flex flex-col gap-1.5 font-medium md:col-span-2">
          What do you already know?
          <textarea className={`${FIELD} min-h-24 py-3`} maxLength={600} value={background} placeholder="I write Python at work and have used the ChatGPT API once." onChange={(e) => setForm({ background: e.target.value })} />
        </label>
        <DailyTime id="daily" value={dailyMinutes} onChange={(n) => setForm({ dailyMinutes: n })} />
        <label className="flex flex-col gap-1.5 font-medium">
          Deadline
          <input type="date" className={`${FIELD} h-12`} required min={localDay(1)} value={deadline} onChange={(e) => setForm({ deadline: e.target.value })} />
        </label>
        <div className="md:col-span-2"><Days value={studyDays} onChange={(d) => setForm({ studyDays: d })} /></div>
        {create.error && <div className="md:col-span-2"><ErrorNote error={create.error} /></div>}
        <div className="flex flex-wrap items-center gap-3 md:col-span-2">
          <Button type="submit" busy={create.isPending} disabled={!studyDays.length}>{create.isPending ? 'Building your plan' : 'Build my plan'}</Button>
          <Button kind="secondary" onClick={onChat}><Icon name="mic" size={18} />Say it instead</Button>
          <span role="status" className="text-sm text-mute">{create.isPending ? 'Choosing topics and their order. This usually takes about 15 seconds.' : 'You review it before anything is scheduled.'}</span>
        </div>
      </form>
    </Panel>
  );
}

function Fit({ goal, busy, onChange }: { goal: Goal; busy: boolean; onChange: (v: { dailyMinutes?: number; deadline?: string }) => void }) {
  const f = goal.feasibility;
  if (f.fits)
    return (
      <Panel aria-label="Does it fit">
        <Pill tone="ok">It fits</Pill>
        <p className="mt-3 text-lg font-semibold">{`You finish on ${shortDay(f.finish)}, by your ${shortDay(goal.deadline)} deadline.`}</p>
        <p className="mt-1 text-mute">{`${duration(f.neededMinutes)} of learning, at ${duration(goal.dailyMinutes)} a day, with short revisions along the way.`}</p>
      </Panel>
    );
  return (
    <Panel aria-label="Does it fit">
      <Pill tone="warn">Not realistic yet</Pill>
      <p className="mt-3 text-lg font-semibold">{`This plan finishes ${plural(f.daysLate, 'day')} after your deadline.`}</p>
      <p className="mt-1 text-mute">{`It needs ${duration(f.neededMinutes)} of learning. At ${duration(goal.dailyMinutes)} a day, you finish on ${shortDay(f.finish)}. Choose what gives:`}</p>
      <div className="mt-4 flex flex-wrap gap-3">
        <Button busy={busy} onClick={() => onChange({ deadline: f.finish })}>{`Move the deadline to ${shortDay(f.finish)}`}</Button>
        {f.dailyMinutesToFit && <Button kind="secondary" busy={busy} onClick={() => onChange({ dailyMinutes: f.dailyMinutesToFit! })}>{`Study ${duration(f.dailyMinutesToFit)} a day`}</Button>}
      </div>
      <p className="mt-3 text-sm text-mute">{f.dailyMinutesToFit ? 'Or remove topics below.' : 'Even 8 hours a day is not enough. Move the deadline, or remove topics below.'}</p>
    </Panel>
  );
}

/** Removes or moves a topic while keeping the other topics' prerequisites pointing at the right ones. */
function remap(topics: TopicInput[], order: number[]): TopicInput[] {
  const at = new Map(order.map((old, i) => [old, i]));
  return order.map((old) => {
    const { title, objective, minutes, requires } = topics[old]!;
    return { title, objective, minutes, requires: requires.flatMap((r) => at.get(r) ?? []) };
  });
}

export function GoalPage() {
  const qc = useQueryClient();
  const go = useNavigate();
  const q = useQuery({ queryKey: ['goal'], queryFn: api.goal });
  const onSuccess = (g: Goal) => void qc.setQueryData(['goal'], g);
  const update = useMutation({ mutationFn: (v: { id: string; dailyMinutes?: number; deadline?: string }) => api.updateGoal(v.id, { dailyMinutes: v.dailyMinutes, deadline: v.deadline }), onSuccess });
  const topics = useMutation({ mutationFn: (v: { id: string; topics: TopicInput[] }) => api.saveTopics(v.id, v.topics), onSuccess });
  const approve = useMutation({ mutationFn: api.approveGoal, onSuccess: (g) => { onSuccess(g); void go('/schedule'); } });
  const [params, setParams] = useSearchParams();
  const again = params.has('new');
  const setAgain = (on: boolean) => setParams(on ? { new: '1' } : {});
  if (q.isPending) return <Skeleton className="h-96" />;
  if (q.error) return <ErrorNote error={q.error} onRetry={() => void q.refetch()} />;
  const goal = q.data;
  if (!goal || again)
    return (
      <>
        <PageHeader title="Set a goal">{goal && 'This replaces your current goal once the new plan is built.'}</PageHeader>
        <CreatePlan />
        {goal && <Button kind="secondary" className="self-start" onClick={() => setAgain(false)}>Keep my current goal</Button>}
      </>
    );
  const draft = goal.status === 'draft';
  const busy = update.isPending || topics.isPending || approve.isPending;
  const error = update.error ?? topics.error ?? approve.error;
  const save = (list: TopicInput[]) => topics.mutate({ id: goal.id, topics: list });
  const all = goal.topics.map((_, i) => i);
  return (
    <>
      <PageHeader title={goal.title}>{draft ? 'Check the topics and the time. Nothing is scheduled until you approve.' : `Version ${goal.planVersion} of your plan. ${goal.planReason ?? ''}.`}</PageHeader>
      {draft ? <Fit goal={goal} busy={busy} onChange={(v) => update.mutate({ id: goal.id, ...v })} /> : <WhatIf key={goal.planVersion} goal={goal} />}
      {error && <ErrorNote error={error} />}
      <Panel aria-labelledby="topics">
        <h2 id="topics" className="text-xl font-semibold">{plural(goal.topics.length, 'topic')}, in study order</h2>
        <ol className="mt-2">
          {goal.topics.map((t, i) => (
            <li key={t.id} className="flex flex-wrap items-center gap-x-4 gap-y-2 border-t border-line py-3 first:border-0">
              <div className="min-w-0 flex-[1_1_280px]">
                <h3 className="font-semibold">{t.title}</h3>
                <p className="text-[15px] text-mute">{t.objective}</p>
                {t.requires.length > 0 && <p className="text-sm text-mute">After {t.requires.map((r) => goal.topics[r]?.title).join(' and ')}</p>}
              </div>
              {draft ? (
                <div className="flex items-center gap-2">
                  <select aria-label={`Time for ${t.title}`} className="h-11 rounded-xl border border-line bg-well px-3" value={t.minutes} disabled={busy} onChange={(e) => save(remap(goal.topics, all).map((x, k) => (k === i ? { ...x, minutes: Number(e.target.value) } : x)))}>
                    {Array.from({ length: 20 }, (_, k) => 30 * (k + 1)).concat(t.minutes > 600 ? [t.minutes] : []).map((m) => <option key={m} value={m}>{duration(m)}</option>)}
                  </select>
                  <button type="button" aria-label={`Remove ${t.title}`} disabled={busy || goal.topics.length < 2} className="grid size-11 place-items-center rounded-xl border border-line bg-well disabled:opacity-60" onClick={() => save(remap(goal.topics, all.filter((k) => k !== i)))}>
                    <Icon name="close" size={18} />
                  </button>
                </div>
              ) : (
                <span className="text-mute">{duration(t.minutes)}</span>
              )}
            </li>
          ))}
        </ol>
      </Panel>
      <div className="flex flex-wrap gap-3">
        {draft && <Button busy={busy} disabled={!goal.feasibility.fits} onClick={() => approve.mutate(goal.id)}>Approve and schedule</Button>}
        <Button kind="secondary" disabled={busy} onClick={() => setAgain(true)}>Start a different goal</Button>
      </div>
      {draft && !goal.feasibility.fits && <p className="text-sm text-mute">You can approve once the plan fits your deadline.</p>}
    </>
  );
}
