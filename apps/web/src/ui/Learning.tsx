import type { Goal, Preferences, Topic } from '@doneloop/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState, type FormEvent } from 'react';
import { Link } from 'react-router';
import { api } from '../api.ts';
import { slugOf } from '../study.ts';
import { Button, ErrorNote, Panel, Pill, Skeleton } from './kit.tsx';

const FIELD = 'w-full rounded-xl border border-line bg-well px-4 font-normal';
const STYLES: [Preferences['style'], string, string][] = [
  ['direct', 'Straight to the point', 'Short and direct'],
  ['examples', 'With everyday examples', 'Ideas shown through things you know'],
  ['ask_first', 'Ask me first, then explain', 'A question to think about before the answer'],
];

function Form({ saved }: { saved: Preferences }) {
  const qc = useQueryClient();
  const documents = useQuery({ queryKey: ['documents'], queryFn: api.documents }).data?.filter((d) => d.status === 'ready') ?? [];
  const [p, setP] = useState(saved);
  const save = useMutation({ mutationFn: api.savePreferences, onSuccess: (v) => qc.setQueryData(['preferences'], v) });
  const set = (v: Partial<Preferences>) => {
    setP((old) => ({ ...old, ...v }));
    save.reset();
  };
  return (
    <form className="mt-4 flex flex-col gap-5" onSubmit={(e: FormEvent) => { e.preventDefault(); save.mutate(p); }}>
      <label className="flex flex-col gap-1.5 font-medium">About you<textarea className={`${FIELD} min-h-20 py-3`} maxLength={400} value={p.about} placeholder="I am an accountant. I know Excel well." onChange={(e) => set({ about: e.target.value })} /></label>
      <label className="flex flex-col gap-1.5 font-medium">Why are you learning?<input className={`${FIELD} h-12`} maxLength={200} value={p.purpose} placeholder="To move into a data job this year" onChange={(e) => set({ purpose: e.target.value })} /></label>
      <fieldset className="m-0 border-0 p-0">
        <legend className="mb-1.5 font-medium">How should ideas be explained?</legend>
        <div className="flex flex-col gap-2">
          {STYLES.map(([id, name, about]) => (
            <label key={id} className="flex min-h-13 cursor-pointer items-center gap-3 rounded-xl border border-line bg-well px-4 py-2 has-checked:border-accent has-checked:bg-tint">
              <input type="radio" name="style" className="size-5 accent-(--accent)" checked={p.style === id} onChange={() => set({ style: id })} />
              <span><span className="block font-semibold">{name}</span><span className="text-sm text-mute">{about}</span></span>
            </label>
          ))}
        </div>
      </fieldset>
      <fieldset className="m-0 border-0 p-0">
        <legend className="mb-1.5 font-medium">References</legend>
        <p className="mb-2 text-[15px] text-mute">Lessons and quizzes read these documents first. With none chosen, they use all your documents.</p>
        {documents.length ? (
          <div className="flex max-h-60 flex-col gap-1 overflow-y-auto">
            {documents.map((d) => (
              <label key={d.id} className="flex min-h-11 cursor-pointer items-center gap-3">
                <input type="checkbox" className="size-5 shrink-0 accent-(--accent)" checked={p.references.includes(d.id)} disabled={!p.references.includes(d.id) && p.references.length >= 10} onChange={(e) => set({ references: e.target.checked ? [...p.references, d.id] : p.references.filter((x) => x !== d.id) })} />
                <span className="min-w-0 break-words">{d.name}</span>
              </label>
            ))}
          </div>
        ) : <Link to="/documents" className="inline-flex min-h-11 items-center font-semibold text-accent">Upload a document</Link>}
      </fieldset>
      {save.error && <ErrorNote error={save.error} />}
      <div className="flex flex-wrap items-center gap-3">
        <Button type="submit" busy={save.isPending}>Save preferences</Button>
        <span role="status" className="text-sm text-ok">{save.isSuccess ? 'Saved. New plans, lessons and answers use this.' : ''}</span>
      </div>
    </form>
  );
}

/** What every plan, lesson and answer takes into account. */
export function LearningPreferences() {
  const q = useQuery({ queryKey: ['preferences'], queryFn: api.preferences });
  return (
    <Panel aria-labelledby="learning">
      <h2 id="learning" className="text-xl font-semibold">Preferences and references</h2>
      {q.isPending ? <Skeleton className="mt-4 h-72" /> : q.error ? <div className="mt-4"><ErrorNote error={q.error} onRetry={() => void q.refetch()} /></div> : <Form saved={q.data} />}
    </Panel>
  );
}

/** What the learner has shown about each concept of a topic, and where to begin when one is weak. */
export function Concepts({ goal, topic }: { goal: Goal; topic: Topic }) {
  const all = useQuery({ queryKey: ['concepts'], queryFn: api.concepts }).data ?? [];
  const mine = all.filter((c) => c.topicId === topic.id);
  if (!mine.length) return null;
  return (
    <Panel aria-labelledby="concepts">
      <h2 id="concepts" className="text-xl font-semibold">What you have shown</h2>
      <ul className="mt-2">
        {mine.map((c) => {
          const from = all.find((x) => x.id === c.startsAt);
          return (
            <li key={c.id} className="border-t border-line py-3 first:border-0">
              <p className="flex flex-wrap items-center gap-2 font-semibold">{c.name}<Pill tone={c.state === 'strong' ? 'ok' : 'warn'}>{c.state === 'strong' ? 'Strong' : 'Weak'}</Pill></p>
              <p className="mt-0.5 text-[15px] text-mute">{c.idea}</p>
              {c.misconception && c.state === 'weak' && <p className="mt-1 text-[15px]">{`You were certain of this, but it is wrong: “${c.misconception}”`}</p>}
              {from && <p className="mt-1 text-[15px]">Start with {from.topicId === topic.id ? <strong>{from.name}</strong> : <Link to={`/prove/${slugOf(goal, from.topicId)}`} className="font-semibold text-accent">{from.name}</Link>}. This rests on it, and it is weak too.</p>}
            </li>
          );
        })}
      </ul>
    </Panel>
  );
}
