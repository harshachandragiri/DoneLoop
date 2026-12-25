import type { Channel, Reminders as Data } from '@doneloop/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { api } from '../api.ts';
import { shortDay, timezone } from '../format.ts';
import { Button, ErrorNote, Panel, Pill, Skeleton } from './kit.tsx';

const NAME: Record<Channel, string> = { email: 'Email', whatsapp: 'WhatsApp' };
const FIELD = 'h-12 w-full rounded-xl border border-line bg-well px-4 disabled:opacity-60';

function ChannelRow({ channel, data, locked, onSaved }: { channel: Channel; data: Data; locked: boolean; onSaved: (d: Data) => void }) {
  const c = data[channel];
  const [address, setAddress] = useState(c.address ?? '');
  const [code, setCode] = useState('');
  const [asking, setAsking] = useState(false);
  const [changing, setChanging] = useState(false);
  const settings = (on: boolean) => ({ time: data.time, timezone: timezone(), weekly: data.weekly, email: data.email.on, whatsapp: data.whatsapp.on, [channel]: on });
  const send = useMutation({
    mutationFn: async () => {
      await api.saveReminders(settings(false));
      return api.sendCode({ channel, address });
    },
    onSuccess: (d) => {
      onSaved(d);
      setAsking(true);
    },
  });
  const confirm = useMutation({
    mutationFn: () => api.confirmCode({ channel, code }),
    onSuccess: (d) => {
      onSaved(d);
      setAsking(false);
      setChanging(false);
      setCode('');
    },
  });
  const toggle = useMutation({ mutationFn: (on: boolean) => api.saveReminders(settings(on)), onSuccess: onSaved });
  const error = send.error ?? confirm.error ?? toggle.error;
  return (
    <section aria-label={NAME[channel]} className="border-t border-line py-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="font-semibold">{NAME[channel]}</h3>
        {!c.connected ? <Pill tone="warn">Not connected on this server</Pill> : c.verified && <Pill tone={c.on ? 'ok' : 'accent'}>{c.on ? 'On' : 'Off'}</Pill>}
      </div>
      {!c.connected && !c.verified && <p className="mt-1 text-[15px] text-mute">{channel === 'email' ? <>Add <code>SMTP_URL</code> and <code>MAIL_FROM</code> to the server's <code>.env</code> file, then restart.</> : <>Add the three <code>TWILIO_</code> values to the server's <code>.env</code> file, then restart.</>}</p>}
      {c.verified && !changing ? (
        <div className="mt-1 flex flex-wrap items-center gap-x-5 gap-y-1">
          <span className="min-w-0 flex-1 break-all">{c.address}</span>
          <button type="button" className="min-h-11 font-semibold text-accent disabled:opacity-60" disabled={locked || toggle.isPending} onClick={() => toggle.mutate(!c.on)}>{c.on ? 'Turn off' : 'Turn on'}</button>
          <button type="button" className="min-h-11 font-semibold text-accent disabled:opacity-60" disabled={locked} onClick={() => setChanging(true)}>Change</button>
        </div>
      ) : c.connected && (
        <form className="mt-2 flex flex-wrap items-end gap-3" onSubmit={(e) => { e.preventDefault(); if (asking) confirm.mutate(); else send.mutate(); }}>
          {asking ? (
            <label className="flex min-w-0 flex-[1_1_200px] flex-col gap-1.5 font-medium">{`Code sent to ${address}`}<input className={FIELD} inputMode="numeric" autoComplete="one-time-code" pattern="\d{6}" maxLength={6} required autoFocus value={code} onChange={(e) => setCode(e.target.value.trim())} /></label>
          ) : (
            <label className="flex min-w-0 flex-[1_1_200px] flex-col gap-1.5 font-medium">{channel === 'email' ? 'Your email address' : 'Your WhatsApp number, with country code'}<input className={FIELD} type={channel === 'email' ? 'email' : 'tel'} autoComplete={channel === 'email' ? 'email' : 'tel'} placeholder={channel === 'email' ? undefined : '+91'} required disabled={locked} value={address} onChange={(e) => setAddress(e.target.value)} /></label>
          )}
          <Button type="submit" className="min-h-12" disabled={locked} busy={send.isPending || confirm.isPending}>{asking ? 'Confirm' : 'Send me a code'}</Button>
          {asking && <button type="button" className="min-h-11 font-semibold text-accent" onClick={() => setAsking(false)}>Use another</button>}
        </form>
      )}
      {error && <div className="mt-3"><ErrorNote error={error} /></div>}
    </section>
  );
}

export function Reminders({ sample }: { sample: boolean }) {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ['reminders'], queryFn: api.reminders });
  const keep = (d: Data) => qc.setQueryData(['reminders'], d);
  const save = useMutation({ mutationFn: (v: { time?: string; weekly?: boolean }) => api.saveReminders({ time: q.data!.time, weekly: q.data!.weekly, timezone: timezone(), email: q.data!.email.on, whatsapp: q.data!.whatsapp.on, ...v }), onSuccess: keep });
  const d = q.data;
  return (
    <Panel aria-labelledby="reminders">
      <h2 id="reminders" className="text-xl font-semibold">Daily reminder</h2>
      <p className="mt-1 text-mute">One message a day, only when there is something to do.</p>
      {q.isPending && <Skeleton className="mt-4 h-60" />}
      {q.error && <div className="mt-4"><ErrorNote error={q.error} onRetry={() => void q.refetch()} /></div>}
      {d && (
        <>
          <div className="mt-4 mb-4 flex flex-wrap items-end gap-x-6 gap-y-3">
            <label className="flex flex-col gap-1.5 font-medium">Time<input type="time" className={`${FIELD} w-36`} disabled={sample} defaultValue={d.time} onBlur={(e) => e.target.value && e.target.value !== d.time && save.mutate({ time: e.target.value })} /></label>
            <label className="flex min-h-12 cursor-pointer items-center gap-3 font-medium"><input type="checkbox" className="tick size-5.5" disabled={sample || save.isPending} checked={d.weekly} onChange={(e) => save.mutate({ weekly: e.target.checked })} />Add last week's summary on Mondays</label>
          </div>
          {save.error && <ErrorNote error={save.error} />}
          {(['email', 'whatsapp'] as const).map((c) => <ChannelRow key={c} channel={c} data={d} locked={sample} onSaved={keep} />)}
          <h3 className="border-t border-line pt-4 font-semibold">What today's message says</h3>
          <p className="mt-1 rounded-xl bg-well p-3.5 whitespace-pre-line">{d.preview ?? 'Nothing to remind you about today, so nothing is sent.'}</p>
          {d.sent.length > 0 && (
            <>
              <h3 className="mt-4 font-semibold">Recent messages</h3>
              <ul className="mt-1">{d.sent.map((s) => <li key={`${s.day}${s.channel}`} className="flex flex-wrap justify-between gap-x-4 border-t border-line py-2 text-[15px] first:border-0"><span>{`${shortDay(s.day)}, ${NAME[s.channel]}`}</span><span className={s.status === 'failed' ? 'text-bad' : 'text-mute'}>{s.status === 'sent' ? 'Sent' : s.status === 'failed' ? `Not sent. ${s.error ?? ''}` : 'Sending'}</span></li>)}</ul>
            </>
          )}
        </>
      )}
    </Panel>
  );
}
