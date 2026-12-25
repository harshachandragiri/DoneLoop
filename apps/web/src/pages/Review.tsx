import type { Covered, ReviewSheet } from '@doneloop/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Link, useParams } from 'react-router';
import { api } from '../api.ts';
import { DrawingFacts } from '../ui/Talked.tsx';
import { Button, ErrorNote, PageHeader, Panel, Skeleton } from '../ui/kit.tsx';

const WORDS: [Covered, string][] = [['yes', 'Shown'], ['partly', 'Partly'], ['no', 'Missing']];
function Mark({ title, detail, quote, value, onChange }: { title: string; detail?: string; quote: string | null; value: Covered; onChange: (v: Covered) => void }) {
  return (
    <fieldset className="m-0 min-w-0 border-0 border-t border-line p-0 py-4">
      <legend className="float-left w-full font-semibold">{title}</legend>
      <div className="clear-both">
        {detail && <p className="text-[15px] text-mute">{detail}</p>}
        <p className="mt-1 text-[15px] text-mute">{quote ? `The AI found: “${quote}”` : 'The AI found no words that show this.'}</p>
        <div className="mt-2 grid max-w-md grid-cols-3 gap-2">
          {WORDS.map(([v, label]) => (
            <label key={v} className="flex min-h-11 cursor-pointer items-center justify-center rounded-xl border border-line bg-well px-2 font-semibold text-mute has-checked:border-accent has-checked:bg-tint has-checked:text-ink has-focus-visible:outline-3 has-focus-visible:outline-accent">
              <input type="radio" name={title} className="sr-only" checked={value === v} onChange={() => onChange(v)} />{label}
            </label>
          ))}
        </div>
      </div>
    </fieldset>
  );
}

function Sheet({ sheet, token }: { sheet: ReviewSheet; token: string }) {
  const qc = useQueryClient();
  const r = sheet.review;
  const [points, setPoints] = useState(() => r.points.map((p) => p.covered));
  const [corrected, setCorrected] = useState(r.corrected?.covered ?? null);
  const [applied, setApplied] = useState(r.applied?.covered ?? null);
  const [note, setNote] = useState('');
  const send = useMutation({ mutationFn: () => api.decideReview(token, { points, corrected, applied, note }), onSuccess: (s) => qc.setQueryData(['review', token], s) });
  const changed = points.filter((p, i) => p !== r.points[i]!.covered).length + Number(corrected !== (r.corrected?.covered ?? null)) + Number(applied !== (r.applied?.covered ?? null));
  if (sheet.done) return <Panel><h2 className="text-xl font-semibold">Reviewed</h2><p className="mt-1 text-mute">{`The final score is ${sheet.score}%. ${sheet.learner} can see it now.`}</p><Link to="/" className="mt-3 inline-flex min-h-11 items-center font-semibold text-accent">Go to my Home</Link></Panel>;
  if (sheet.mine) return <Panel><h2 className="text-xl font-semibold">This is your own check</h2><p className="mt-1 text-mute">Send this page's address to a teacher, mentor or friend with a DoneLoop account. They decide the marks.</p></Panel>;
  return (
    <div className="grid items-start gap-5 xl:grid-cols-2">
      <Panel aria-labelledby="said">
        <h2 id="said" className="text-xl font-semibold">The conversation</h2>
        <ol className="mt-3 flex flex-col gap-3">
          {sheet.turns.map((t, i) => <li key={i} className={`max-w-[92%] rounded-2xl px-4 py-3 ${t.from === 'you' ? 'self-end bg-tint' : 'border border-line bg-well'}`}><span className="block text-sm text-mute">{t.from === 'you' ? sheet.learner : 'AI student'}</span><span className="break-words whitespace-pre-wrap">{t.text}</span></li>)}
        </ol>
        {r.drawing && <DrawingFacts drawing={r.drawing} />}
      </Panel>
      <Panel aria-labelledby="marks">
        <h2 id="marks" className="text-xl font-semibold">Your marks</h2>
        <p className="mt-1 mb-3 text-mute">These start as the AI's marks. Change any that are wrong. Judge ideas only, not grammar, accent or language.</p>
        {r.points.map((p, i) => <Mark key={i} title={`${i + 1}. ${p.point}`} quote={p.quote} value={points[i]!} onChange={(v) => setPoints((all) => all.map((x, k) => (k === i ? v : x)))} />)}
        {r.corrected && <Mark title="Put the student's mistake right" detail={`The student said: “${r.corrected.wrong}” In fact: ${r.corrected.right}`} quote={r.corrected.quote} value={corrected!} onChange={setCorrected} />}
        {r.applied && <Mark title="Used it in a real situation" detail={r.applied.situation} quote={r.applied.quote} value={applied!} onChange={setApplied} />}
        <label className="mt-2 flex flex-col gap-1.5 font-medium">A note to the learner, optional<textarea className="min-h-20 w-full rounded-xl border border-line bg-well px-4 py-3 font-normal" maxLength={600} value={note} onChange={(e) => setNote(e.target.value)} /></label>
        {send.error && <div className="mt-3"><ErrorNote error={send.error} /></div>}
        <div className="mt-4 flex flex-wrap items-center gap-3"><Button busy={send.isPending} onClick={() => send.mutate()}>{changed ? `Save ${changed} ${changed === 1 ? 'change' : 'changes'}` : 'Approve the AI marks'}</Button><span className="text-sm text-mute">This is final and can be done once.</span></div>
      </Panel>
    </div>
  );
}

/** For the person a learner asked to look at the marks. */
export function ReviewPage() {
  const token = useParams().token!;
  const q = useQuery({ queryKey: ['review', token], queryFn: () => api.review(token) });
  if (q.isPending) return <Skeleton className="h-96" />;
  if (q.error) return <><PageHeader title="Review" /><ErrorNote error={q.error} /></>;
  return <><PageHeader title={`${q.data.learner}: ${q.data.topic}`}>{q.data.objective}</PageHeader><Sheet sheet={q.data} token={token} /></>;
}
