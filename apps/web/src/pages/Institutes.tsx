import { charged, EditInstitute, INSTITUTE_KINDS, WORDS, type InstituteKind, type InstituteRow } from '@doneloop/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router';
import { api } from '../api.ts';
import { lastSeen, plural, rupees } from '../format.ts';
import { Amount } from '../ui/Amount.tsx';
import { Button, ErrorNote, Icon, PageHeader, Panel, Pill, Skeleton } from '../ui/kit.tsx';
import { ActivityLog, Facts, FIELD, kindOf, LABEL, Logins, People } from '../ui/Staff.tsx';
import { Tabs, useTab } from '../ui/Tabs.tsx';
import type { NewLogin } from '@doneloop/shared';

type Details = { name: string; kind: InstituteKind; city: string };
function DetailsForm({ start, label, busy, error, onSave, onCancel }: { start: Details; label: string; busy: boolean; error: Error | null; onSave: (d: Details) => void; onCancel?: () => void }) {
  const [d, setD] = useState(start);
  return (
    <form className="mt-4 flex flex-wrap items-end gap-3" onSubmit={(e) => { e.preventDefault(); onSave(d); }}>
      <label className={LABEL}>Name<input className={FIELD} value={d.name} minLength={2} maxLength={100} required autoFocus={!start.name} onChange={(e) => setD({ ...d, name: e.target.value })} /></label>
      <label className={LABEL}>Type<select className={FIELD} value={d.kind} onChange={(e) => setD({ ...d, kind: e.target.value as InstituteKind })}>{Object.entries(INSTITUTE_KINDS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label>
      <label className={LABEL}>City<input className={FIELD} value={d.city} minLength={2} maxLength={100} required onChange={(e) => setD({ ...d, city: e.target.value })} /></label>
      <Button type="submit" className="min-h-12" busy={busy}>{label}</Button>
      {onCancel && <Button kind="secondary" className="min-h-12" onClick={onCancel}>Cancel</Button>}
      {error && <div className="basis-full"><ErrorNote error={error} /></div>}
    </form>
  );
}
const State = ({ i }: { i: InstituteRow }) => (i.paused ? <Pill tone="warn">Paused</Pill> : i.active ? <Pill tone="ok">Active</Pill> : <Pill tone="accent">Quiet</Pill>);

const totals = (list: InstituteRow[]) => ({ students: list.reduce((n, i) => n + i.students, 0), admins: list.reduce((n, i) => n + i.admins, 0), active: list.filter((i) => !i.paused && i.active).length });
const usePlatform = () => useQuery({ queryKey: ['platform'], queryFn: api.platform });

/** The super admin's first page: the totals, and what needs a look. Active means used in the last 7 days. */
export function PlatformPage() {
  const q = usePlatform();
  if (q.isPending) return <Skeleton className="h-96" />;
  if (q.error) return <ErrorNote error={q.error} onRetry={() => void q.refetch()} />;
  const { institutes, individuals, individualsActive, costInr } = q.data;
  const t = totals(institutes);
  const look = institutes.filter((i) => i.paused || !i.active || !i.students);
  const kinds = Object.entries(INSTITUTE_KINDS).map(([k, label]) => [k, label, institutes.filter((i) => i.kind === k)] as const).filter(([, , l]) => l.length);
  return (
    <>
      <PageHeader title="Overview" />
      <Facts items={[['Institutes', String(institutes.length), `${t.active} active this week`], ['Students', String(t.students), `with ${plural(t.admins, 'admin')}`], ['On their own', String(individuals), `${individualsActive} active this week`], ['AI cost so far', rupees(costInr), 'everyone together']]} />
      <div className="grid items-start gap-5 lg:grid-cols-2">
        <Panel aria-labelledby="look"><h2 id="look" className="text-lg font-semibold">Needs a look</h2>
          {look.length ? <ul className="mt-2">{look.map((i) => <li key={i.id} className="border-t border-line first:border-0"><Link to={`/institutes/${i.id}`} className="flex min-h-14 items-center justify-between gap-3 py-2 text-ink"><span className="min-w-0"><span className="block font-semibold">{i.name}</span><span className="block text-sm text-mute">{i.students ? `Last active: ${lastSeen(i.lastActiveAt).toLowerCase()}` : 'No students yet'}</span></span><State i={i} /></Link></li>)}</ul> : <p className="mt-2 text-mute">Every institute was used this week.</p>}
        </Panel>
        <Panel aria-labelledby="kinds"><h2 id="kinds" className="text-lg font-semibold">By type</h2>
          <ul className="mt-2">{kinds.map(([k, label, l]) => <li key={k} className="border-t border-line first:border-0"><Link to={`/institutes?type=${k}`} className="flex min-h-14 items-center justify-between gap-3 py-2 text-ink"><span className="font-semibold">{label}</span><span className="text-[15px] text-mute">{`${plural(l.length, 'institute')}, ${plural(totals(l).students, 'student')}`}</span></Link></li>)}</ul>
          {!kinds.length && <Link to="/institutes" className="mt-2 inline-flex min-h-11 items-center font-semibold text-accent">Add the first institute</Link>}
        </Panel>
      </div>
    </>
  );
}

export function Institutes() {
  const qc = useQueryClient();
  const go = useNavigate();
  const q = usePlatform();
  const [params, setParams] = useSearchParams();
  const [adding, setAdding] = useState(false);
  const [find, setFind] = useState('');
  const kind = params.get('type') ?? '';
  const create = useMutation({ mutationFn: api.createInstitute, onSuccess: (i) => { void qc.invalidateQueries({ queryKey: ['platform'] }); void go(`/institutes/${i.id}`); } });
  if (q.isPending) return <Skeleton className="h-96" />;
  if (q.error) return <ErrorNote error={q.error} onRetry={() => void q.refetch()} />;
  const shown = q.data.institutes.filter((i) => (!kind || i.kind === kind) && `${i.name} ${i.city}`.toLowerCase().includes(find.trim().toLowerCase()));
  return (
    <>
      <div className="flex flex-wrap items-start justify-between gap-3"><PageHeader title="Institutes" />{!adding && <Button onClick={() => setAdding(true)}>Add an institute</Button>}</div>
      {adding && (
        <Panel aria-labelledby="new"><h2 id="new" className="text-xl font-semibold">New institute</h2>
          <DetailsForm start={{ name: '', kind: 'school', city: '' }} label="Create" busy={create.isPending} error={create.error} onSave={(d) => create.mutate(d)} onCancel={() => setAdding(false)} />
        </Panel>
      )}
      <Panel aria-label="All institutes">
        <div className="mb-2 flex flex-wrap gap-3">
          <input aria-label="Find an institute" className={`${FIELD} h-11! min-w-0 flex-[1_1_200px]`} type="search" placeholder="Find by name or city" value={find} onChange={(e) => setFind(e.target.value)} />
          <select aria-label="Type" className={`${FIELD} h-11! min-w-0 flex-[0_1_220px]`} value={kind} onChange={(e) => setParams(e.target.value ? { type: e.target.value } : {})}><option value="">All types</option>{Object.entries(INSTITUTE_KINDS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>
        </div>
        <ul>
          {shown.map((i) => (
            <li key={i.id} className="border-t border-line first:border-0">
              <Link to={`/institutes/${i.id}`} className="flex min-h-14 items-center gap-3 py-2.5 text-ink">
                <span className="min-w-0 flex-1"><span className="block font-semibold">{i.name}</span><span className="block text-sm text-mute">{kindOf(i)}</span></span>
                <span className="w-32 text-[15px] max-sm:hidden">{plural(i.students, 'student')}</span>
                <State i={i} /><Icon name="right" size={16} />
              </Link>
            </li>
          ))}
        </ul>
        {!shown.length && <p className="py-3 text-mute">{q.data.institutes.length ? 'No institute matches that.' : 'There are no institutes yet. Add the first one.'}</p>}
      </Panel>
    </>
  );
}

function AddPerson({ id, learner, onAdded }: { id: string; learner: string; onAdded: (l: NewLogin) => void }) {
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [role, setRole] = useState<'admin' | 'learner'>('admin');
  const add = useMutation({ mutationFn: () => api.addPerson(id, { name, email, role }), onSuccess: (l) => { onAdded(l); setName(''); setEmail(''); } });
  return (
    <form className="mt-3 flex flex-wrap items-end gap-3" onSubmit={(e) => { e.preventDefault(); add.mutate(); }}>
      <label className={LABEL}>Name<input className={FIELD} value={name} maxLength={60} required onChange={(e) => setName(e.target.value)} /></label>
      <label className={LABEL}>Email<input className={FIELD} type="email" value={email} maxLength={200} required onChange={(e) => setEmail(e.target.value)} /></label>
      <label className={`${LABEL} flex-[0_1_140px]!`}>Role<select className={FIELD} value={role} onChange={(e) => setRole(e.target.value as typeof role)}><option value="admin">Admin</option><option value="learner">{learner}</option></select></label>
      <Button type="submit" className="min-h-12" busy={add.isPending}>Add</Button>
      {add.error && <div className="basis-full"><ErrorNote error={add.error} /></div>}
    </form>
  );
}
/** Sarvam costs the same for everyone. What an institute pays on top, and how much AI it may use, is its own. */
function Price({ i, busy, error, saved, onSave }: { i: InstituteRow; busy: boolean; error: Error | null; saved: boolean; onSave: (b: EditInstitute) => void }) {
  const [margin, setMargin] = useState(String(i.margin));
  const [limit, setLimit] = useState(i.aiLimit === null ? '' : String(i.aiLimit));
  const parsed = EditInstitute.safeParse({ margin: margin.trim() ? Number(margin) : NaN, aiLimit: limit.trim() ? Number(limit) : null });
  const problem = (k: string) => (parsed.success ? undefined : parsed.error.issues.find((x) => x.path[0] === k)?.message);
  const now = parsed.success ? parsed.data.margin! : i.margin;
  const changed = parsed.success && (parsed.data.margin !== i.margin || parsed.data.aiLimit !== i.aiLimit);
  return (
    <>
      <Facts items={[['AI cost this month', rupees(i.monthInr), 'what Sarvam costs, with GST'], ['It pays', rupees(charged(i.monthInr, now)), `with ${now}% on top`], ['Your margin', rupees(charged(i.monthInr, now) - i.monthInr), 'this month'], ['Monthly limit', i.aiLimit === null ? 'None' : rupees(i.aiLimit), i.aiLimit === null ? 'only the limit for everyone' : `${Math.round((100 * i.monthInr) / i.aiLimit)}% used`]]} />
      <Panel aria-labelledby="price"><h2 id="price" className="text-lg font-semibold">Price and limit</h2>
        <p className="mt-1 text-mute">Only for this institute. At the limit its AI stops until next month, and plans and documents stay safe.</p>
        <form className="mt-4 grid gap-4 sm:grid-cols-2" noValidate onSubmit={(e) => { e.preventDefault(); if (parsed.success) onSave(parsed.data); }}>
          <Amount id="margin" label="Margin" unit="on top of the AI cost" sign="%" value={margin} problem={problem('margin')} onChange={setMargin} />
          <Amount id="ai-limit" label="Monthly limit" unit="of AI cost. Leave empty for no limit" value={limit} problem={problem('aiLimit')} onChange={setLimit} />
          <div className="flex flex-wrap items-center gap-3 sm:col-span-2"><Button type="submit" busy={busy} disabled={!changed}>Save</Button><p role="status" className="text-mute">{changed ? 'Not saved yet.' : saved ? 'Saved.' : ''}</p></div>
        </form>
        {error && <div className="mt-3"><ErrorNote error={error} /></div>}
      </Panel>
    </>
  );
}
export function InstitutePage() {
  const { id = '' } = useParams();
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ['institute', id], queryFn: () => api.instituteDetail(id) });
  const TABS = [['summary', 'Summary'], ['people', 'People', q.data?.people.length], ['activity', 'Activity'], ['price', 'AI price'], ['details', 'Details']] as const;
  const [tab, setTab] = useTab(TABS);
  const [saved, setSaved] = useState(false);
  const [pausing, setPausing] = useState(false);
  const [logins, setLogins] = useState<NewLogin[]>([]);
  const again = () => Promise.all([qc.invalidateQueries({ queryKey: ['institute', id] }), qc.invalidateQueries({ queryKey: ['platform'] })]);
  const edit = useMutation({ mutationFn: (b: Parameters<typeof api.editInstitute>[1]) => api.editInstitute(id, b), onSuccess: async () => { await again(); setPausing(false); } });
  const shown = (l: NewLogin) => { setLogins((all) => [l, ...all]); void again(); };
  if (q.isPending) return <Skeleton className="h-96" />;
  if (q.error) return <ErrorNote error={q.error} onRetry={() => void q.refetch()} />;
  const { institute: i, people, activity } = q.data;
  const w = WORDS[i.kind];
  return (
    <>
      <Link to="/institutes" className="inline-flex min-h-11 items-center gap-1.5 self-start font-semibold text-accent"><Icon name="left" size={18} />Institutes</Link>
      <div><PageHeader title={i.name}>{kindOf(i)}</PageHeader><p className="mt-2 flex flex-wrap gap-2"><State i={i} />{i.sample && <Pill tone="accent">Sample data</Pill>}</p></div>
      <Tabs tabs={TABS} now={tab} onPick={(k) => { setSaved(false); setTab(k); }} label={i.name} />
      <Logins list={logins} onClose={() => setLogins([])} />
      {tab === 'summary' && <Facts items={[[w.learner.many, String(i.students), `with ${plural(i.admins, 'admin')}`], ['Active this week', String(i.active), `last active: ${lastSeen(i.lastActiveAt).toLowerCase()}`], [w.course.many, String(i.courses), 'published'], ['AI cost so far', rupees(i.costInr), 'by its people']]} />}
      {tab === 'people' && (
        <Panel aria-label="People">
          <details className="mb-3"><summary className="inline-flex min-h-11 cursor-pointer items-center font-semibold text-accent">Add a person</summary><AddPerson id={id} learner={w.learner.one} onAdded={shown} /></details>
          <People list={people} words={w} onReset={async (p) => shown(await api.resetPerson(id, p.id))} onRemove={async (p) => { await api.removePerson(id, p.id); await again(); }} />
        </Panel>
      )}
      {tab === 'price' && <Price key={`${i.margin} ${i.aiLimit}`} i={i} busy={edit.isPending} error={edit.error} saved={saved} onSave={(b) => { setSaved(false); edit.mutate(b, { onSuccess: () => setSaved(true) }); }} />}
      {tab === 'activity' && <Panel aria-label="Activity"><ActivityLog items={activity} /></Panel>}
      {tab === 'details' && (
        <>
          <Panel aria-labelledby="change"><h2 id="change" className="text-lg font-semibold">Name, type and city</h2><p className="mt-1 text-mute">The type decides the words its people see, such as class, section or batch.</p>
            <DetailsForm key={`${i.name}${i.kind}${i.city}`} start={{ name: i.name, kind: i.kind, city: i.city }} label="Save" busy={edit.isPending && !pausing} error={pausing ? null : edit.error} onSave={(d) => edit.mutate(d, { onSuccess: () => setSaved(true) })} />
            <p role="status" className="mt-2 text-sm text-ok">{saved ? 'Saved.' : ''}</p>
          </Panel>
          <Panel aria-labelledby="pause"><h2 id="pause" className="text-lg font-semibold">{i.paused ? 'Paused' : 'Pause this institute'}</h2>
            <p className="mt-1 text-mute">{i.paused ? 'Its admins and the accounts it made cannot use DoneLoop until you start it again.' : 'Its admins and the accounts it made cannot use DoneLoop until you start it again. Nothing is deleted. People who joined with their own account keep their own plan.'}</p>
            <div className="mt-3 flex flex-wrap gap-3">{i.paused ? <Button busy={edit.isPending} onClick={() => edit.mutate({ paused: false })}>Start again</Button> : pausing ? <><Button busy={edit.isPending} onClick={() => edit.mutate({ paused: true })}>Pause it</Button><Button kind="secondary" onClick={() => setPausing(false)}>Cancel</Button></> : <Button kind="secondary" onClick={() => setPausing(true)}>Pause</Button>}</div>
            {pausing && edit.error && <div className="mt-3"><ErrorNote error={edit.error} /></div>}
          </Panel>
        </>
      )}
    </>
  );
}
