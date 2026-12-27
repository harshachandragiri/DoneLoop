import type { Me } from '@doneloop/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { api } from '../api.ts';
import { LearningPreferences } from '../ui/Learning.tsx';
import { Reminders } from '../ui/Reminders.tsx';
import { PasswordForm } from '../ui/Password.tsx';
import { kindOf, useWords } from '../ui/Staff.tsx';
import { Tabs, useTab, type Tab } from '../ui/Tabs.tsx';
import { Button, ErrorNote, PageHeader, Panel, Pill, Skeleton } from '../ui/kit.tsx';

function Name() {
  const qc = useQueryClient();
  const me = useQuery({ queryKey: ['me'], queryFn: api.me });
  const [name, setName] = useState<string | null>(null);
  const save = useMutation({
    mutationFn: api.updateMe,
    onSuccess: (u) => {
      qc.setQueryData(['me'], u);
      setName(null);
    },
  });
  const value = name ?? me.data?.displayName ?? '';
  return (
    <Panel aria-labelledby="you">
      <h2 id="you" className="text-xl font-semibold">You</h2>
      <form
        className="mt-4 flex flex-wrap items-end gap-3"
        onSubmit={(e) => {
          e.preventDefault();
          save.mutate({ displayName: value });
        }}
      >
        <label className="flex min-w-0 flex-[1_1_220px] flex-col gap-1.5 font-medium">
          Name
          <input className="h-12 rounded-xl border border-line bg-well px-4" value={value} maxLength={60} required autoComplete="name" onChange={(e) => setName(e.target.value)} />
        </label>
        <Button type="submit" className="min-h-12" busy={save.isPending} disabled={!value.trim() || value === me.data?.displayName}>
          Save name
        </Button>
      </form>
      <p role="status" className="mt-2 text-sm text-ok">{save.isSuccess && name === null ? 'Name saved.' : ''}</p>
      {save.error && <ErrorNote error={save.error} />}
    </Panel>
  );
}

function Account({ email }: { email: string | null }) {
  const out = useMutation({ mutationFn: api.logout, onSuccess: () => window.location.assign('/') });
  return (
    <Panel aria-labelledby="account">
      <h2 id="account" className="text-xl font-semibold">Account</h2>
      <p className="mt-1 mb-4 break-words text-mute">Signed in as <strong className="text-ink">{email}</strong>.</p>
      <Button kind="secondary" busy={out.isPending || out.isSuccess} onClick={() => out.mutate()}>Log out</Button>
      {out.error && <div className="mt-3"><ErrorNote error={out.error} /></div>}
    </Panel>
  );
}

function Sarvam() {
  const qc = useQueryClient();
  const status = useQuery({ queryKey: ['sarvam'], queryFn: api.sarvam });
  const check = useMutation({ mutationFn: api.checkSarvam, onSuccess: (s) => qc.setQueryData(['sarvam'], s) });
  const s = status.data;
  const last = s?.lastCheck;
  return (
    <Panel aria-labelledby="ai">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 id="ai" className="text-xl font-semibold">Sarvam AI</h2>
        {s && (!s.configured ? <Pill tone="warn">Key missing</Pill> : !last ? <Pill tone="accent">Not tested yet</Pill> : last.ok ? <Pill tone="ok">Connected</Pill> : <Pill tone="bad">Last test failed</Pill>)}
      </div>
      {status.isPending && <Skeleton className="mt-4 h-40" />}
      {status.error && <div className="mt-4"><ErrorNote error={status.error} onRetry={() => void status.refetch()} /></div>}
      {s && (
        <>
          <dl className="mt-4">
            {([['Reasoning', s.models.chat], ['Document search', s.models.embedding], ['Listening', s.models.stt], ['Speaking', s.models.tts], ['Second opinion', s.models.decisions], ['Translating', s.models.translate]] as const).map(([k, v]) => (
              <div key={k} className="flex flex-wrap justify-between gap-x-4 border-t border-line py-2.5">
                <dt className="text-mute">{k}</dt>
                <dd className="font-medium break-all">{v}</dd>
              </div>
            ))}
          </dl>
          {!s.configured && <p className="mt-2">Add <code>SARVAM_API_KEY</code> to the <code>.env</code> file in the project folder, then restart DoneLoop.</p>}
          {last && <p role="status" className="mt-2 text-mute">{last.detail} {(last.latencyMs / 1000).toFixed(1)} s, at {new Date(last.at).toLocaleTimeString()}.</p>}
          {check.error && <div className="mt-3"><ErrorNote error={check.error} /></div>}
          <Button className="mt-4" busy={check.isPending} disabled={!s.configured} onClick={() => check.mutate()}>
            {check.isPending ? 'Testing' : 'Test the connection'}
          </Button>
          <p className="mt-2 text-sm text-mute">This tests reasoning only, and uses a very small amount of credit.</p>
        </>
      )}
    </Panel>
  );
}

function Institute({ me }: { me: Me }) {
  const [sure, setSure] = useState(false);
  const leave = useMutation({ mutationFn: api.leaveInstitute, onSuccess: () => window.location.assign('/settings') });
  const i = me.institute;
  const w = useWords();
  const teacher = w.teacher.one.toLowerCase();
  return (
    <Panel aria-labelledby="institute">
      <h2 id="institute" className="text-xl font-semibold">{i ? 'Your institute' : 'Your role'}</h2>
      <dl className="mt-3">
        {([...(i ? [['Name', i.name], ['Type', kindOf(i)]] : []), ['Role', me.role === 'super' ? 'Super admin' : me.role === 'admin' ? 'Admin' : w.learner.one]] as [string, string][]).map(([k, v]) => <div key={k} className="flex flex-wrap justify-between gap-x-4 border-t border-line py-2.5"><dt className="text-mute">{k}</dt><dd className="font-medium">{v}</dd></div>)}
      </dl>
      {i?.sample && <p className="mt-2"><Pill tone="accent">Sample data</Pill></p>}
      {i && me.role === 'learner' && <p className="mt-2 text-mute">{`Your ${teacher} sees your results in their ${w.course.many.toLowerCase()}. Your chats, notes and documents are only yours.${me.managed ? ` This account was made by your institute. Ask your ${teacher} if you want to leave.` : ''}`}</p>}
      {i && me.role === 'learner' && !me.managed && (sure ? <div className="mt-3 flex flex-wrap items-center gap-3"><p className="basis-full">{`Your ${teacher} stops seeing your results. Your plan and work stay with you.`}</p><Button busy={leave.isPending} onClick={() => leave.mutate()}>Leave it</Button><Button kind="secondary" onClick={() => setSure(false)}>Cancel</Button></div> : <Button kind="secondary" className="mt-3" onClick={() => setSure(true)}>{`Leave ${i.name}`}</Button>)}
      {leave.error && <div className="mt-3"><ErrorNote error={leave.error} /></div>}
    </Panel>
  );
}
const Password = () => <Panel aria-labelledby="change"><h2 id="change" className="text-xl font-semibold">Password</h2><PasswordForm /></Panel>;

export function Settings() {
  const me = useQuery({ queryKey: ['me'], queryFn: api.me }).data;
  return <><PageHeader title="Settings" />{me ? <Parts me={me} /> : <Skeleton className="h-96" />}</>;
}
function Parts({ me }: { me: Me }) {
  const staff = me.role !== 'learner';
  const TABS: Tab<'learning' | 'reminders' | 'account' | 'institute' | 'ai'>[] = [...(staff ? [] : [['learning', 'Learning'], ['reminders', 'Reminders']] as const), ['account', 'Account'], ...(me.institute ? [['institute', 'Institute'] as const] : []), ['ai', 'AI']];
  const [tab, setTab] = useTab(TABS);
  return (
    <>
      <Tabs tabs={TABS} now={tab} onPick={setTab} label="Settings" />
      <div className="flex w-full max-w-[760px] flex-col gap-5">
        {tab === 'learning' && <LearningPreferences />}
        {tab === 'reminders' && <Reminders sample={me.sample} />}
        {tab === 'account' && <><Name />{!me.sample && <><Password /><Account email={me.email} /></>}</>}
        {tab === 'institute' && <Institute me={me} />}
        {tab === 'ai' && <Sarvam />}
      </div>
    </>
  );
}
