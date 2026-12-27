import type { Group } from '@doneloop/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Link } from 'react-router';
import { api } from '../api.ts';
import { Button, ErrorNote, PageHeader, Panel, Skeleton } from '../ui/kit.tsx';
import { count, FIELD, Fold, useWords } from '../ui/Staff.tsx';

function NameForm({ start = '', label, onDone, save }: { start?: string; label: string; onDone: () => void; save: (name: string) => Promise<unknown> }) {
  const w = useWords();
  const [name, setName] = useState(start);
  const go = useMutation({ mutationFn: () => save(name), onSuccess: onDone });
  return (
    <form className="flex flex-wrap items-end gap-3" onSubmit={(e) => { e.preventDefault(); go.mutate(); }}>
      <label className="flex min-w-0 flex-[1_1_240px] flex-col gap-1.5 font-medium">{`${w.group.one} name`}<input className={FIELD} value={name} maxLength={60} required autoFocus placeholder={w.example} onChange={(e) => setName(e.target.value)} /></label>
      <Button type="submit" className="min-h-12" busy={go.isPending}>{label}</Button><Button kind="secondary" className="min-h-12" onClick={onDone}>Cancel</Button>
      {go.error && <div className="basis-full"><ErrorNote error={go.error} /></div>}
    </form>
  );
}
function One({ g, again }: { g: Group; again: () => Promise<unknown> }) {
  const w = useWords();
  const [renaming, setRenaming] = useState(false);
  const [sure, setSure] = useState(false);
  const remove = useMutation({ mutationFn: () => api.deleteGroup(g.id), onSuccess: again });
  return (
    <Fold head={<><span className="min-w-0 flex-1 font-semibold">{g.name}</span><span className="text-[15px] text-mute">{`${count(g.learners, w.learner)}, ${count(g.courses, w.course)}`}</span></>}>
      {renaming ? <NameForm start={g.name} label="Save" onDone={() => setRenaming(false)} save={async (name) => { await api.renameGroup(g.id, { name }); await again(); }} /> : (
        <div className="flex flex-wrap items-center gap-3">
          <Link to={`/students?group=${g.id}`} className="inline-flex min-h-11 items-center rounded-xl bg-accent px-4.5 text-[15px] font-semibold text-on-accent">{`See ${w.learner.many.toLowerCase()}`}</Link>
          <Button kind="secondary" onClick={() => setRenaming(true)}>Rename</Button>
          {sure ? <><Button busy={remove.isPending} onClick={() => remove.mutate()}>Yes, delete it</Button><Button kind="secondary" onClick={() => { setSure(false); remove.reset(); }}>Cancel</Button><p className="basis-full text-[15px] text-mute">{`Its ${w.learner.many.toLowerCase()} stay in the institute.`}</p></> : <Button kind="secondary" onClick={() => setSure(true)}>Delete</Button>}
        </div>
      )}
      {remove.error && <div className="mt-3"><ErrorNote error={remove.error} /></div>}
    </Fold>
  );
}
export function Groups() {
  const w = useWords();
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ['groups'], queryFn: api.groups });
  const loose = useQuery({ queryKey: ['students'], queryFn: api.students }).data?.filter((p) => p.role === 'learner' && !p.groupId).length ?? 0;
  const [adding, setAdding] = useState(false);
  const again = () => Promise.all([['groups'], ['students'], ['activity']].map((queryKey) => qc.invalidateQueries({ queryKey })));
  if (q.isPending) return <Skeleton className="h-64" />;
  if (q.error) return <ErrorNote error={q.error} onRetry={() => void q.refetch()} />;
  const one = w.group.one.toLowerCase();
  return (
    <>
      <div className="flex flex-wrap items-start justify-between gap-3"><PageHeader title={w.group.many}>{`A ${one} is a set of ${w.learner.many.toLowerCase()} who are taught together.`}</PageHeader>{!adding && <Button onClick={() => setAdding(true)}>{`Add a ${one}`}</Button>}</div>
      {adding && <Panel><NameForm label="Add" onDone={() => setAdding(false)} save={async (name) => { await api.addGroup({ name }); await again(); }} /></Panel>}
      {loose > 0 && <p role="note" className="rounded-xl bg-warn-tint px-4 py-3">{`${count(loose, w.learner)} in no ${one}. `}<Link className="font-semibold text-accent" to="/students?group=none">See who</Link></p>}
      <Panel>{q.data.length ? <ul>{q.data.map((g) => <One key={g.id} g={g} again={again} />)}</ul> : <p className="text-mute">{`No ${w.group.many.toLowerCase()} yet. For example, ${w.example}.`}</p>}</Panel>
    </>
  );
}
