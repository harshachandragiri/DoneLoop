import type { Goal, TopicTest } from '@doneloop/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link, useNavigate } from 'react-router';
import { api } from '../api.ts';
import { plural, shortDay } from '../format.ts';
import { slugOf, studies, type Study } from '../study.ts';
import { useMark } from '../useMark.ts';
import { Button, ErrorNote, Panel, Pill } from './kit.tsx';
import { Num } from './SessionRow.tsx';

/** Revisions that are due and not ticked, one for each topic. */
export const recallsDue = (goal: Goal): Study[] => [...new Map(studies(goal).filter((s) => s.kind === 'revise' && !s.done && s.day <= goal.today).reverse().map((s) => [s.topicId, s])).values()].reverse();

/** A revision is worth more when it begins with remembering. */
export function RecallDue({ goal }: { goal: Goal }) {
  const qc = useQueryClient();
  const go = useNavigate();
  const start = useMutation({
    mutationFn: (topicId: string) => api.startTest({ topicIds: [topicId], perTopic: 3, recall: true }),
    onSuccess: async (t) => {
      await qc.invalidateQueries({ queryKey: ['tests'] });
      void go(`/practice-test?id=${t.id}`);
    },
  });
  const list = recallsDue(goal);
  if (!list.length) return null;
  return (
    <Panel aria-labelledby="recall">
      <h2 id="recall" className="text-xl font-semibold">Do you still remember?</h2>
      <p className="mt-1 text-mute">These revisions are due. Begin with three quick questions, before you look anything up.</p>
      <ul className="mt-2">
        {list.map((s) => (
          <li key={s.topicId} className="flex flex-wrap items-center gap-3 border-t border-line py-2.5 first:border-0">
            <Num n={s.number} />
            <span className="min-w-0 flex-1"><span className="block font-semibold">{s.title}</span><span className="text-sm text-mute">{s.day === goal.today ? 'Due today' : `Due since ${shortDay(s.day)}`}</span></span>
            <Button kind="secondary" aria-label={`Three questions on ${s.title}`} busy={start.isPending && start.variables === s.topicId} disabled={start.isPending} onClick={() => start.mutate(s.topicId)}>{start.isPending && start.variables === s.topicId ? 'Writing your questions' : '3 questions'}</Button>
          </li>
        ))}
      </ul>
      {start.error && <div className="mt-3"><ErrorNote error={start.error} /></div>}
    </Panel>
  );
}

/** After a recall check, the learner decides whether the revision is finished. */
export function FinishRevision({ goal, test }: { goal: Goal; test: TopicTest }) {
  const mark = useMark();
  const open = recallsDue(goal).find((s) => s.topicId === test.topicIds[0]);
  return (
    <div className="mt-5 flex flex-wrap items-center gap-3 border-t border-line pt-4">
      {open && <Button busy={mark.isPending} onClick={() => mark.mutate({ ids: open.ids, done: true })}>Mark this revision as done</Button>}
      {mark.isSuccess && <p role="status" className="text-ok">Revision marked as done.</p>}
      <Link to="/schedule" className="inline-flex min-h-11 items-center font-semibold text-accent">Back to the schedule</Link>
      {mark.error && <ErrorNote error={mark.error} />}
    </div>
  );
}

/** First against latest check, what was still there days later, and what keeps going wrong. */
export function LearningResults({ goal }: { goal: Goal }) {
  const r = useQuery({ queryKey: ['results'], queryFn: api.results, staleTime: 0 }).data;
  if (!r) return null;
  const title = (id: string) => goal.topics.find((t) => t.id === id)?.title ?? 'Topic';
  const up = r.topics.filter((t) => t.checks > 1 && t.latest! > t.first!).length;
  return (
    <Panel aria-labelledby="results">
      <h2 id="results" className="text-xl font-semibold">{up ? `Better at ${plural(up, 'topic')} than at your first try` : 'What you learned, and what stayed'}</h2>
      {!r.topics.length ? <p className="mt-1 text-mute">Your first and latest scores appear here after a check. Recall checks on revision days show what stayed.</p> : (
        <ul className="mt-2">
          {r.topics.map((t) => (
            <li key={t.topicId} className="grid items-center gap-x-6 gap-y-1.5 border-t border-line py-3 first:border-0 md:grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)_minmax(0,1fr)]">
              <Link to={`/prove/${slugOf(goal, t.topicId)}`} className="inline-block min-h-6 font-semibold hover:text-accent">{title(t.topicId)}</Link>
              <span className="text-[15px] text-mute">{t.checks === 0 ? 'Not checked yet' : t.checks === 1 ? `One check, ${t.latest}%` : <>{`First ${t.first}%, latest `}<strong className="text-ink">{`${t.latest}%`}</strong>{` after ${t.checks} checks`}</>}</span>
              <span className="text-[15px] text-mute">{t.recall.length ? t.recall.map((x, i) => <span key={i} className="block">{`Recall ${x.score}%${x.days ? `, ${plural(x.days, 'day')} after the check` : `, ${shortDay(x.on)}`}`}</span>) : 'No recall check yet'}</span>
            </li>
          ))}
        </ul>
      )}
      {r.repeated.length > 0 && (
        <>
          <h3 className="mt-5 font-semibold">Certain, and wrong more than once</h3>
          <ul>
            {r.repeated.map((x) => (
              <li key={x.conceptId} className="border-t border-line py-3 first:border-0">
                <p className="flex flex-wrap items-center gap-2 font-semibold">{x.name}<Pill tone={x.state === 'strong' ? 'ok' : 'warn'}>{x.state === 'strong' ? 'Right last time' : `${x.times} times`}</Pill></p>
                <p className="mt-0.5 text-[15px] text-mute">{`You believed: “${x.believed}”`}</p>
              </li>
            ))}
          </ul>
        </>
      )}
    </Panel>
  );
}
