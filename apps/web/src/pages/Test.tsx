import { SURE, type Goal, type TopicTest } from '@doneloop/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import { api } from '../api.ts';
import { plural, shortDay } from '../format.ts';
import { progress } from '../study.ts';
import { Button, ErrorNote, Icon, PageHeader, Panel, Pill, Skeleton } from '../ui/kit.tsx';
import { FinishRevision } from '../ui/Recall.tsx';
import { Quiz, standing } from './Check.tsx';

const MOST = 5;
const right = (q: { choice: number; correct: number }) => q.choice === q.correct;
const name = (goal: Goal, id: string) => goal.topics.find((t) => t.id === id)?.title ?? 'Topic';

function Builder({ goal, wanted, onStart, busy }: { goal: Goal; wanted: string[]; onStart: (topicIds: string[], perTopic: 3 | 5) => void; busy: boolean }) {
  const topics = progress(goal).topics;
  const [picked, setPicked] = useState(() => wanted.filter((id) => topics.some((t) => t.id === id)).slice(0, MOST));
  const [per, setPer] = useState<3 | 5>(3);
  const studied = topics.filter((t) => t.done && !t.passed).slice(0, MOST).map((t) => t.id);
  return (
    <Panel aria-labelledby="choose">
      <div className="flex flex-wrap items-center justify-between gap-x-4">
        <h2 id="choose" className="text-xl font-semibold">Choose your topics</h2>
        {studied.length > 0 && <button type="button" className="min-h-11 font-semibold text-accent" onClick={() => setPicked(studied)}>Studied, not proven</button>}
      </div>
      <ul className="mt-2 grid gap-x-6 lg:grid-cols-2">
        {topics.map((t) => {
          const on = picked.includes(t.id);
          const s = standing(t);
          return (
            <li key={t.id} className="border-t border-line">
              <label className={`flex min-h-13 items-center gap-3 py-2 ${!on && picked.length >= MOST ? 'opacity-50' : 'cursor-pointer'}`}>
                <input type="checkbox" className="tick size-6 shrink-0" checked={on} disabled={!on && picked.length >= MOST} onChange={() => setPicked(on ? picked.filter((x) => x !== t.id) : [...picked, t.id])} />
                <span className="min-w-0 flex-1 font-medium">{t.title}</span>
                {s && <Pill tone={s.tone}>{s.label}</Pill>}
              </label>
            </li>
          );
        })}
      </ul>
      <fieldset className="m-0 mt-5 border-0 p-0">
        <legend className="mb-2 font-semibold">Questions for each topic</legend>
        <div className="flex gap-2">
          {([3, 5] as const).map((n) => (
            <label key={n} className="flex min-h-12 w-24 cursor-pointer items-center justify-center rounded-xl border border-line bg-well font-semibold text-mute has-checked:border-accent has-checked:bg-tint has-checked:text-ink has-focus-visible:outline-3 has-focus-visible:outline-accent">
              <input type="radio" name="per" className="sr-only" checked={per === n} onChange={() => setPer(n)} />{n}
            </label>
          ))}
        </div>
      </fieldset>
      <div className="mt-5 flex flex-wrap items-center gap-x-4 gap-y-2">
        <Button busy={busy} disabled={!picked.length} onClick={() => onStart(picked, per)}>{busy ? 'Writing your questions' : 'Start the test'}</Button>
        <span role="status" className="text-mute">{busy ? 'Each question is solved a second time to check its answer. This can take up to a minute.' : picked.length ? `${plural(picked.length, 'topic')}, up to ${picked.length * per} questions` : `Choose up to ${MOST}`}</span>
      </div>
    </Panel>
  );
}

function Result({ test, goal }: { test: TopicTest; goal: Goal }) {
  const review = test.review!;
  return (
    <>
      <Panel aria-label="Result">
        <div className="flex flex-wrap items-center gap-x-10 gap-y-4">
          <p className="text-[72px] leading-[0.85] font-bold tracking-[-0.03em]">{test.score}%</p>
          <div className="min-w-0 flex-1">
            <h2 className="text-xl font-semibold">{`${review.filter(right).length} of ${review.length} right`}</h2>
            <p className="text-mute">{test.recall ? 'This is what stayed. A lucky guess counts half. Your check result does not change.' : 'A lucky guess counts half. This is practice, so it does not mark a topic as proven.'}</p>
          </div>
        </div>
        <ul className="mt-5">
          {test.topicIds.map((id) => {
            const mine = review.filter((q) => q.topicId === id);
            const n = mine.filter(right).length;
            return (
              <li key={id} className="flex flex-wrap items-center gap-x-4 gap-y-2 border-t border-line py-3">
                <span className="min-w-0 flex-[1_1_200px] font-semibold">{name(goal, id)}</span>
                <span aria-hidden="true" className="flex w-36 gap-1">{mine.map((q, i) => <span key={i} className={`h-2.5 flex-1 rounded-full ${right(q) ? 'bg-(--proven)' : 'bg-warn'}`} />)}</span>
                <span className="w-14 text-mute">{`${n} of ${mine.length}`}</span>
                <Link to={`/prove?topic=${id}`} aria-label={`${n === mine.length ? 'Prove' : 'Prepare'} ${name(goal, id)}`} className="inline-flex min-h-11 items-center rounded-xl border border-line bg-well px-4 font-semibold">{n === mine.length ? 'Prove it' : 'Prepare'}</Link>
              </li>
            );
          })}
        </ul>
        {test.leftOut.length > 0 && <p className="mt-3 text-mute">{`Left out, because the AI could not write questions we trust: ${test.leftOut.map((id) => name(goal, id)).join(', ')}.`}</p>}
        {test.recall && <FinishRevision goal={goal} test={test} />}
      </Panel>
      <Panel aria-labelledby="answers">
        <h2 id="answers" className="text-xl font-semibold">Every answer</h2>
        <ol className="mt-2">
          {review.map((q, i) => (
            <li key={i} className="border-t border-line py-3 first:border-0">
              <p className="flex flex-wrap items-start justify-between gap-2 font-semibold"><span className="min-w-0 flex-1">{q.question}</span><Pill tone={right(q) ? 'ok' : q.sure === 3 ? 'bad' : 'warn'}>{`${right(q) ? 'Right' : 'Wrong'}, ${SURE[q.sure as 1 | 2 | 3].toLowerCase()}`}</Pill></p>
              {!right(q) && <p className="mt-1 text-[15px] text-mute">{`You chose: ${q.options[q.choice]}`}</p>}
              <p className="mt-1 text-[15px]">{`${right(q) ? 'Your answer' : 'Right answer'}: ${q.options[q.correct]}`}</p>
              <p className="mt-1 text-[15px] text-mute">{q.why}</p>
              {q.citation && <p className="mt-1 text-sm text-mute">{`“${q.citation.quote}” ${q.citation.documentName}, page ${q.citation.page}`}</p>}
            </li>
          ))}
        </ol>
      </Panel>
    </>
  );
}

export function TestPage() {
  const qc = useQueryClient();
  const [params, setParams] = useSearchParams();
  const goal = useQuery({ queryKey: ['goal'], queryFn: api.goal });
  const list = useQuery({ queryKey: ['tests'], queryFn: api.tests });
  const keep = (t: TopicTest) => {
    qc.setQueryData<TopicTest[]>(['tests'], (old) => [...(old ?? []).filter((x) => x.id !== t.id && (x.status !== 'open' || x.recall !== t.recall)), t]);
    if (t.status === 'finished') for (const key of ['concepts', 'results']) void qc.invalidateQueries({ queryKey: [key] });
    setParams({ id: t.id });
    window.scrollTo(0, 0);
  };
  const start = useMutation({ mutationFn: (v: { topicIds: string[]; perTopic: 3 | 5 }) => api.startTest(v), onSuccess: keep });
  if (goal.isPending || list.isPending) return <Skeleton className="h-96" />;
  const failed = goal.error ?? list.error;
  if (failed) return <ErrorNote error={failed} onRetry={() => { void goal.refetch(); void list.refetch(); }} />;
  const g = goal.data;
  const back = <Link to="/prove" className="inline-flex min-h-11 items-center gap-1 font-semibold text-accent"><Icon name="left" size={18} />Prove it</Link>;
  if (g?.status !== 'active')
    return (
      <>
        <PageHeader title="Practice test" />
        <Panel><p>Once you approve a plan, you can test yourself on its topics here.</p><Link to={g ? '/plan' : '/'} className="mt-4 inline-flex min-h-11 items-center rounded-xl bg-accent px-4.5 font-semibold text-on-accent">{g ? 'Review the plan' : 'Set a goal'}</Link></Panel>
      </>
    );
  const shown = list.data!.find((t) => t.id === params.get('id'));
  const open = list.data!.find((t) => t.status === 'open' && !t.recall);
  const past = list.data!.filter((t) => t.status === 'finished').reverse();
  const wanted = params.get('topics') ?? '';
  return (
    <>
      <div>
        {shown ? <button type="button" className="inline-flex min-h-11 items-center gap-1 font-semibold text-accent" onClick={() => setParams({})}><Icon name="left" size={18} />All practice tests</button> : back}
        <PageHeader title={shown?.recall ? 'Recall check' : 'Practice test'}>{shown?.recall ? 'Three questions from memory. Nothing here changes your plan.' : 'Test yourself on one topic, or mix several. Nothing here changes your plan.'}</PageHeader>
      </div>
      {start.error && <ErrorNote error={start.error} />}
      {shown?.status === 'open' && <Quiz key={shown.id} check={{ questions: shown.questions.map((q) => ({ ...q, topic: name(g, q.topicId) })) }} label={shown.recall ? 'See what stayed' : 'Finish the test'} submit={(answers) => api.finishTest(shown.id, { answers })} onSaved={keep} />}
      {shown?.status === 'finished' && <Result test={shown} goal={g} />}
      {!shown && (
        <>
          {open && (
            <Panel aria-label="Unfinished test" className="flex flex-wrap items-center justify-between gap-3 border-accent!">
              <p><strong>You have an unfinished test</strong><span className="block text-mute">{open.topicIds.map((id) => name(g, id)).join(', ')}. Starting a new one replaces it.</span></p>
              <Button onClick={() => setParams({ id: open.id })}>Continue</Button>
            </Panel>
          )}
          <Builder key={wanted} goal={g} wanted={wanted.split(',')} busy={start.isPending} onStart={(topicIds, perTopic) => start.mutate({ topicIds, perTopic })} />
          {past.length > 0 && (
            <Panel aria-labelledby="past">
              <h2 id="past" className="text-xl font-semibold">Past tests</h2>
              <ul className="mt-2">
                {past.map((t) => (
                  <li key={t.id} className="flex flex-wrap items-center gap-x-4 gap-y-2 border-t border-line py-3 first:border-0">
                    <span className="w-16 text-xl font-bold">{t.score}%</span>
                    <span className="min-w-0 flex-[1_1_220px]"><span className="block font-medium">{t.topicIds.map((id) => name(g, id)).join(', ')}</span><span className="text-sm text-mute">{`${t.recall ? 'Recall check, ' : ''}${t.finishedOn ? shortDay(t.finishedOn) : ''}, ${plural(t.questions.length, 'question')}`}</span></span>
                    <Button kind="secondary" onClick={() => setParams({ id: t.id })}>See answers</Button>
                  </li>
                ))}
              </ul>
            </Panel>
          )}
        </>
      )}
    </>
  );
}
