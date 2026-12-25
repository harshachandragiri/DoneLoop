import type { Check, CheckReview } from '@doneloop/shared';
import { useMutation } from '@tanstack/react-query';
import { useState } from 'react';
import { api } from '../api.ts';
import { shortDay } from '../format.ts';
import { Button, ErrorNote, Panel, Pill } from './kit.tsx';

const TONE = { yes: 'ok', partly: 'accent', no: 'warn' } as const;

export function DrawingFacts({ drawing }: { drawing: NonNullable<CheckReview['drawing']> }) {
  const arrows = drawing.arrows.filter((a) => a.from || a.to);
  return (
    <details className="mt-3">
      <summary className="min-h-11 cursor-pointer py-2 font-semibold text-accent">What was read from the drawing</summary>
      <dl className="text-[15px]">
        <dt className="text-mute">Words on the board</dt><dd className="mb-2 break-words">{drawing.labels.join(', ') || 'None'}</dd>
        {arrows.length > 0 && <><dt className="text-mute">Arrows</dt><dd className="mb-2 break-words">{arrows.map((a) => `${a.from || 'something'} to ${a.to || 'something'}${a.label ? ` (${a.label})` : ''}`).join(', ')}</dd></>}
        <dt className="text-mute">What the AI saw</dt><dd className="break-words">{drawing.seen ?? 'The picture could not be read, so only the words and arrows counted.'}</dd>
      </dl>
    </details>
  );
}

/** The student's mistake was deliberate, and the correct idea is always shown, so nobody learns the wrong thing. */
export function Teaching({ review: r }: { review: CheckReview }) {
  if (!r.corrected && !r.applied) return null;
  return (
    <Panel aria-labelledby="teaching" className="grid gap-x-10 gap-y-6 lg:grid-cols-2">
      <h2 id="teaching" className="sr-only">Correcting and using it</h2>
      {r.corrected && (
        <section aria-labelledby="fixed">
          <h3 id="fixed" className="flex flex-wrap items-center gap-2 text-xl font-semibold">Your student's mistake<Pill tone={TONE[r.corrected.covered]}>{{ yes: 'You put it right', partly: 'Partly put right', no: 'Not put right' }[r.corrected.covered]}</Pill></h3>
          <p className="mt-1 text-mute">The AI student said this wrong on purpose, to see if you would notice.</p>
          <p className="mt-3"><span className="font-semibold text-bad">Wrong: </span>{r.corrected.wrong}</p>
          <p className="mt-1"><span className="font-semibold text-ok">Correct: </span>{r.corrected.right}</p>
          {r.corrected.quote && <p className="mt-2 text-[15px] text-mute">{`You said: “${r.corrected.quote}”`}</p>}
        </section>
      )}
      {r.applied && (
        <section aria-labelledby="used">
          <h3 id="used" className="flex flex-wrap items-center gap-2 text-xl font-semibold">In a real situation<Pill tone={TONE[r.applied.covered]}>{{ yes: 'Used it well', partly: 'Partly', no: 'Not yet' }[r.applied.covered]}</Pill></h3>
          <p className="mt-1 text-mute">{r.applied.situation}</p>
          {r.applied.quote && <p className="mt-2 text-[15px] text-mute">{`You said: “${r.applied.quote}”`}</p>}
          {r.applied.byDrawing && <p className="mt-2 text-[15px]">Your drawing raised this mark.</p>}
          {r.drawing && <DrawingFacts drawing={r.drawing} />}
        </section>
      )}
    </Panel>
  );
}

/** Optional: one other person can approve or change the AI's marks. */
export function HumanReview({ check, onSaved, sample }: { check: Check; onSaved: (c: Check) => void; sample: boolean }) {
  const [copied, setCopied] = useState(false);
  const ask = useMutation({ mutationFn: (on: boolean) => api.askReview(check.id, on), onSuccess: onSaved });
  const h = check.human;
  const url = h?.path ? location.origin + h.path : '';
  if (h?.state === 'done')
    return (
      <Panel aria-labelledby="human">
        <h2 id="human" className="flex flex-wrap items-center gap-2 text-xl font-semibold">{`Reviewed by ${h.by}`}<Pill tone="ok">Final</Pill></h2>
        <p className="mt-1 text-mute">{`${h.on ? `${shortDay(h.on)}. ` : ''}${h.changed ? `${h.changed} ${h.changed === 1 ? 'mark' : 'marks'} changed. The AI gave ${h.aiScore}%.` : 'All the AI marks were approved.'}`}</p>
        {h.note && <p className="mt-2 break-words">{`“${h.note}”`}</p>}
      </Panel>
    );
  if (sample) return null;
  return (
    <Panel aria-labelledby="human">
      <h2 id="human" className="flex flex-wrap items-center gap-2 text-xl font-semibold">A person can check these marks{h && <Pill tone="accent">Waiting for approval</Pill>}</h2>
      {h ? (
        <>
          <p className="mt-1 text-mute">Send this address to a teacher, mentor or friend with a DoneLoop account. They see this check only. The AI marks count until they decide.</p>
          <input readOnly aria-label="Review address" value={url} className="mt-3 h-11 w-full rounded-xl border border-line bg-well px-4 text-[15px]" onFocus={(e) => e.target.select()} />
          <div className="mt-3 flex flex-wrap gap-3">
            <Button onClick={() => void navigator.clipboard.writeText(url).then(() => setCopied(true), () => {})}>{copied ? 'Copied' : 'Copy the address'}</Button>
            <Button kind="secondary" busy={ask.isPending} onClick={() => ask.mutate(false)}>Take it back</Button>
          </div>
        </>
      ) : (
        <>
          <p className="mt-1 text-mute">The AI marked your explanation. If you want, someone you trust can approve or change the marks. Their decision is final.</p>
          <Button kind="secondary" className="mt-3" busy={ask.isPending} onClick={() => ask.mutate(true)}>Ask a person</Button>
        </>
      )}
      {ask.error && <div className="mt-3"><ErrorNote error={ask.error} /></div>}
    </Panel>
  );
}
