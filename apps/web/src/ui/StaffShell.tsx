import { useQuery } from '@tanstack/react-query';
import { useEffect, useRef } from 'react';
import { Link, NavLink, Outlet, useLocation } from 'react-router';
import { api } from '../api.ts';
import { useAssist } from '../assist.tsx';
import { AccountRow } from './Account.tsx';
import { Assistant } from './Assistant.tsx';
import { Icon, type IconName } from './kit.tsx';
import { SampleBanner } from './Sample.tsx';
import { SideChat, ThemeButton, useWide } from './Shell.tsx';
import { kindOf, useWords } from './Staff.tsx';
import { VoiceMode } from './VoiceMode.tsx';

interface Item { to: string; label: string; icon: IconName; /** Other addresses that belong to it. */ also?: string[] }
function useItems(): Item[] {
  const role = useQuery({ queryKey: ['me'], queryFn: api.me }).data?.role;
  const w = useWords();
  const settings: Item = { to: '/settings', label: 'Settings', icon: 'sliders' };
  if (role === 'super') return [{ to: '/', label: 'Overview', icon: 'chart' }, { to: '/institutes', label: 'Institutes', icon: 'building' }, { to: '/control-tower', label: 'AI runs', icon: 'tower' }, settings];
  return [{ to: '/', label: 'Overview', icon: 'chart' }, { to: '/groups', label: w.group.many, icon: 'people' }, { to: '/students', label: w.learner.many, icon: 'person' }, { to: '/courses', label: w.course.many, icon: 'book', also: ['/documents'] }, settings];
}

/** The dashboard for admins and super admins. Study tools are not here, because they belong to people who learn. */
export function StaffShell() {
  const me = useQuery({ queryKey: ['me'], queryFn: api.me }).data;
  const items = useItems();
  const { pathname } = useLocation();
  const { chat, setChat, setFull, voice } = useAssist();
  const wide = useWide();
  const more = useRef<HTMLDialogElement>(null);
  const sheet = useRef<HTMLDialogElement>(null);
  const on = (n: Item) => (n.to === '/' ? pathname === '/' : [n.to, ...(n.also ?? [])].some((p) => pathname.startsWith(p)));
  const title = pathname.startsWith('/institutes/') ? 'Institute' : pathname === '/documents' ? 'Syllabus files' : pathname === '/control-tower' ? 'AI runs' : items.find(on)?.label ?? 'Page not found';
  useEffect(() => {
    more.current?.close();
    if (!matchMedia('(min-width: 80rem)').matches) setChat(false);
    setFull(false);
    window.scrollTo(0, 0);
  }, [pathname, setChat, setFull]);
  useEffect(() => { document.title = `${title} | DoneLoop`; }, [title]);
  useEffect(() => {
    if (chat && !wide) sheet.current?.showModal();
    else sheet.current?.close();
  }, [chat, wide]);
  const place = me?.institute;
  const who = <div className="min-w-0"><p className="leading-snug font-semibold break-words">{place?.name ?? 'DoneLoop'}</p><p className="text-sm text-mute">{place ? kindOf(place) : 'Super admin'}</p></div>;
  const ask = <button type="button" aria-pressed={chat} onClick={() => setChat(!chat)} className="inline-flex min-h-11 items-center gap-2 rounded-xl border border-line bg-well px-3.5 text-[15px] font-semibold aria-pressed:border-accent"><Icon name="chat" size={18} />Ask</button>;
  return (
    <>
      <a href="#main" className="sr-only z-20 rounded-lg bg-accent p-3 text-on-accent focus:not-sr-only focus:fixed focus:top-3 focus:left-3">Skip to content</a>
      <div className="flex min-h-dvh items-start">
        <aside className="sticky top-0 hidden h-dvh w-[248px] shrink-0 flex-col border-r border-line bg-solid p-4 lg:flex print:hidden!">
          <Link to="/" className="rounded-xl px-2 pt-1 pb-4 text-ink">{who}</Link>
          <nav aria-label="Main" className="flex flex-col gap-1">
            {items.map((n) => <NavLink key={n.to} to={n.to} aria-current={on(n) ? 'page' : undefined} className={`flex min-h-11 items-center gap-3 rounded-xl px-3 text-[15px] ${on(n) ? 'bg-tint font-semibold text-accent' : 'font-medium text-ink hover:bg-well'}`}><Icon name={n.icon} size={19} />{n.label}</NavLink>)}
          </nav>
          <div className="mt-auto"><AccountRow short /></div>
        </aside>
        <div className="flex min-w-0 flex-1 flex-col">
          <header className="flex items-center justify-between gap-3 border-b border-line bg-solid px-4 py-2.5 lg:px-8 print:hidden">
            <div className="min-w-0 lg:hidden">{who}</div><p className="hidden text-[15px] text-mute lg:block">DoneLoop</p>
            <div className="flex shrink-0 gap-2">{ask}<ThemeButton /></div>
          </header>
          <main id="main" tabIndex={-1} className="mx-auto flex w-full max-w-[1180px] flex-col gap-5 p-4 pb-32 outline-none lg:px-8 lg:py-7"><SampleBanner /><Outlet /></main>
        </div>
        {chat && wide && <SideChat rail={248} />}
      </div>
      {voice && <VoiceMode rail={248} />}
      <dialog ref={sheet} aria-label="Chat" className="m-0 mt-auto ml-auto h-[88dvh] w-full max-w-none rounded-t-3xl border border-line bg-solid p-4 text-ink backdrop:bg-black/60 lg:mr-5 lg:mb-5 lg:w-[420px] lg:rounded-2xl" onClose={() => !wide && setChat(false)} onClick={(e) => e.target === e.currentTarget && setChat(false)}>{chat && !wide && <Assistant />}</dialog>
      <nav aria-label="Main" className="fixed inset-x-0 bottom-0 z-10 grid border-t border-line bg-solid px-1 pt-1 pb-[max(0.25rem,env(safe-area-inset-bottom))] lg:hidden print:hidden" style={{ gridTemplateColumns: `repeat(${Math.min(4, items.length - 1) + 1}, minmax(0, 1fr))` }}>
        {items.slice(0, -1).map((n) => <NavLink key={n.to} to={n.to} aria-current={on(n) ? 'page' : undefined} className={`flex min-h-13 flex-col items-center justify-center gap-1 rounded-xl text-[13px] leading-none font-semibold max-[359px]:text-[11px] ${on(n) ? 'bg-tint text-accent' : 'text-mute'}`}><Icon name={n.icon} />{n.label}</NavLink>)}
        <button type="button" className="flex min-h-13 flex-col items-center justify-center gap-1 rounded-xl text-[13px] leading-none font-semibold text-mute max-[359px]:text-[11px]" onClick={() => more.current?.showModal()}><Icon name="menu" />More</button>
      </nav>
      <dialog ref={more} aria-label="Account" className="m-0 mt-auto w-full max-w-none rounded-t-3xl border-t border-line bg-solid p-5 text-ink backdrop:bg-black/60" onClick={(e) => (e.target === e.currentTarget || (e.target as Element).closest('a')) && more.current?.close()}><AccountRow /></dialog>
    </>
  );
}
