import { FAULTS, type Fault, type RunDetail, type RunInfo, type RunStep } from '@doneloop/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useRef, useState, type ReactNode } from 'react';
import { useSearchParams } from 'react-router';
import { api } from '../api.ts';
import { timezone } from '../format.ts';
import { Button, ErrorNote, Icon, PageHeader, Panel, Pill, Skeleton, type IconName } from '../ui/kit.tsx';

const time = (ms: number | null) => (ms === null ? 'running' : ms < 1000 ? `${ms} ms` : `${(ms / 1000).toFixed(1)} s`);
const rupees = (n: number) => (n === 0 ? '₹0' : n < 0.01 ? 'under ₹0.01' : `₹${n.toFixed(2)}`);
const when = (iso: string) => new Date(iso).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });
const WHY: Record<string, string> = {
  transient: 'The service did not respond', validation: 'The reply failed its check', model: 'The reply was empty or cut off', permanent: 'The request was refused', permission: 'The key was refused', interrupted: 'The server restarted', internal: 'Something broke in DoneLoop',
};
const CALL: Record<string, string> = { chat: 'Reasoning', embedding: 'Search by meaning', document: 'Reading a document', listen: 'Listening', speak: 'Speaking', decide: 'Second opinion', translate: 'Translating', look: 'Looking at a picture' };
const icon = (name: string): IconName => (/think/i.test(name) ? 'chat' : /search|look|find/i.test(name) ? 'search' : /guide|read|document/i.test(name) ? 'doc' : /write|draft|solve/i.test(name) ? 'doc' : /speech/i.test(name) ? 'sound' : /prepare|understand/i.test(name) ? 'sliders' : 'check');
/** The trace each planned failure leaves. Without it, the failure never happened in that run. */
const TRACE: Record<Fault, [string, string]> = { outage: ['chat', 'transient'], nonsense: ['chat', 'validation'], search: ['embedding', 'permanent'] };
const struck = (run: RunDetail) => run.fault !== null && run.steps.some((s) => s.calls.some((c) => !c.ok && c.capability === TRACE[run.fault!][0] && c.errorClass === TRACE[run.fault!][1]));
const failed = (s: RunStep) => s.calls.filter((c) => !c.ok);

/** Steps that ran at the same time stand side by side. The recorded times decide, nothing else. */
function groups(steps: RunStep[]): RunStep[][] {
  const out: RunStep[][] = [];
  let end = -1;
  for (const s of [...steps].sort((a, b) => a.from - b.from)) {
    if (out.length && s.from < end - 1) out.at(-1)!.push(s);
    else out.push([s]);
    end = Math.max(end, s.to ?? Infinity);
  }
  return out;
}

const Line = () => <span aria-hidden="true" className="flow-line" />;
function Ending({ tone, name, children }: { tone: string; name: IconName; children: ReactNode }) {
  return <div className={`flex max-w-[34rem] items-start gap-2.5 rounded-2xl border px-4 py-2.5 font-medium ${tone}`}><span className="mt-0.5"><Icon name={name} size={18} /></span><span className="min-w-0 break-words">{children}</span></div>;
}
function Node({ step, all, chosen, onChoose }: { step: RunStep; all: RunStep[]; chosen: string | null; onChoose: (id: string) => void }) {
  const inside = all.filter((s) => s.parentId === step.id);
  const bad = failed(step);
  const tone = step.status === 'failed' ? 'border-bad' : bad.length ? 'border-warn' : step.status === 'running' ? 'border-accent flow-on' : 'border-line';
  const head = (
    <button type="button" aria-pressed={chosen === step.id} onClick={() => onChoose(step.id)} className={`flow-node flex w-full min-w-36 flex-col items-start gap-1 rounded-2xl border bg-well px-3.5 py-2.5 text-left ${tone} ${chosen === step.id ? 'outline-2 outline-offset-2 outline-accent' : ''}`}>
      <span className="flex w-full items-center gap-2 font-semibold"><span className={step.status === 'failed' ? 'text-bad' : 'text-accent'}><Icon name={step.status === 'failed' ? 'close' : icon(step.name)} size={17} /></span><span className="min-w-0 flex-1">{step.name}</span></span>
      {step.detail && <span className="line-clamp-2 text-sm text-mute">{step.detail}</span>}
      <span className="text-sm text-mute">{step.status === 'running' ? 'Working' : time(step.to === null ? null : step.to - step.from)}</span>
      {bad.length > 0 && <span className={`flex items-center gap-1.5 text-sm font-semibold ${step.status === 'failed' ? 'text-bad' : 'text-warn'}`}><Icon name="retry" size={15} />{step.status === 'failed' ? WHY[bad.at(-1)!.errorClass ?? ''] ?? 'Failed' : `${bad.length} failed, then it worked`}</span>}
    </button>
  );
  if (!inside.length) return head;
  return <div className="w-full rounded-3xl border border-dashed border-line p-2.5">{head}<Flow steps={inside} all={all} chosen={chosen} onChoose={onChoose} first /></div>;
}
function Flow({ steps, all, chosen, onChoose, first = false }: { steps: RunStep[]; all: RunStep[]; chosen: string | null; onChoose: (id: string) => void; first?: boolean }) {
  return (
    <div className="flex w-full flex-col items-center">
      {groups(steps).map((g, i) => (
        <div key={g[0]!.id} className="flex w-full flex-col items-center">
          {(i > 0 || first) && <Line />}
          {g.length === 1 ? <div className="w-full max-w-[30rem]"><Node step={g[0]!} all={all} chosen={chosen} onChoose={onChoose} /></div> : (
            <div className="flex w-full justify-center">{g.map((s) => <div key={s.id} className="flow-lane min-w-0 flex-1 px-1.5"><Node step={s} all={all} chosen={chosen} onChoose={onChoose} /></div>)}</div>
          )}
        </div>
      ))}
    </div>
  );
}

const Words = ({ title, text }: { title: string; text: string }) => <details className="mt-1 text-sm"><summary className="min-h-8 cursor-pointer py-1 font-semibold text-accent">{title}</summary><p tabIndex={0} className="max-h-56 overflow-y-auto rounded-lg bg-solid p-2.5 break-words whitespace-pre-wrap">{text}</p></details>;

function Graph({ run, reply }: { run: RunDetail; reply?: string }) {
  const [picked, setPicked] = useState<string | null>(null);
  const step = run.steps.find((s) => s.id === picked) ?? run.steps.find((s) => failed(s).length || s.status === 'failed') ?? null;
  return (
    <>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 id="flow" className="text-xl font-semibold">{run.kind}</h2>
          <p className="text-mute">{`${when(run.startedAt)}. ${run.status === 'running' ? 'Running now' : time(run.ms)}, ${run.calls} AI calls, ${rupees(run.costInr)}`}</p>
        </div>
        <Status run={run} />
      </div>
      {run.fault && <p className="mt-3 rounded-xl bg-warn-tint px-4 py-2.5"><strong>Broken on purpose: {FAULTS[run.fault].name}.</strong> {struck(run) ? FAULTS[run.fault].shows : run.status === 'running' ? 'Waiting for it to happen.' : 'This run never reached that point, so nothing broke.'}</p>}
      <div className="mt-5 grid items-start gap-6 @7xl:grid-cols-[minmax(0,1fr)_320px]">
        <div className="overflow-x-auto pb-2"><div className="flex min-w-72 flex-col items-center px-1 pt-1">
          <Ending tone="border-line bg-tint" name="person">{run.about ?? 'Started by you'}</Ending>
          {run.steps.length > 0 && <Flow steps={run.steps.filter((s) => !s.parentId)} all={run.steps} chosen={step?.id ?? null} onChoose={setPicked} first />}
          {run.status !== 'running' && <><Line /><Ending tone={run.status === 'failed' ? 'border-bad bg-bad-tint' : 'border-ok bg-ok-tint'} name={run.status === 'failed' ? 'close' : 'flag'}>{run.status === 'failed' ? (run.error ?? 'Failed') : (reply ?? 'Finished')}</Ending></>}
        </div></div>
        <section aria-label="Step details" className="rounded-2xl border border-line bg-well p-4 2xl:sticky 2xl:top-6">
          {!step ? <p className="text-mute">Choose a step to see what happened inside it.</p> : (
            <>
              <h3 className="font-semibold">{step.name}</h3>
              <p className="text-sm text-mute">{`Started ${time(step.from)} in, took ${time(step.to === null ? null : step.to - step.from)}`}</p>
              {step.detail && <p className="mt-2 break-words">{step.detail}</p>}
              {step.errorClass && <p className="mt-2 text-bad">{WHY[step.errorClass]}</p>}
              {step.calls.length > 0 ? (
                <ol className="mt-3">
                  {step.calls.map((c, i) => (
                    <li key={i} className="border-t border-line py-2.5">
                      <p className="flex items-center justify-between gap-2 font-medium">{`Call ${i + 1}, ${CALL[c.capability] ?? c.capability}`}<Pill tone={c.ok ? 'ok' : 'bad'}>{c.ok ? 'Worked' : 'Failed'}</Pill></p>
                      {!c.ok && <p className="text-sm text-bad">{WHY[c.errorClass ?? '']}</p>}
                      <p className="text-sm text-mute">{`${c.model}, ${time(c.ms)}${c.tokens ? `, ${c.tokens.toLocaleString('en-IN')} tokens` : ''}, ${rupees(c.costInr)}${c.prompt ? `, prompt ${c.prompt}` : ''}`}</p>
                      {c.hidden && <p className="text-sm text-mute">The words are hidden, because they could give away the answers of a check.</p>}
                      {c.input && <Words title="What the AI was asked" text={c.input} />}
                      {c.output && <Words title="What it answered" text={c.output} />}
                    </li>
                  ))}
                </ol>
              ) : <p className="mt-3 text-sm text-mute">{run.steps.some((s) => s.parentId === step.id) ? 'The AI calls are in the steps inside this one.' : 'Done by DoneLoop itself, without AI.'}</p>}
            </>
          )}
        </section>
      </div>
    </>
  );
}

function Status({ run }: { run: RunInfo }) {
  if (run.status === 'running') return <Pill tone="accent">Running</Pill>;
  if (run.status === 'failed') return <Pill tone="bad">Failed</Pill>;
  return run.problems ? <Pill tone="warn">Recovered</Pill> : <Pill tone="ok">Finished</Pill>;
}

export function Tower() {
  const qc = useQueryClient();
  const [params, setParams] = useSearchParams();
  const [fault, setFault] = useState<Fault>('outage');
  const [troubled, setTroubled] = useState(false);
  const [more, setMore] = useState(false);
  const graph = useRef<HTMLDivElement>(null);
  const role = useQuery({ queryKey: ['me'], queryFn: api.me }).data?.role;
  const goal = useQuery({ queryKey: ['goal'], queryFn: api.goal, enabled: role === 'learner' }).data;
  const documents = useQuery({ queryKey: ['documents'], queryFn: api.documents, enabled: role === 'learner' || role === 'admin' }).data;
  const list = useQuery({ queryKey: ['runs'], queryFn: api.runs, refetchInterval: 5000, staleTime: 0 });
  const ready = documents?.some((d) => d.status === 'ready') ?? false;
  const question = fault === 'search' ? 'What are the main ideas in this document?' : goal?.status === 'active' ? 'How much have I studied, and what comes next?' : 'What can DoneLoop do?';
  const test = useMutation({
    mutationFn: async () => {
      await api.breakNext(fault);
      try {
        return await api.assistant({ message: question, page: '/trace-panel', timezone: timezone(), history: [], form: null, selected: fault === 'search' ? documents!.filter((d) => d.status === 'ready').slice(0, 1).map((d) => d.id) : [] });
      } finally {
        await api.mend().catch(() => {});
      }
    },
    onMutate: () => setParams({}),
    onSettled: async (r) => {
      if (r?.runId) setParams({ run: r.runId });
      await qc.invalidateQueries({ queryKey: ['runs'] });
    },
  });
  const costs = useQuery({ queryKey: ['costs'], queryFn: api.costs, staleTime: 0 }).data ?? [];
  const live = useQuery({ queryKey: ['live'], queryFn: api.live, enabled: test.isPending, refetchInterval: 400, staleTime: 0, gcTime: 0 }).data;
  const items = list.data ?? [];
  const id = test.isPending ? null : (params.get('run') ?? items[0]?.id ?? null);
  const one = useQuery({ queryKey: ['run', id], queryFn: () => api.run(id!), enabled: Boolean(id), refetchInterval: (q) => (q.state.data?.status === 'running' ? 800 : false) });
  const run = test.isPending ? live : one.data;
  const over = items.filter((r) => r.status !== 'running');
  const shown = items.filter((r) => !troubled || r.problems || r.status === 'failed');
  return (
    <>
      <PageHeader title="Trace Panel">What the AI really did: every step, retry and rupee, recorded as it happened.</PageHeader>
      <Panel aria-labelledby="break">
        <h2 id="break" className="text-xl font-semibold">Break the AI and watch it recover</h2>
        <fieldset className="m-0 mt-3 grid gap-2.5 border-0 p-0 md:grid-cols-3">
          <legend className="sr-only">What should go wrong</legend>
          {(Object.keys(FAULTS) as Fault[]).map((f) => {
            const off = test.isPending || (f === 'search' && !ready);
            return (
              <label key={f} className={`flex gap-3 rounded-xl border border-line bg-well px-4 py-3 has-checked:border-accent has-checked:bg-tint has-focus-visible:outline-3 has-focus-visible:outline-accent ${off ? 'opacity-60' : 'cursor-pointer'}`}>
                <input type="radio" name="fault" className="mt-0.5 size-5 shrink-0 accent-(--accent)" checked={fault === f} disabled={off} onChange={() => setFault(f)} />
                <span><span className="block font-semibold">{FAULTS[f].name}</span><span className="text-sm text-mute">{f === 'search' && !ready ? 'Upload a document to try this one.' : FAULTS[f].shows}</span></span>
              </label>
            );
          })}
        </fieldset>
        <div className="mt-4 flex flex-wrap items-center gap-x-4 gap-y-2">
          <Button busy={test.isPending} onClick={() => { test.mutate(); graph.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' }); }}>{test.isPending ? 'Running' : 'Break it and watch'}</Button>
          <span className="text-mute">{`Asks: “${question}”`}</span>
        </div>
        <p className="mt-2 text-sm text-mute">Only the failure is added on purpose. The recovery is the same code that runs every day.</p>
        {test.error && <div className="mt-3"><ErrorNote error={test.error} /></div>}
      </Panel>
      {over.length > 0 && (
        <dl className="grid grid-cols-2 gap-x-5 gap-y-4 border-y border-line py-4 lg:grid-cols-4">
          {([[`${Math.round((over.filter((r) => r.status === 'succeeded').length / over.length) * 100)}%`, `finished, of the last ${over.length} runs`], [String(over.filter((r) => r.status === 'succeeded' && r.problems).length), 'recovered from a failure'], [String(over.reduce((n, r) => n + r.calls, 0)), 'AI calls'], [rupees(over.reduce((n, r) => n + r.costInr, 0)), 'estimated cost']] as const).map(([n, label]) => (
            <div key={label} className="flex flex-col-reverse justify-end"><dt className="text-[15px] text-mute">{label}</dt><dd className="m-0 text-[27px] leading-tight font-bold">{n}</dd></div>
          ))}
        </dl>
      )}
      {costs.length > 0 && (
        <details className="rounded-2xl border border-line px-5">
          <summary className="flex min-h-13 cursor-pointer items-center font-semibold">What each kind of work costs</summary>
          <ul className="pb-3">
            {costs.map((c) => <li key={c.kind} className="flex flex-wrap items-baseline justify-between gap-x-4 border-t border-line py-2"><span className="font-medium">{c.kind}</span><span className="text-[15px] text-mute tabular-nums">{`${rupees(c.averageInr)} on average, ${c.runs} finished`}</span></li>)}
          </ul>
        </details>
      )}
      <div className="@container"><div className="grid items-start gap-5 @4xl:grid-cols-[320px_minmax(0,1fr)]">
        <Panel aria-labelledby="runs">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 id="runs" className="text-xl font-semibold">Runs</h2>
            <label className="flex min-h-11 cursor-pointer items-center gap-2 text-[15px]"><input type="checkbox" className="tick size-5" checked={troubled} onChange={(e) => setTroubled(e.target.checked)} />With problems</label>
          </div>
          {list.isPending && <Skeleton className="mt-3 h-60" />}
          {list.error && <ErrorNote error={list.error} onRetry={() => void list.refetch()} />}
          {list.data && !shown.length && <p className="mt-2 text-mute">{troubled ? 'No run has had a problem.' : 'Nothing has run yet. Ask something in the chat, or break the AI above.'}</p>}
          <ul className="mt-1 -mx-2">
            {shown.slice(0, more ? 40 : 7).map((r) => (
              <li key={r.id}>
                <button type="button" aria-current={r.id === id} className={`run-row flex w-full flex-col gap-1 rounded-xl px-3 py-2.5 text-left ${r.id === id ? 'bg-tint' : 'hover:bg-well'}`} onClick={() => { setParams({ run: r.id }); graph.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' }); }}>
                  <span className="flex w-full items-start justify-between gap-2"><span className="line-clamp-2 min-w-0 font-semibold">{r.about ?? r.kind}</span><Status run={r} /></span>
                  <span className="text-sm text-mute">{`${r.about ? `${r.kind}, ` : ''}${when(r.startedAt)}, ${time(r.ms)}`}</span>
                </button>
              </li>
            ))}
          </ul>
          {shown.length > 7 && <button type="button" className="min-h-11 font-semibold text-accent" onClick={() => setMore(!more)}>{more ? 'Show fewer' : `Show all ${shown.length}`}</button>}
        </Panel>
        <div ref={graph} className="min-w-0 scroll-mt-4">
          <Panel aria-labelledby="flow">
            {run ? <Graph key={run.id} run={run} reply={test.data?.runId === run.id ? test.data.reply : undefined} /> : one.error ? <ErrorNote error={one.error} /> : test.isPending || (id && one.isPending) ? <Skeleton className="h-72" /> : <><h2 id="flow" className="text-xl font-semibold">The flow</h2><p className="mt-1 text-mute">A run appears here as connected steps.</p></>}
          </Panel>
        </div>
      </div></div>
    </>
  );
}
