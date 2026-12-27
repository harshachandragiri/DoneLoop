import type { Group, NewLogin, NewLogins } from '@doneloop/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { api } from '../api.ts';
import { Button, ErrorNote, PageHeader, Panel, Skeleton } from '../ui/kit.tsx';
import { useSearchParams } from 'react-router';
import { Tabs, useTab } from '../ui/Tabs.tsx';
import { ActivityLog, Copy, count, FIELD, LABEL, Logins, People, useWords } from '../ui/Staff.tsx';

/** Each line is a name and an email, in either order, with a comma, a tab or a space between them. */
export function readList(text: string): { people: { name: string; email: string }[]; bad: string[] } {
  const people: { name: string; email: string }[] = [];
  const bad: string[] = [];
  for (const line of text.split('\n').map((l) => l.trim()).filter(Boolean)) {
    const email = /[^\s,;<>"]+@[^\s,;<>"]+\.[^\s,;<>"]+/.exec(line)?.[0];
    const name = email && line.replace(email, ' ').replace(/[,;<>"\t]+/g, ' ').replace(/\s+/g, ' ').trim();
    if (email && name) people.push({ name: name.slice(0, 60), email });
    else bad.push(line);
  }
  return { people, bad };
}

function Add({ groups, start, onAdded }: { groups: Group[]; start: string | null; onAdded: (l: NewLogins) => void }) {
  const w = useWords();
  const [groupId, setGroup] = useState(start ?? '');
  const [many, setMany] = useState(false);
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [text, setText] = useState('');
  const read = readList(text);
  const add = useMutation({
    mutationFn: async (): Promise<NewLogins> => (many ? api.addStudents(read.people, groupId || null) : { added: [await api.addStudent({ name, email, groupId: groupId || null })], refused: [] }),
    onSuccess: (r) => { onAdded(r); setName(''); setEmail(''); if (many) setText(r.refused.map((x) => read.people.find((p) => p.email.toLowerCase() === x.email)).flatMap((p) => (p ? [`${p.name}, ${p.email}`] : [])).join('\n')); },
  });
  return (
    <Panel aria-labelledby="add">
      <div className="flex flex-wrap items-center justify-between gap-2"><h2 id="add" className="text-xl font-semibold">{`Add ${w.learner.many.toLowerCase()}`}</h2><button type="button" className="min-h-11 font-semibold text-accent" onClick={() => { setMany(!many); add.reset(); }}>{many ? `Add one ${w.learner.one.toLowerCase()}` : 'Paste a list'}</button></div>
      <form className="mt-3 flex flex-wrap items-end gap-3" onSubmit={(e) => { e.preventDefault(); add.mutate(); }}>
        {many ? (
          <label className="flex basis-full flex-col gap-1.5 font-medium">One person on each line, name and email
            <textarea className="min-h-36 rounded-xl border border-line bg-well p-4 font-normal" value={text} required placeholder={'Nila Rao, nila@school.in\nArun Das, arun@school.in'} onChange={(e) => setText(e.target.value)} />
            <span role="status" className="text-sm text-mute">{text.trim() ? `${(read.people.length === 1 ? '1 person' : `${read.people.length} people`)} found.${read.bad.length ? ` Not understood: ${read.bad.slice(0, 3).join(' | ')}` : ''}${read.people.length > 60 ? ' Add at most 60 at a time.' : ''}` : 'You can copy the two columns from Excel or Sheets.'}</span>
          </label>
        ) : (
          <>
            <label className={LABEL}>Name<input className={FIELD} value={name} maxLength={60} required onChange={(e) => setName(e.target.value)} /></label>
            <label className={LABEL}>Email<input className={FIELD} type="email" value={email} maxLength={200} required onChange={(e) => setEmail(e.target.value)} /></label>
          </>
        )}
        {groups.length > 0 && <label className={LABEL}>{w.group.one}<select className={FIELD} value={groupId} onChange={(e) => setGroup(e.target.value)}><option value="">None yet</option>{groups.map((g) => <option key={g.id} value={g.id}>{g.name}</option>)}</select></label>}
        <Button type="submit" className="min-h-12" busy={add.isPending} disabled={many && (!read.people.length || read.people.length > 60)}>{add.isPending && many ? 'Adding' : many ? `Add ${(read.people.length === 1 ? '1 person' : `${read.people.length} people`)}` : 'Add'}</Button>
      </form>
      {add.error && <div className="mt-3"><ErrorNote error={add.error} /></div>}
      {add.data && add.data.refused.length > 0 && <ul role="alert" className="mt-3 rounded-xl bg-warn-tint p-4 text-[15px]">{add.data.refused.map((r, i) => <li key={i}><strong className="break-all">{r.email}</strong>: {r.why}</li>)}</ul>}
    </Panel>
  );
}

function JoinLink() {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ['my-institute'], queryFn: api.myInstitute });
  const [sure, setSure] = useState(false);
  const renew = useMutation({ mutationFn: api.newJoinLink, onSuccess: (d) => { qc.setQueryData(['my-institute'], d); setSure(false); } });
  const link = q.data ? `${window.location.origin}/join/${q.data.joinToken}` : '';
  return (
    <Panel aria-labelledby="link">
      <h2 id="link" className="text-xl font-semibold">Join link</h2>
      <p className="mt-1 text-mute">For people who already have a DoneLoop account. They see what you will be able to see, and then agree.</p>
      {q.error ? <div className="mt-3"><ErrorNote error={q.error} /></div> : (
        <>
          <input aria-label="Join link" readOnly className={`${FIELD} mt-3`} value={link} onFocus={(e) => e.target.select()} />
          <div className="mt-3 flex flex-wrap gap-3">
            <Copy text={link} label="Copy the link" />
            {sure ? <><Button busy={renew.isPending} onClick={() => renew.mutate()}>Replace it</Button><Button kind="secondary" onClick={() => setSure(false)}>Cancel</Button></> : <Button kind="secondary" onClick={() => setSure(true)}>Make a new link</Button>}
          </div>
          {sure && <p role="status" className="mt-2 text-sm text-mute">The present link stops working. People who already joined stay.</p>}
          {renew.error && <div className="mt-3"><ErrorNote error={renew.error} /></div>}
        </>
      )}
    </Panel>
  );
}

export function Students() {
  const w = useWords();
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ['students'], queryFn: api.students });
  const groups = useQuery({ queryKey: ['groups'], queryFn: api.groups });
  const [params] = useSearchParams();
  const [logins, setLogins] = useState<NewLogin[]>([]);
  const list = q.data?.filter((p) => p.role === 'learner') ?? [];
  const TABS = [['list', w.learner.many, list.length], ['add', 'Add'], ['link', 'Join link'], ['activity', 'Activity']] as const;
  const [tab, setTab] = useTab(TABS);
  const log = useQuery({ queryKey: ['activity'], queryFn: api.activity, enabled: tab === 'activity' });
  const again = () => Promise.all([['students'], ['activity'], ['class'], ['groups']].map((queryKey) => qc.invalidateQueries({ queryKey })));
  if (q.isPending || groups.isPending) return <Skeleton className="h-96" />;
  const failed = q.error ?? groups.error;
  if (failed) return <ErrorNote error={failed} onRetry={() => { void q.refetch(); void groups.refetch(); }} />;
  const shown = (l: NewLogin[]) => { setLogins((all) => [...l, ...all]); window.scrollTo(0, 0); void again(); };
  const start = params.get('group') ?? '';
  return (
    <>
      <PageHeader title={w.learner.many}>You see their results. Their chats, notes and documents stay private.</PageHeader>
      <Tabs tabs={TABS} now={tab} onPick={setTab} label={w.learner.many} />
      <Logins list={logins} onClose={() => setLogins([])} />
      {tab === 'list' && <Panel aria-label={w.learner.many}><People key={start} start={start} list={list} groups={groups.data!} words={w} onMove={async (p, groupId) => { await api.moveStudents({ people: [p.id], groupId }); await again(); }} onReset={async (p) => shown([await api.resetStudent(p.id)])} onRemove={async (p) => { await api.removeStudent(p.id); await again(); }} /></Panel>}
      {tab === 'add' && <Add groups={groups.data!} start={start === 'none' ? null : start} onAdded={(r) => shown(r.added)} />}
      {tab === 'link' && <JoinLink />}
      {tab === 'activity' && (log.data ? <Panel aria-label="Activity"><ActivityLog items={log.data} /></Panel> : <Skeleton className="h-64" />)}
    </>
  );
}
