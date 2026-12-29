import { charged, pageCost, SaveAiPrices, soundCost, textCost, tokenCost, type AiLimits, type AiPrices, type AiPriceSettings } from '@doneloop/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Link } from 'react-router';
import { api } from '../api.ts';
import { Amount } from '../ui/Amount.tsx';
import { Button, ErrorNote, PageHeader, Panel, Skeleton } from '../ui/kit.tsx';

const inr = (n: number) => (n > 0 && n < 0.01 ? 'under ₹0.01' : `₹${n.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`);
const PRICES: [keyof AiPrices, string, string][] = [
  ['page', 'Reading a document', 'for a page'],
  ['listen', 'Listening', 'for a minute'],
  ['dictate', 'Dictation', 'for a minute'],
  ['speak', 'Speaking', 'for 1,000 characters'],
  ['translate', 'Translating', 'for 1,000 characters'],
  ['chatIn', 'Thinking, what the AI reads', 'for 10 lakh tokens'],
  ['chatOut', 'Thinking, what the AI writes', 'for 10 lakh tokens'],
  ['decide', 'Second opinion', 'for 10 lakh tokens'],
  ['embedding', 'Search by meaning', 'for 10 lakh tokens'],
];
/** The sizes are stated, so nobody has to take the figure on trust. */
const EXAMPLES: [string, string, (p: AiPrices) => number][] = [
  ['Read a document', '10 pages', (p) => pageCost(p, 10)],
  ['Answer a question', '2 AI calls, 8,000 tokens read and 300 written', (p) => tokenCost(p, 'chat', 8000, 300)],
  ['Listen to a student', '5 minutes', (p) => soundCost(p, 'listen', 300)],
  ['Speak to a student', '1,500 characters, about 2 minutes', (p) => textCost(p, 'speak', 1500)],
];

type Draft = Record<keyof AiPrices | keyof AiLimits, string>;
const draftOf = ({ prices, limits }: SaveAiPrices): Draft => Object.fromEntries(Object.entries({ ...prices, ...limits }).map(([k, v]) => [k, String(v)])) as Draft;
/** An empty box is not a zero. */
const read = (d: Draft) => {
  const n = (k: keyof Draft) => (d[k].trim() ? Number(d[k]) : NaN);
  const { total, perPerson, ...prices } = Object.fromEntries((Object.keys(d) as (keyof Draft)[]).map((k) => [k, n(k)])) as AiPrices & AiLimits;
  return SaveAiPrices.safeParse({ prices, limits: { total, perPerson } });
};

function Form({ now }: { now: AiPriceSettings }) {
  const qc = useQueryClient();
  const [draft, setDraft] = useState(() => draftOf(now));
  const save = useMutation({
    mutationFn: api.saveAiPrices,
    onSuccess: (s) => {
      qc.setQueryData(['ai-prices'], s);
      setDraft(draftOf(s));
    },
  });
  const parsed = read(draft);
  const problem = (k: keyof Draft) => (parsed.success ? undefined : parsed.error.issues.find((i) => i.path.at(-1) === k)?.message);
  const field = (k: keyof Draft) => ({ id: k, value: draft[k], problem: problem(k), onChange: (v: string) => { save.reset(); setDraft({ ...draft, [k]: v }); } });
  const same = (a: Draft, b: Draft) => (Object.keys(a) as (keyof Draft)[]).every((k) => a[k].trim() !== '' && Number(a[k]) === Number(b[k]));
  const changed = !same(draft, draftOf(now));
  const share = Math.min(100, (100 * now.spent) / now.limits.total);
  return (
    <form className="flex flex-col gap-5" noValidate onSubmit={(e) => { e.preventDefault(); if (parsed.success) save.mutate(parsed.data); }}>
      <Panel aria-labelledby="limits">
        <h2 id="limits" className="text-xl font-semibold">Limits</h2>
        <p className="mt-1 text-mute">AI stops at a limit. Plans and documents stay safe.</p>
        <div className="mt-4">
          <p className="flex flex-wrap justify-between gap-2"><span><strong className="text-[27px] leading-tight">{inr(now.spent)}</strong> spent so far</span><span className="self-end text-mute">{`of ${inr(now.limits.total)}`}</span></p>
          <div role="img" aria-label={`${Math.round(share)}% of the total limit is spent`} className="mt-2 h-2.5 overflow-hidden rounded-full bg-tint"><div className={`h-full rounded-full ${share >= 90 ? 'bg-bad' : 'bg-accent'}`} style={{ width: `${share}%` }} /></div>
        </div>
        <div className="mt-5 grid gap-4 sm:grid-cols-2">
          <Amount {...field('total')} label="Total limit" unit="for everyone together" />
          <Amount {...field('perPerson')} label="Daily limit" unit="for one person in 24 hours" />
        </div>
      </Panel>
      <div className="grid items-start gap-5 xl:grid-cols-[minmax(0,1fr)_340px]">
        <Panel aria-labelledby="prices">
          <h2 id="prices" className="text-xl font-semibold">Sarvam prices</h2>
          <p className="mt-1 text-mute">In rupees, before GST. Change them when Sarvam changes its prices.</p>
          <div className="mt-4 grid gap-4 sm:grid-cols-2">
            {PRICES.map(([k, label, unit]) => <Amount key={k} {...field(k)} label={label} unit={unit} />)}
            <Amount {...field('gst')} label="GST" unit="added to every price" sign="%" />
          </div>
        </Panel>
        <Panel aria-labelledby="examples" className="xl:sticky xl:top-6">
          <h2 id="examples" className="text-xl font-semibold">What it costs</h2>
          <p className="mt-1 text-mute">With GST, at the prices on this page.</p>
          <dl className="mt-3">
            {EXAMPLES.map(([what, size, cost]) => (
              <div key={what} className="flex items-start justify-between gap-3 border-t border-line py-3">
                <dt><span className="font-medium">{what}</span><span className="block text-sm text-mute">{size}</span></dt>
                <dd className="m-0 shrink-0 font-semibold tabular-nums">{parsed.success ? inr(cost(parsed.data.prices)) : 'Not yet'}</dd>
              </div>
            ))}
          </dl>
        </Panel>
      </div>
      <div className="flex flex-wrap items-center gap-3">
        <Button type="submit" busy={save.isPending} disabled={!changed || !parsed.success}>Save</Button>
        <Button kind="secondary" disabled={save.isPending || same(draft, draftOf(now.start))} onClick={() => { save.reset(); setDraft(draftOf(now.start)); }}>Use the starting figures</Button>
        <p role="status" className="text-mute">{save.isSuccess && !changed ? 'Saved. It counts from the next AI call.' : changed ? 'Not saved yet.' : now.changedAt ? `Last changed by ${now.changedBy}, ${new Date(now.changedAt).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })}.` : 'These are the starting figures.'}</p>
      </div>
      {save.error && <ErrorNote error={save.error} />}
    </form>
  );
}

/** The same Sarvam cost for all, and each institute's own price and limit. */
function ByInstitute() {
  const q = useQuery({ queryKey: ['platform'], queryFn: api.platform });
  if (!q.data?.institutes.length) return null;
  const list = [...q.data.institutes].sort((a, b) => b.monthInr - a.monthInr || a.name.localeCompare(b.name));
  return (
    <Panel aria-labelledby="each">
      <h2 id="each" className="text-xl font-semibold">Price for each institute</h2>
      <p className="mt-1 text-mute">Each one pays the AI cost with its own margin on top. Choose an institute to change it.</p>
      <div tabIndex={0} role="region" aria-labelledby="each" className="mt-3 overflow-x-auto">
        <table className="w-full min-w-[620px] text-left tabular-nums">
          <thead><tr className="text-sm text-mute"><th scope="col" className="py-2 pr-4 font-medium">Institute</th>{['Cost this month', 'Margin', 'Pays this month', 'Monthly limit'].map((h) => <th key={h} scope="col" className="py-2 pl-4 text-right font-medium">{h}</th>)}</tr></thead>
          <tbody>{list.map((i) => (
            <tr key={i.id} className="border-t border-line">
              <th scope="row" className="py-1 pr-4 font-semibold"><Link to={`/institutes/${i.id}?tab=price`} className="inline-flex min-h-11 items-center">{i.name}</Link></th>
              <td className="pl-4 text-right">{inr(i.monthInr)}</td><td className="pl-4 text-right">{`${i.margin}%`}</td><td className="pl-4 text-right font-semibold">{inr(charged(i.monthInr, i.margin))}</td><td className="pl-4 text-right">{i.aiLimit === null ? 'None' : inr(i.aiLimit)}</td>
            </tr>
          ))}</tbody>
        </table>
      </div>
    </Panel>
  );
}

/** What AI work costs and how much may be spent, without touching the code. Only for super admins. */
export function AiCosts() {
  const q = useQuery({ queryKey: ['ai-prices'], queryFn: api.aiPrices });
  return (
    <>
      <PageHeader title="AI costs">What each kind of AI work costs, and how much may be spent. Earlier costs stay as they were recorded.</PageHeader>
      {q.isPending && <Skeleton className="h-96" />}
      {q.error && <ErrorNote error={q.error} onRetry={() => void q.refetch()} />}
      {q.data && <Form now={q.data} />}
      <ByInstitute />
    </>
  );
}
