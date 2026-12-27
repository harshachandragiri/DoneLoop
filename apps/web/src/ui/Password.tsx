import type { Me } from '@doneloop/shared';
import { useMutation } from '@tanstack/react-query';
import { useState } from 'react';
import { api } from '../api.ts';
import { Button, ErrorNote, Icon, Panel } from './kit.tsx';
import { FIELD } from './Staff.tsx';
import { Terrain } from './Terrain.tsx';

export function PasswordForm({ onDone, current: label = 'Current password' }: { onDone?: () => void; current?: string }) {
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [shown, setShown] = useState(false);
  const save = useMutation({ mutationFn: () => api.changePassword({ current, next }), onSuccess: () => { setCurrent(''); setNext(''); onDone?.(); } });
  const type = shown ? 'text' : 'password';
  return (
    <form className="mt-4 flex flex-col gap-3.5" onSubmit={(e) => { e.preventDefault(); save.mutate(); }}>
      <label className="flex flex-col gap-1.5 font-medium">{label}<input className={FIELD} type={type} value={current} maxLength={200} required autoComplete="current-password" onChange={(e) => setCurrent(e.target.value)} /></label>
      <label className="flex flex-col gap-1.5 font-medium">New password<input className={FIELD} type={type} value={next} minLength={10} maxLength={200} required autoComplete="new-password" onChange={(e) => setNext(e.target.value)} /><span className="text-sm font-normal text-mute">At least 10 characters. A few unrelated words are easy to remember.</span></label>
      <label className="flex min-h-11 cursor-pointer items-center gap-2.5 text-[15px]"><input type="checkbox" className="size-5 accent-(--accent)" checked={shown} onChange={(e) => setShown(e.target.checked)} />Show the passwords</label>
      {save.error && <ErrorNote error={save.error} />}
      <Button type="submit" className="min-h-12 self-start" busy={save.isPending}>Save the new password</Button>
      <p role="status" className="text-sm text-ok">{save.isSuccess && !next ? 'Password changed. Other devices were signed out.' : ''}</p>
    </form>
  );
}

/** Shown instead of the app: after a first sign-in, and while the institute is paused. */
export function Gate({ me }: { me: Me }) {
  const leave = useMutation({ mutationFn: api.logout, onSuccess: () => window.location.assign('/') });
  return (
    <>
      <Terrain />
      <main className="mx-auto flex w-full max-w-[520px] flex-col gap-5 p-5 sm:pt-16">
        <p className="flex items-center gap-2.5 text-[21px] font-bold"><span className="text-accent"><Icon name="vessel" size={26} /></span>DoneLoop</p>
        <Panel>
          {me.mustChangePassword ? (
            <><h1 className="text-2xl font-bold">Choose your own password</h1><p className="mt-2 text-mute">{`Hello ${me.displayName}. ${me.institute ? `${me.institute.name} made this account for you.` : ''} The password you were given is only for the first time.`}</p><PasswordForm current="The password you were given" onDone={() => window.location.reload()} /></>
          ) : (
            <><h1 className="text-2xl font-bold">{`${me.institute!.name} is paused`}</h1><p className="mt-2 text-mute">Nothing was deleted. You can use DoneLoop again when it starts. Ask your institute about it.</p></>
          )}
        </Panel>
        <Button kind="secondary" className="self-start" busy={leave.isPending} onClick={() => leave.mutate()}>Log out</Button>
        {leave.error && <ErrorNote error={leave.error} />}
      </main>
    </>
  );
}
