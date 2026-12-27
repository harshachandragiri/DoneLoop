import { INSTITUTE_KINDS, WORDS, type Activity, type Group, type InstituteName, type NewLogin, type Person, type Words } from '@doneloop/shared';
import { useMutation, useQuery } from '@tanstack/react-query';
import { useState, type ReactNode } from 'react';
import { api } from '../api.ts';
import { lastSeen } from '../format.ts';
import { Button, ErrorNote, Icon, Panel, Pill } from './kit.tsx';

export const FIELD = 'h-12 w-full rounded-xl border border-line bg-well px-4 font-normal';
export const LABEL = 'flex min-w-0 flex-[1_1_200px] flex-col gap-1.5 font-medium';
export const kindOf = (i: Pick<InstituteName, 'kind' | 'city'>) => `${INSTITUTE_KINDS[i.kind]} in ${i.city}`;

/** What this institute calls its groups, learners, teachers and courses. */
export function useWords(): Words {
  return WORDS[useQuery({ queryKey: ['me'], queryFn: api.me }).data?.institute?.kind ?? 'other'];
}
export const count = (n: number, w: Words['group']) => `${n} ${(n === 1 ? w.one : w.many).toLowerCase()}`;

/** One line in a list. What can be done with it, and its details, open below it. */
export function Fold({ head, children }: { head: ReactNode; children: ReactNode }) {
  const [open, setOpen] = useState(false);
  return (
    <li className="border-t border-line first:border-0">
      <button type="button" aria-expanded={open} className="flex min-h-14 w-full items-center gap-3 py-2 text-left" onClick={() => setOpen(!open)}>{head}<span className={`text-mute transition-transform ${open ? 'rotate-90' : ''}`}><Icon name="right" size={16} /></span></button>
      {open && <div className="mb-3 rounded-xl bg-well p-4">{children}</div>}
    </li>
  );
}

/** The figures at the top of a page. */
export function Facts({ items }: { items: [label: string, value: string, note: string][] }) {
  return (
    <Panel aria-label="Summary">
      <dl className="grid grid-cols-2 gap-x-6 gap-y-5 lg:grid-cols-[repeat(auto-fit,minmax(150px,1fr))]">
        {items.map(([label, value, note]) => (
          <div key={label}>
            <dt className="text-sm text-mute">{label}</dt>
            <dd className="mt-0.5 text-[26px] leading-tight font-bold tracking-[-0.01em]">{value}</dd>
            <dd className="text-sm text-mute">{note}</dd>
          </div>
        ))}
      </dl>
    </Panel>
  );
}

export function Copy({ text, label = 'Copy' }: { text: string; label?: string }) {
  const [done, setDone] = useState<'yes' | 'no' | null>(null);
  return (
    <Button kind="secondary" onClick={() => navigator.clipboard.writeText(text).then(() => setDone('yes'), () => setDone('no'))}>
      <span role="status">{done === 'yes' ? 'Copied' : done === 'no' ? 'Select and copy it' : label}</span>
    </Button>
  );
}

/** Passwords are in this list only once, so it stays until it is closed by hand. */
export function Logins({ list, onClose }: { list: NewLogin[]; onClose: () => void }) {
  if (!list.length) return null;
  const text = list.map((l) => `${l.person.name}\t${l.person.email}\t${l.password}`).join('\n');
  return (
    <Panel aria-labelledby="logins" className="border-warn!">
      <h2 id="logins" className="text-xl font-semibold">Temporary passwords</h2>
      <p className="mt-1 text-mute">They are shown only now. Give each person their own. They choose a new password when they first sign in.</p>
      <ul className="mt-3 max-h-80 overflow-y-auto">
        {list.map((l) => (
          <li key={l.person.id} className="flex flex-wrap items-baseline justify-between gap-x-4 border-t border-line py-2.5">
            <span className="min-w-0"><strong className="font-semibold">{l.person.name}</strong> <span className="text-mute">{l.person.email}</span></span>
            <code className="text-[17px] font-semibold select-all">{l.password}</code>
          </li>
        ))}
      </ul>
      <div className="mt-3 flex flex-wrap gap-3"><Copy text={text} label={list.length > 1 ? 'Copy all' : 'Copy'} /><Button onClick={onClose}>I have saved them</Button></div>
    </Panel>
  );
}

type Actions = { onReset?: (p: Person) => Promise<unknown>; onRemove?: (p: Person) => Promise<unknown>; onMove?: (p: Person, groupId: string | null) => Promise<unknown> };
function One({ p, words, groups = [], onReset, onRemove, onMove }: Actions & { p: Person; words: Words; groups?: Group[] }) {
  const [sure, setSure] = useState<'reset' | 'remove' | null>(null);
  const act = useMutation({ mutationFn: async (what: 'reset' | 'remove') => (what === 'reset' ? onReset?.(p) : onRemove?.(p)), onSuccess: () => setSure(null) });
  const move = useMutation({ mutationFn: async (to: string) => onMove?.(p, to || null) });
  const group = groups.find((g) => g.id === p.groupId)?.name;
  return (
    <Fold head={<><span className="min-w-0 flex-1"><span className="flex flex-wrap items-center gap-x-2 gap-y-1 font-semibold">{p.name}{p.role === 'admin' && <Pill tone="accent">Admin</Pill>}{!p.managed && p.role === 'learner' && <Pill tone="ok">Own account</Pill>}</span><span className="block text-sm break-all text-mute">{p.email}</span></span>{group && <span className="w-40 text-[15px] max-sm:hidden">{group}</span>}<span className="w-32 text-sm text-mute max-sm:hidden">{p.lastActiveAt ? lastSeen(p.lastActiveAt) : 'Not signed in yet'}</span></>}>
      <p className="mb-3 text-[15px] text-mute sm:hidden">{`${group ? `${group}. ` : ''}${p.lastActiveAt ? `Last active: ${lastSeen(p.lastActiveAt)}` : 'Has not signed in yet'}`}</p>
      {sure ? (
        <div role="group" aria-label="Are you sure?" className="flex flex-wrap items-center gap-3">
          <p className="min-w-0 basis-full text-[15px]">{sure === 'reset' ? `${p.name} is signed out everywhere and needs the new password.` : `${p.name} leaves the institute. The account and its work are kept.`}</p>
          <Button busy={act.isPending} onClick={() => act.mutate(sure)}>{sure === 'reset' ? 'Make a new password' : 'Yes, remove'}</Button>
          <Button kind="secondary" disabled={act.isPending} onClick={() => { setSure(null); act.reset(); }}>Cancel</Button>
        </div>
      ) : (
        <div className="flex flex-wrap items-end gap-3">
          {onMove && groups.length > 0 && <label className="flex min-w-0 flex-[0_1_240px] flex-col gap-1 text-sm font-medium">{words.group.one}<select className="h-11 rounded-xl border border-line bg-solid px-3 text-[15px] font-normal" disabled={move.isPending} value={p.groupId ?? ''} onChange={(e) => move.mutate(e.target.value)}><option value="">None</option>{groups.map((g) => <option key={g.id} value={g.id}>{g.name}</option>)}</select></label>}
          {onReset && p.managed && <Button kind="secondary" onClick={() => setSure('reset')}>New password</Button>}
          {onRemove && <Button kind="secondary" onClick={() => setSure('remove')}>Remove</Button>}
        </div>
      )}
      {(act.error ?? move.error) && <div className="mt-3"><ErrorNote error={(act.error ?? move.error)!} /></div>}
    </Fold>
  );
}
export function People({ list, groups = [], words, start = '', ...actions }: Actions & { list: Person[]; groups?: Group[]; words: Words; start?: string }) {
  const [find, setFind] = useState('');
  const [only, setOnly] = useState(start);
  const shown = list.filter((p) => (!only || (only === 'none' ? !p.groupId : p.groupId === only)) && `${p.name} ${p.email}`.toLowerCase().includes(find.trim().toLowerCase()));
  return (
    <>
      <div className="mb-2 flex flex-wrap gap-3">
        <input aria-label="Find by name or email" className={`${FIELD} h-11! min-w-0 flex-[1_1_200px]`} type="search" placeholder="Find by name or email" value={find} onChange={(e) => setFind(e.target.value)} />
        {groups.length > 0 && <select aria-label={words.group.one} className={`${FIELD} h-11! min-w-0 flex-[0_1_240px]`} value={only} onChange={(e) => setOnly(e.target.value)}><option value="">{`All ${words.group.many.toLowerCase()}`}</option>{groups.map((g) => <option key={g.id} value={g.id}>{g.name}</option>)}<option value="none">{`In no ${words.group.one.toLowerCase()}`}</option></select>}
      </div>
      <ul>{shown.map((p) => <One key={p.id} p={p} words={words} groups={groups} {...actions} />)}</ul>
      {!shown.length && <p className="py-3 text-mute">{list.length ? 'Nobody matches that.' : 'Nobody here yet.'}</p>}
    </>
  );
}

export function ActivityLog({ items }: { items: Activity[] }) {
  return (
    <ol>
      {items.map((a, i) => (
        <li key={i} className="flex flex-wrap justify-between gap-x-4 border-t border-line py-2.5 first:border-0">
          <span className="min-w-0"><strong className="font-semibold">{a.action}</strong>{a.about && `: ${a.about}`}<span className="text-mute">{`, by ${a.who}`}</span></span>
          <time dateTime={a.at} className="text-sm text-mute">{new Date(a.at).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })}</time>
        </li>
      ))}
    </ol>
  );
}
