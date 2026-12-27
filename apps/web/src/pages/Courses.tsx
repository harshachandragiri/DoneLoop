import type { Course, Group, SaveCourse, TopicInput } from '@doneloop/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Link, useNavigate } from 'react-router';
import { api } from '../api.ts';
import { duration, localDay, plural, shortDay } from '../format.ts';
import { Button, ErrorNote, Icon, PageHeader, Panel, Pill, Skeleton } from '../ui/kit.tsx';
import { FIELD, Fold, LABEL, useWords } from '../ui/Staff.tsx';
import { Tabs } from '../ui/Tabs.tsx';

const TIMES = [...Array.from({ length: 19 }, (_, k) => 60 + 30 * k), ...Array.from({ length: 10 }, (_, k) => 660 + 60 * k)];
const EMPTY: TopicInput = { title: '', objective: '', minutes: 120, requires: [] };
/** Topics follow each other, which is how a syllabus is taught. */
const chain = (list: TopicInput[]) => list.map((t, i) => ({ ...t, requires: t.requires.length ? t.requires.filter((r) => r < i) : i ? [i - 1] : [] }));
/** Removes one topic and keeps the links of the others pointing at the right ones. */
const without = (list: TopicInput[], n: number) => list.flatMap((t, i) => (i === n ? [] : [{ ...t, requires: t.requires.flatMap((r) => (r === n ? [] : [r > n ? r - 1 : r])) }]));

function Suggest({ title, onTopics }: { title: string; onTopics: (t: TopicInput[]) => void }) {
  const w = useWords();
  const docs = useQuery({ queryKey: ['documents'], queryFn: api.documents }).data?.filter((d) => d.status === 'ready') ?? [];
  const [level, setLevel] = useState('');
  const [syllabus, setSyllabus] = useState('');
  const [documentId, setDocument] = useState('');
  const ask = useMutation({ mutationFn: () => api.suggestTopics({ title, level, syllabus, documentId: documentId || null }), onSuccess: onTopics });
  return (
    <div className="mt-3 rounded-2xl border border-line p-4">
      <h3 className="font-semibold">Your syllabus</h3>
      <p className="mt-0.5 text-[15px] text-mute">Sarvam suggests the topics. They replace the topics below, and you change them before anything is saved.</p>
      <div className="mt-3 flex flex-wrap gap-3">
        <label className={LABEL}>Who is it for?<input className={FIELD} maxLength={300} value={level} placeholder={w.example} onChange={(e) => setLevel(e.target.value)} /></label>
        <label className={LABEL}>Syllabus from your documents<select className={FIELD} value={documentId} onChange={(e) => setDocument(e.target.value)}><option value="">{docs.length ? 'None' : 'No documents yet'}</option>{docs.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}</select></label>
      </div>
      {!documentId && <label className="mt-3 flex flex-col gap-1.5 font-medium">Or paste it<textarea className="min-h-28 rounded-xl border border-line bg-well p-4 font-normal" maxLength={12_000} value={syllabus} placeholder={'Unit 1: Reflection and refraction, 6 hours\nUnit 2: Electric current, 8 hours'} onChange={(e) => setSyllabus(e.target.value)} /></label>}
      <div className="mt-3 flex flex-wrap items-center gap-3"><Button kind="secondary" busy={ask.isPending} disabled={title.trim().length < 3} onClick={() => ask.mutate()}>{ask.isPending ? 'Reading it' : 'Suggest topics'}</Button><Link to="/documents" className="inline-flex min-h-11 items-center font-semibold text-accent">Upload a syllabus</Link>{title.trim().length < 3 && <span className="text-sm text-mute">Write the course name first.</span>}</div>
      {ask.error && <div className="mt-3"><ErrorNote error={ask.error} /></div>}
    </div>
  );
}

function Editor({ course, groups, onDone }: { course: Course | null; groups: Group[]; onDone: () => void }) {
  const w = useWords();
  const [groupId, setGroup] = useState(course?.groupId ?? '');
  const [suggesting, setSuggesting] = useState(false);
  const qc = useQueryClient();
  const fixed = course?.status === 'published';
  const [title, setTitle] = useState(course?.title ?? '');
  const [dueOn, setDue] = useState(course?.dueOn ?? localDay(45));
  const [passMark, setPass] = useState(course?.passMark ?? 70);
  const [topics, setTopics] = useState<TopicInput[]>(course?.topics ?? [EMPTY]);
  const save = useMutation({
    mutationFn: () => { const body: SaveCourse = { groupId: groupId || null, title, dueOn, passMark, topics: chain(topics) }; return course ? api.saveCourse(course.id, body) : api.createCourse(body); },
    onSuccess: async () => { await Promise.all([['courses'], ['class'], ['groups']].map((queryKey) => qc.invalidateQueries({ queryKey }))); onDone(); },
  });
  const change = (i: number, t: Partial<TopicInput>) => setTopics((l) => l.map((x, k) => (k === i ? { ...x, ...t } : x)));
  return (
    <>
    <Button kind="secondary" className="self-start" onClick={onDone}><Icon name="left" size={16} />{w.course.many}</Button>
    <PageHeader title={course ? course.title : `New ${w.course.one.toLowerCase()}`} />
    <Panel aria-label="Details">
      <form onSubmit={(e) => { e.preventDefault(); save.mutate(); }}>
        <div className="flex flex-wrap gap-3">
          <label className={`${LABEL} flex-[2_1_260px]!`}>Name<input className={FIELD} value={title} minLength={3} maxLength={120} required placeholder="Class 10 Science, term 2" onChange={(e) => setTitle(e.target.value)} /></label>
          <label className={LABEL}>{`For which ${w.group.one.toLowerCase()}?`}<select className={FIELD} value={groupId} onChange={(e) => setGroup(e.target.value)}><option value="">Everyone</option>{groups.map((g) => <option key={g.id} value={g.id}>{g.name}</option>)}</select></label>
          <label className={LABEL}>Due date<input className={FIELD} type="date" value={dueOn} min={localDay(1)} required onChange={(e) => setDue(e.target.value)} /></label>
          {!fixed && <label className={`${LABEL} flex-[0_1_140px]!`}>Pass mark<select className={FIELD} value={passMark} onChange={(e) => setPass(Number(e.target.value))}>{[50, 60, 70, 80, 90].map((n) => <option key={n} value={n}>{`${n}%`}</option>)}</select></label>}
        </div>
        {fixed ? <p className="mt-3 text-mute">Topics stay as they are after publishing, because people have plans made from them. Those who already started keep the due date they had.</p> : (
          <>
            <div className="mt-6 flex flex-wrap items-center justify-between gap-3"><h2 className="text-lg font-semibold">{plural(topics.length, 'topic')}</h2>{!suggesting && <Button kind="secondary" onClick={() => setSuggesting(true)}>Suggest from a syllabus</Button>}</div>
            {suggesting && <Suggest title={title} onTopics={(t) => { setTopics(t); setSuggesting(false); }} />}
            <ol className="mt-1">
              {topics.map((t, i) => (
                <li key={i} className="flex flex-wrap items-end gap-3 border-t border-line py-3">
                  <label className="flex min-w-0 flex-[1_1_190px] flex-col gap-1 text-sm font-medium">{`Topic ${i + 1}`}<input className={`${FIELD} text-base`} value={t.title} minLength={2} maxLength={80} required onChange={(e) => change(i, { title: e.target.value })} /></label>
                  <label className="flex min-w-0 flex-[2_1_260px] flex-col gap-1 text-sm font-medium">They can<input className={`${FIELD} text-base`} value={t.objective} minLength={2} maxLength={300} required placeholder="Solve an equation with one unknown" onChange={(e) => change(i, { objective: e.target.value })} /></label>
                  <label className="flex flex-[0_1_120px] flex-col gap-1 text-sm font-medium">Time<select className={`${FIELD} text-base`} value={t.minutes} onChange={(e) => change(i, { minutes: Number(e.target.value) })}>{[...new Set([t.minutes, ...TIMES])].sort((a, b) => a - b).map((m) => <option key={m} value={m}>{duration(m)}</option>)}</select></label>
                  <Button kind="secondary" className="min-h-12" disabled={topics.length === 1} aria-label={`Remove topic ${i + 1}`} onClick={() => setTopics((l) => without(l, i))}>Remove</Button>
                </li>
              ))}
            </ol>
            <Button kind="secondary" disabled={topics.length >= 20} onClick={() => setTopics((l) => [...l, { ...EMPTY, requires: [l.length - 1] }])}>Add a topic</Button>
          </>
        )}
        {save.error && <div className="mt-4"><ErrorNote error={save.error} /></div>}
        <div className="mt-5 flex flex-wrap gap-3 border-t border-line pt-4"><Button type="submit" busy={save.isPending}>{fixed ? 'Save' : 'Save as a draft'}</Button><Button kind="secondary" onClick={onDone}>Cancel</Button></div>
      </form>
    </Panel>
    </>
  );
}

function One({ c, group, onEdit }: { c: Course; group: string; onEdit: () => void }) {
  const w = useWords();
  const qc = useQueryClient();
  const [sure, setSure] = useState<'publish' | 'delete' | null>(null);
  const act = useMutation({ mutationFn: async (what: 'publish' | 'delete') => void (what === 'publish' ? await api.publishCourse(c.id) : await api.deleteCourse(c.id)), onSuccess: async () => { await Promise.all([['courses'], ['class'], ['groups']].map((queryKey) => qc.invalidateQueries({ queryKey }))); setSure(null); } });
  return (
    <Fold head={<><span className="min-w-0 flex-1"><span className="block font-semibold">{c.title}</span><span className="block text-sm text-mute">{`${group}, due ${shortDay(c.dueOn)}`}</span></span>{c.status === 'published' ? <Pill tone="ok">{`${c.started} started`}</Pill> : <Pill tone="warn">Draft</Pill>}</>}>
      <p className="text-[15px] text-mute">{`${plural(c.topics.length, 'topic')}, ${duration(c.topics.reduce((n, t) => n + t.minutes, 0))} in all. Pass mark ${c.passMark}%.${c.teacher ? ` By ${c.teacher}.` : ''}`}</p>
      <ol className="mt-2 list-decimal pl-6">{c.topics.map((t) => <li key={t.title} className="py-1"><span className="font-semibold">{t.title}</span> <span className="text-[15px] text-mute">{t.objective}</span></li>)}</ol>
      <div className="mt-4 flex flex-wrap gap-3">
        {sure ? (
          <>
            <p className="basis-full">{sure === 'delete' ? 'This draft is deleted.' : act.isPending ? 'Writing the ideas that everyone is tested on. This can take up to a minute.' : `${c.groupId ? `Everyone in ${group}` : 'Everyone'} can start it. Topics cannot change afterwards.`}</p>
            <Button busy={act.isPending} onClick={() => act.mutate(sure)}>{sure === 'delete' ? 'Delete it' : act.isPending ? 'Publishing' : 'Publish it'}</Button>
            <Button kind="secondary" disabled={act.isPending} onClick={() => { setSure(null); act.reset(); }}>Cancel</Button>
          </>
        ) : (
          <>
            {c.status === 'draft' ? <Button onClick={() => setSure('publish')}>Publish</Button> : <Link to={`/?course=${c.id}`} className="inline-flex min-h-11 items-center rounded-xl bg-accent px-4.5 text-[15px] font-semibold text-on-accent">See results</Link>}
            <Button kind="secondary" onClick={onEdit}>{c.status === 'draft' ? 'Change it' : `Change name, date or ${w.group.one.toLowerCase()}`}</Button>
            {c.status === 'draft' && <Button kind="secondary" onClick={() => setSure('delete')}>Delete</Button>}
          </>
        )}
      </div>
      {act.error && <div className="mt-3"><ErrorNote error={act.error} /></div>}
    </Fold>
  );
}

/** Courses, and the files they are made from. */
export function CourseTabs({ now }: { now: 'courses' | 'files' }) {
  const w = useWords();
  const go = useNavigate();
  return <Tabs label={w.course.many} now={now} onPick={(k) => void go(k === 'files' ? '/documents' : '/courses')} tabs={[['courses', w.course.many], ['files', 'Syllabus files']] as const} />;
}
export function Courses() {
  const w = useWords();
  const q = useQuery({ queryKey: ['courses'], queryFn: api.courses });
  const groups = useQuery({ queryKey: ['groups'], queryFn: api.groups });
  const [open, setOpen] = useState<string | 'new' | null>(null);
  if (q.isPending || groups.isPending) return <Skeleton className="h-96" />;
  const failed = q.error ?? groups.error;
  if (failed) return <ErrorNote error={failed} onRetry={() => { void q.refetch(); void groups.refetch(); }} />;
  const one = w.course.one.toLowerCase();
  // The editor has the page to itself, so there is one thing to do at a time.
  if (open !== null) return <Editor course={q.data!.find((c) => c.id === open) ?? null} groups={groups.data!} onDone={() => setOpen(null)} />;
  return (
    <>
      <div className="flex flex-wrap items-start justify-between gap-3"><PageHeader title={w.course.many}>{`A ${one} becomes a study plan for each ${w.learner.one.toLowerCase()} who starts it.`}</PageHeader><Button onClick={() => setOpen('new')}>{`Add a ${one}`}</Button></div>
      <CourseTabs now="courses" />
      <Panel>{q.data!.length ? <ul>{q.data!.map((c) => <One key={c.id} c={c} group={groups.data!.find((g) => g.id === c.groupId)?.name ?? 'Everyone'} onEdit={() => setOpen(c.id)} />)}</ul> : <p className="text-mute">{`No ${w.course.many.toLowerCase()} yet. Make one from your syllabus. You can change everything until you publish it.`}</p>}</Panel>
    </>
  );
}
