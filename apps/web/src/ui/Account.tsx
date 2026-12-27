import { useMutation, useQuery } from '@tanstack/react-query';
import { useRef } from 'react';
import { Link } from 'react-router';
import { api } from '../api.ts';
import { Icon } from './kit.tsx';
import { useWords } from './Staff.tsx';

const ITEM = 'flex min-h-11 w-full items-center gap-3 rounded-[11px] px-3 text-left text-[15px] font-medium text-ink! hover:bg-tint!';
function useAccount() {
  const me = useQuery({ queryKey: ['me'], queryFn: api.me }).data;
  const restart = () => window.location.assign('/');
  const out = useMutation({ mutationFn: api.logout, onSuccess: restart });
  const back = useMutation({ mutationFn: api.closeSample, onSuccess: restart });
  return { me, out, back };
}
/** What can be done depends on who is here: an account, or someone looking at a sample learner. */
function Choices({ onPick, short = false }: { onPick?: () => void; short?: boolean }) {
  const { me, out, back } = useAccount();
  const w = useWords();
  if (!me) return null;
  const failed = out.error ?? back.error;
  return (
    <>
      <div className="px-3 pb-2">
        <p className="font-semibold">{me.displayName}</p>
        {!short && <p className="text-sm break-words text-mute">{me.sample ? 'Sample learner' : me.email}</p>}
        {!short && (me.institute || me.role === 'super') && <p className="text-sm break-words text-mute">{me.role === 'super' ? 'Super admin' : `${me.role === 'admin' ? 'Admin' : w.learner.one}, ${me.institute!.name}`}</p>}
      </div>
      {me.sample && <button type="button" className={ITEM} disabled={back.isPending} onClick={() => back.mutate()}><Icon name="left" size={18} />Leave the sample</button>}
      {me.sample && <Link to="/welcome" className={ITEM} onClick={onPick}><Icon name="person" size={18} />Create an account or sign in</Link>}
      {!me.sample && !short && <Link to="/settings" className={ITEM} onClick={onPick}><Icon name="sliders" size={18} />Settings</Link>}
      {me.email && <button type="button" className={ITEM} disabled={out.isPending} onClick={() => out.mutate()}><Icon name="logout" size={18} />Log out</button>}
      {failed && <p role="alert" className="px-3 text-sm text-bad">{failed.message}</p>}
    </>
  );
}
export function AccountMenu() {
  const { me } = useAccount();
  const menu = useRef<HTMLDivElement>(null);
  return (
    <>
      <button type="button" popoverTarget="account-menu" className="rail flex min-h-15 flex-col items-center justify-center gap-1 rounded-2xl text-[13px] leading-tight font-semibold">
        <span aria-hidden="true" className="grid size-7 place-items-center rounded-full border border-current uppercase">{(me?.displayName ?? '?').slice(0, 1)}</span>
        <span>Account<span className="sr-only">{`, ${me?.displayName ?? ''}`}</span></span>
      </button>
      <div ref={menu} id="account-menu" popover="auto" className="fixed inset-auto bottom-4 left-[100px] m-0 w-72 rounded-2xl border border-line bg-solid p-2 pt-3 text-ink shadow-2xl"><Choices onPick={() => menu.current?.hidePopover()} /></div>
    </>
  );
}
/** Always in sight, because leaving should never need a search. */
export function LeaveButton() {
  const { me, out, back } = useAccount();
  if (!me) return null;
  const leave = me.sample ? back : out;
  return (
    <button type="button" disabled={leave.isPending} onClick={() => leave.mutate()} className="rail flex min-h-13 flex-col items-center justify-center gap-1 rounded-2xl text-[13px] leading-tight font-semibold">
      <Icon name="logout" size={21} />
      {leave.isError ? 'Try again' : me.sample ? 'Leave' : 'Log out'}
    </button>
  );
}
/** The same choices at the end of the phone menu. The short form is for a sidebar that already shows the institute and Settings. */
export const AccountRow = ({ short }: { short?: boolean }) => <div className="mt-2 border-t border-line pt-3"><Choices short={short} /></div>;
