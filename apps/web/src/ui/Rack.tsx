import type { Goal } from '@doneloop/shared';
import { useState } from 'react';
import { duration, plural } from '../format.ts';
import { progress } from '../study.ts';
import { Panel } from './kit.tsx';
import { TopicDialog } from './TopicDialog.tsx';
import { Vessels } from './Vessels.tsx';
import { standing } from '../pages/Check.tsx';

/** Every topic as a test tube. Tap one to tick study, take a quiz or prove it. */
export function Rack({ goal }: { goal: Goal }) {
  const p = progress(goal);
  // Starts on the topic being studied now.
  const current = p.topics.find((t) => !t.passed && t.done < t.planned) ?? p.topics.find((t) => !t.passed) ?? p.topics.at(-1)!;
  const [picked, setPicked] = useState<string | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const t = p.topics.find((x) => x.id === picked) ?? current;
  return (
    <Panel aria-label="Your topics" className="flex flex-col gap-7">
      <div className="flex flex-wrap items-start justify-between gap-x-10 gap-y-5">
        <div aria-live="polite" className="min-w-0 flex-[1_1_260px]">
          <p className="text-sm text-mute">{t.id === current.id ? 'Studying now' : `Topic ${t.number}`}</p>
          <h2 className="mt-1 text-xl leading-tight font-semibold">{t.title}</h2>
          <p className="mt-1.5 text-[15px] text-mute">{`${duration(t.done)} of ${duration(t.planned)} studied. ${standing(t)?.label ?? 'Not checked yet'}.`}</p>
          <button type="button" className="inline-flex min-h-11 items-center font-semibold text-accent" onClick={() => setOpen(t.id)}>Open this topic</button>
        </div>
        <p>
          <span className="block text-[44px] leading-none font-bold tracking-[-0.03em] sm:text-[56px]">{goal.completion}%</span>
          <span className="mt-1.5 block text-mute">{`studied, and ${p.topics.filter((x) => x.passed).length} of ${plural(p.topics.length, 'topic')} proven`}</span>
        </p>
      </div>
      <div className="min-w-0">
        <Vessels topics={p.topics} selected={t.id} onSelect={(id) => { setPicked(id); setOpen(id); }} proven={Object.fromEntries(p.topics.flatMap((x) => (x.best === null ? [] : [[x.id, x.best]])))} />
        <p className="mt-3 text-sm text-mute">Tap a tube to tick study, take a quiz or prove the topic. Marbles are study you finished, and green liquid is your best check.</p>
      </div>
      {open && <TopicDialog key={open} goal={goal} topicId={open} onClose={() => setOpen(null)} />}
    </Panel>
  );
}
