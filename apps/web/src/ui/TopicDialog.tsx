import type { Goal } from '@doneloop/shared';
import { useEffect, useRef } from 'react';
import { Link } from 'react-router';
import { duration } from '../format.ts';
import { progress, slugOf, studies } from '../study.ts';
import { useMark } from '../useMark.ts';
import { standing } from '../pages/Check.tsx';
import { ErrorNote, Icon } from './kit.tsx';
import { SessionRow } from './SessionRow.tsx';

/** Opens from a tube. Everything that can be done with one topic is here: tick its study, try a quiz, prove it. */
export function TopicDialog({ goal, topicId, onClose }: { goal: Goal; topicId: string; onClose: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  const mark = useMark();
  useEffect(() => void ref.current?.showModal(), []);
  const t = progress(goal).topics.find((x) => x.id === topicId);
  if (!t) return null;
  const sessions = studies(goal).filter((s) => s.topicId === topicId);
  const link = 'inline-flex min-h-12 flex-[1_1_160px] items-center justify-center rounded-xl px-4.5 text-center font-semibold';
  return (
    <dialog ref={ref} aria-labelledby="topic" onClose={onClose} onClick={(e) => e.target === e.currentTarget && ref.current?.close()} className="m-auto w-[min(34rem,calc(100vw-1.5rem))] rounded-3xl border border-line bg-solid p-0 text-ink backdrop:bg-black/60">
      <div className="flex max-h-[86dvh] flex-col p-5">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0"><p className="text-sm text-mute">{`Topic ${t.number}`}</p><h2 id="topic" className="text-2xl leading-tight font-bold">{t.title}</h2></div>
          <button type="button" aria-label="Close" className="grid size-11 shrink-0 place-items-center rounded-xl border border-line bg-well" onClick={() => ref.current?.close()}><Icon name="close" size={18} /></button>
        </div>
        <p className="mt-2 text-mute">{`${duration(t.done)} of ${duration(t.planned)} studied. ${standing(t)?.label ?? 'Not checked yet'}. Pass mark ${goal.passMark}%.`}</p>
        <h3 className="mt-5 font-semibold">Tick what you finished</h3>
        <ul className="min-h-0 flex-1 overflow-y-auto">
          {sessions.map((s) => <SessionRow key={s.key} study={s} inTopic busy={mark.isPending} onChange={(done) => mark.mutate({ ids: s.ids, done })} />)}
          {!sessions.length && <li className="py-2 text-mute">No study is planned for this topic.</li>}
        </ul>
        {mark.error && <div className="mt-3"><ErrorNote error={mark.error} /></div>}
        <div className="mt-4 flex flex-wrap gap-3 border-t border-line pt-4">
          <Link to={`/prove/${slugOf(goal, t.id)}`} className={`${link} bg-accent text-on-accent`}>{t.passed ? 'See the review' : t.best === null ? 'Prove this topic' : 'Try the check again'}</Link>
          <Link to={`/practice-test?topics=${t.id}`} className={`${link} border border-line bg-well text-ink`}>Practice quiz</Link>
        </div>
      </div>
    </dialog>
  );
}
