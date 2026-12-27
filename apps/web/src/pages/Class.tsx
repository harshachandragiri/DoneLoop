import type { ClassReport, ClassStudent, StudentStatus } from '@doneloop/shared';
import { useQuery } from '@tanstack/react-query';
import { useState, type ReactNode } from 'react';
import { Link, useSearchParams } from 'react-router';
import { api } from '../api.ts';
import { duration, lastSeen, plural, shortDay } from '../format.ts';
import { ErrorNote, PageHeader, Panel, Pill, Skeleton } from '../ui/kit.tsx';
import { Facts, Fold, useWords } from '../ui/Staff.tsx';
import { Tabs, useTab } from '../ui/Tabs.tsx';

const TONE: Record<StudentStatus, 'accent' | 'ok' | 'warn' | 'bad'> = { 'needs help': 'bad', behind: 'warn', 'not started': 'accent', 'on track': 'ok', finished: 'ok' };
const ORDER: StudentStatus[] = ['needs help', 'behind', 'not started', 'on track', 'finished'];
const cap = (s: string) => s[0]!.toUpperCase() + s.slice(1);
const MORE = 'inline-flex min-h-11 items-center font-semibold text-accent';
const SELECT = 'h-11 max-w-full min-w-0 rounded-xl border border-line bg-solid px-3 text-[15px]';

/** A share as a bar, with its figure always written beside it. */
const Share = ({ of, all, colour = 'var(--done)' }: { of: number; all: number; colour?: string }) => <span aria-hidden="true" className="block h-2 overflow-hidden rounded-full bg-(--planned)"><span className="block h-full rounded-full" style={{ width: `${all ? (100 * of) / all : 0}%`, background: colour }} /></span>;
const Fact = ({ name, children }: { name: string; children: ReactNode }) => <div><dt className="text-sm text-mute">{name}</dt><dd className="font-semibold">{children}</dd></div>;

const Learner = ({ s }: { s: ClassStudent }) => (
  <Fold head={<><span className="min-w-0 flex-1 font-semibold">{s.name}</span><span className="w-24 text-[15px] max-sm:hidden">{s.average === null ? 'No check yet' : `${s.average}%`}</span><Pill tone={TONE[s.status]}>{cap(s.status)}</Pill></>}>
    <dl className="grid grid-cols-2 gap-x-6 gap-y-3 sm:grid-cols-4">
      <Fact name="Average score">{s.average === null ? 'No check yet' : `${s.average}%`}</Fact>
      <Fact name="Topics proven">{`${s.proven} of ${s.topics}`}</Fact>
      <Fact name="Studied">{duration(s.studiedMinutes)}{s.behindMinutes > 0 && <span className="block text-sm font-normal text-mute">{`${duration(s.behindMinutes)} behind`}</span>}</Fact>
      <Fact name="Last active">{lastSeen(s.lastActiveAt)}</Fact>
    </dl>
    {s.weak.length > 0 && <p className="mt-3 text-[15px]"><span className="text-mute">Weak on: </span>{s.weak.join(', ')}</p>}
  </Fold>
);
const Idea = ({ k }: { k: ClassReport['ideas'][number] }) => (
  <Fold head={<><span className="min-w-0 flex-1"><span className="font-semibold">{k.name}</span> <span className="text-mute">{k.topic}</span></span><span className="text-[15px]">{`${k.weak} of ${k.tested} weak`}</span></>}>
    <p><span className="text-mute">The right idea: </span>{k.idea}</p>
    {k.believed.length > 0 && <p className="mt-1.5"><span className="text-mute">Believed instead: </span>{k.believed.join(' ')}</p>}
  </Fold>
);

function Summary({ r, onTab }: { r: ClassReport; onTab: (t: 'people' | 'ideas') => void }) {
  const w = useWords();
  const n = (s: StudentStatus) => r.students.filter((x) => x.status === s).length;
  const scored = r.students.flatMap((s) => s.average ?? []);
  const first = r.students.filter((s) => s.status === 'needs help' || s.status === 'behind').sort((a, b) => ORDER.indexOf(a.status) - ORDER.indexOf(b.status) || (a.average ?? 0) - (b.average ?? 0));
  const weak = r.ideas.filter((k) => k.weak);
  return (
    <>
      <Facts items={[['Started', `${r.students.length - n('not started')} of ${r.students.length}`, `due ${shortDay(r.dueOn)}`], ['Need help', String(n('needs help')), 'failed a check'], ['Behind', String(n('behind')), 'missed study'], ['Average score', scored.length ? `${Math.round(scored.reduce((a, b) => a + b, 0) / scored.length)}%` : 'None yet', `pass mark ${r.passMark}%`]]} />
      <div className="grid items-start gap-5 lg:grid-cols-2">
        <Panel aria-labelledby="first">
          <h2 id="first" className="text-lg font-semibold">Talk to these first</h2>
          {first.length ? <ul className="mt-2">{first.slice(0, 4).map((s) => <li key={s.id} className="flex items-center justify-between gap-3 border-t border-line py-2.5 first:border-0"><span className="min-w-0"><span className="block font-semibold">{s.name}</span><span className="block text-sm text-mute">{s.weak.length ? `Weak on ${s.weak[0]}` : `${duration(s.behindMinutes)} behind`}</span></span><Pill tone={TONE[s.status]}>{cap(s.status)}</Pill></li>)}</ul> : <p className="mt-2 text-mute">Nobody needs help or is behind.</p>}
          <button type="button" className={MORE} onClick={() => onTab('people')}>{`See all ${w.learner.many.toLowerCase()}`}</button>
        </Panel>
        <Panel aria-labelledby="again">
          <h2 id="again" className="text-lg font-semibold">Teach these again</h2>
          {weak.length ? <ul className="mt-2">{weak.slice(0, 4).map((k) => <li key={`${k.topic} ${k.name}`} className="border-t border-line py-2.5 first:border-0"><span className="flex justify-between gap-3"><span className="font-semibold">{k.name}</span><span className="text-sm text-mute">{`${k.weak} of ${k.tested} weak`}</span></span><span className="mt-1.5 block"><Share of={k.weak} all={k.tested} /></span></li>)}</ul> : <p className="mt-2 text-mute">{r.ideas.length ? 'Every idea that was tested is understood.' : `This fills in when ${w.learner.many.toLowerCase()} finish their first check.`}</p>}
          <button type="button" className={MORE} onClick={() => onTab('ideas')}>See all weak ideas</button>
        </Panel>
      </div>
    </>
  );
}
function Roster({ r }: { r: ClassReport }) {
  const [only, setOnly] = useState<StudentStatus | ''>('');
  const [by, setBy] = useState<'status' | 'place' | 'name'>('status');
  const last = Number.MAX_SAFE_INTEGER;
  const list = r.students.filter((s) => !only || s.status === only).sort((a, b) => (by === 'status' ? ORDER.indexOf(a.status) - ORDER.indexOf(b.status) : by === 'place' ? (a.place ?? last) - (b.place ?? last) : 0) || a.name.localeCompare(b.name));
  return (
    <Panel aria-label="Results by person">
      <div className="mb-2 flex flex-wrap gap-3">
        <select aria-label="Show" className={SELECT} value={only} onChange={(e) => setOnly(e.target.value as StudentStatus | '')}><option value="">{`Everyone (${r.students.length})`}</option>{ORDER.map((s) => <option key={s} value={s}>{`${cap(s)} (${r.students.filter((x) => x.status === s).length})`}</option>)}</select>
        <select aria-label="Order" className={SELECT} value={by} onChange={(e) => setBy(e.target.value as typeof by)}><option value="status">Needs help first</option><option value="place">Best first</option><option value="name">By name</option></select>
      </div>
      <ul>{list.map((s) => <Learner key={s.id} s={s} />)}</ul>
      {!list.length && <p className="py-3 text-mute">Nobody here.</p>}
    </Panel>
  );
}

/** Results of one course at a time: a short summary first, and the detail one tab away. */
export function ClassPage() {
  const w = useWords();
  const q = useQuery({ queryKey: ['class'], queryFn: api.class });
  const groups = useQuery({ queryKey: ['groups'], queryFn: api.groups }).data ?? [];
  const people = useQuery({ queryKey: ['students'], queryFn: api.students }).data ?? [];
  const [params, setParams] = useSearchParams();
  const r = q.data?.find((x) => x.courseId === params.get('course')) ?? q.data?.[0];
  const weak = r?.ideas.filter((k) => k.weak) ?? [];
  const TABS = [['summary', 'Summary'], ['people', w.learner.many, r?.students.length], ['topics', 'Topics', r?.topics.length], ['ideas', 'Weak ideas', weak.length]] as const;
  const [tab, setTab] = useTab(TABS);
  if (q.isPending) return <Skeleton className="h-96" />;
  if (q.error) return <ErrorNote error={q.error} onRetry={() => void q.refetch()} />;
  if (!r) {
    const steps = [[`Add a ${w.group.one.toLowerCase()}`, '/groups', `For example, ${w.example}.`], [`Add ${w.learner.many.toLowerCase()}`, '/students?tab=add', 'One by one, or paste a list.'], [`Make a ${w.course.one.toLowerCase()}`, '/courses', 'From your syllabus.']] as const;
    return <><PageHeader title="Overview">Three steps to begin. Results appear here after the first check.</PageHeader><Panel><ol>{steps.map(([t, to, about], i) => <li key={to} className="border-t border-line first:border-0"><Link to={to} className="flex min-h-16 items-center gap-4 py-3 text-ink"><span aria-hidden="true" className="num">{i + 1}</span><span><span className="block font-semibold text-accent">{t}</span><span className="text-[15px] text-mute">{about}</span></span></Link></li>)}</ol></Panel></>;
  }
  // They could take any of several courses, so they are in the results of none.
  const free = people.filter((p) => p.role === 'learner' && !q.data.some((c) => c.students.some((s) => s.id === p.id)));
  const label = (x: ClassReport) => `${x.title}${x.groupId ? `, ${groups.find((g) => g.id === x.groupId)?.name ?? ''}` : ''}`;
  return (
    <>
      <div className="flex flex-wrap items-end justify-between gap-3">
        <PageHeader title="Overview">{q.data.length === 1 ? label(r) : undefined}</PageHeader>
        {q.data.length > 1 && <select aria-label={w.course.one} className={SELECT} value={r.courseId} onChange={(e) => setParams((p) => { p.set('course', e.target.value); return p; })}>{q.data.map((c) => <option key={c.courseId} value={c.courseId}>{label(c)}</option>)}</select>}
      </div>
      {free.length > 0 && <p className="mb-4 text-mute">{`${plural(free.length, w.learner.one.toLowerCase())} ${free.length === 1 ? 'has' : 'have'} not picked a ${w.course.one.toLowerCase()} yet: ${free.slice(0, 3).map((p) => p.name).join(', ')}${free.length > 3 ? ` and ${free.length - 3} more` : ''}. `}<Link to="/students" className="font-semibold text-accent">{`See all ${w.learner.many.toLowerCase()}`}</Link></p>}
      <Tabs tabs={TABS} now={tab} onPick={setTab} label="Results" />
      {tab === 'summary' && <Summary r={r} onTab={setTab} />}
      {tab === 'people' && <Roster key={r.courseId} r={r} />}
      {tab === 'topics' && <Panel aria-label="Topics"><ol>{r.topics.map((t) => <li key={t.title} className="border-t border-line py-3 first:border-0"><div className="flex flex-wrap items-baseline justify-between gap-x-4"><h2 className="font-semibold">{t.title}</h2><p className="text-[15px]">{t.checked ? `${t.passed} of ${t.checked} passed, average ${t.average}%` : 'No checks yet'}</p></div>{t.checked > 0 && <div className="mt-2"><Share of={t.passed} all={t.checked} colour="var(--proven)" /></div>}</li>)}</ol></Panel>}
      {tab === 'ideas' && <Panel aria-label="Weak ideas"><p className="mb-1 text-mute">{weak.length ? `${plural(weak.length, 'idea')} that somebody does not understand yet, the most missed first. Open one to see what they believe instead.` : 'Nothing here yet.'}</p><ul>{weak.map((k) => <Idea key={`${k.topic} ${k.name}`} k={k} />)}</ul></Panel>}
    </>
  );
}
