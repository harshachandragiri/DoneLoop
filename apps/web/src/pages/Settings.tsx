import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Link } from 'react-router';
import { api } from '../api.ts';
import { Reminders } from '../ui/Reminders.tsx';
import { OpenSample } from '../ui/Sample.tsx';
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
      {email ? (
        <>
          <p className="mt-1 mb-4 break-words text-mute">Signed in as <strong className="text-ink">{email}</strong>. Your work is private to this account.</p>
          <Button kind="secondary" busy={out.isPending || out.isSuccess} onClick={() => out.mutate()}>Sign out</Button>
        </>
      ) : (
        <>
          <p className="mt-1 mb-4 text-mute">You are a guest, so your work lives only in this browser. Create an account to keep it and open it on other devices.</p>
          <Link to="/welcome" className="inline-flex min-h-11 items-center rounded-xl bg-accent px-4.5 font-semibold text-on-accent">Create an account or sign in</Link>
        </>
      )}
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

function Look() {
  return (
    <Panel aria-labelledby="sample">
      <h2 id="sample" className="text-xl font-semibold">Sample learners</h2>
      <p className="mt-1 mb-4 text-mute">Open a made-up learner with study, checks, documents and reminders. Your own work stays as it is, and you can come back at any time.</p>
      <div className="flex flex-wrap gap-3"><OpenSample label="Asha, three weeks in" /><OpenSample who="ravi" label="Ravi, falling behind" /><OpenSample who="meera" label="Meera, on track" /></div>
    </Panel>
  );
}

export function Settings() {
  const me = useQuery({ queryKey: ['me'], queryFn: api.me });
  const sample = me.data?.sample ?? false;
  return (
    <>
      <PageHeader title="Settings" />
      <div className="grid items-start gap-5 xl:grid-cols-2">
        <Reminders sample={sample} />
        <div className="flex min-w-0 flex-col gap-5">
          {me.data && !sample && <Account email={me.data.email} />}
          <Name />
          {!sample && <Look />}
          <Sarvam />
        </div>
      </div>
    </>
  );
}
