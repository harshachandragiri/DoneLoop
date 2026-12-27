import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { Assistant } from './Assistant.tsx';
import { Edge } from './Edge.tsx';
import { useAssist } from '../assist.tsx';
import { NavLink, Outlet, useLocation } from 'react-router';
import { Icon, type IconName } from './kit.tsx';
import { SampleBanner } from './Sample.tsx';
import { AccountMenu, AccountRow, LeaveButton } from './Account.tsx';
import { VoiceMode } from './VoiceMode.tsx';
import { Terrain } from './Terrain.tsx';

interface Item {
  to: string;
  label: string;
  icon: IconName;
}
const LEARNER: Item[] = [
  { to: '/', label: 'Home', icon: 'home' },
  { to: '/schedule', label: 'Schedule', icon: 'calendar' },
  { to: '/prove', label: 'Prove it', icon: 'check' },
  { to: '/progress', label: 'Progress', icon: 'chart' },
  { to: '/documents', label: 'Documents', icon: 'doc' },
  { to: '/control-tower', label: 'Control Tower', icon: 'tower' },
  { to: '/settings', label: 'Settings', icon: 'sliders' },
];

export function ThemeButton() {
  const [theme, setTheme] = useState(() => document.documentElement.dataset.theme ?? 'dark');
  const next = theme === 'dark' ? 'light' : 'dark';
  return (
    <button
      type="button"
      aria-label={`Switch to ${next} theme`}
      className="grid size-11 place-items-center rounded-xl border border-line bg-well"
      onClick={() => {
        document.documentElement.dataset.theme = next;
        try {
          localStorage.setItem('dl-theme', next);
        } catch {
          // Storage can be blocked. The theme still changes for this visit.
        }
        setTheme(next);
      }}
    >
      <Icon name={theme === 'dark' ? 'sun' : 'moon'} />
    </button>
  );
}

const link = ({ isActive }: { isActive: boolean }) =>
  `flex min-h-11 items-center gap-3 rounded-[11px] px-3 text-[15px] ${isActive ? 'bg-tint font-semibold text-ink' : 'font-medium text-mute hover:text-ink'}`;

function Links() {
  return LEARNER.map((n) => (
    <NavLink key={n.to} to={n.to} end={n.to === '/'} className={link}>
      <Icon name={n.icon} size={19} />
      {n.label}
    </NavLink>
  ));
}

const Brand = () => (
  <span className="flex items-center gap-2.5 text-[21px] font-bold">
    <span className="text-accent">
      <Icon name="vessel" size={24} />
    </span>
    DoneLoop
  </span>
);

const WIDE = '(min-width: 80rem)';
const watch = (f: () => void) => {
  const m = matchMedia(WIDE);
  m.addEventListener('change', f);
  return () => m.removeEventListener('change', f);
};
export const useWide = () => useSyncExternalStore(watch, () => matchMedia(WIDE).matches);

const WIDTH = 'dl-chat-width';
const NARROW = 340;
/** The chat beside the page. Its left edge can be dragged, or moved with the arrow keys, and it remembers its width. */
export function SideChat({ rail = 92 }: { rail?: number }) {
  const { full, setFull } = useAssist();
  useEffect(() => {
    if (!full) return;
    const leave = (e: KeyboardEvent) => e.key === 'Escape' && setFull(false);
    addEventListener('keydown', leave);
    return () => removeEventListener('keydown', leave);
  }, [full, setFull]);
  const [width, setWidth] = useState(() => {
    try {
      return Number(localStorage.getItem(WIDTH)) || 400;
    } catch {
      return 400;
    }
  });
  const most = Math.max(NARROW, Math.min(900, Math.round(window.innerWidth * 0.55)));
  const shown = Math.min(most, Math.max(NARROW, width));
  const [dragging, setDragging] = useState(false);
  // The voice box centres itself in the page that is left beside the chat.
  useEffect(() => {
    document.documentElement.style.setProperty('--chat-room', full ? '0px' : `${shown}px`);
    return () => void document.documentElement.style.removeProperty('--chat-room');
  }, [full, shown]);
  const place = (n: number) => {
    const v = Math.min(most, Math.max(NARROW, Math.round(n)));
    setWidth(v);
    try {
      localStorage.setItem(WIDTH, String(v));
    } catch {
      // Storage can be blocked. The width still changes for this visit.
    }
  };
  return (
    <aside aria-label="Chat" className={`h-dvh border-line bg-solid p-4 print:hidden ${full ? 'fixed inset-y-0 right-0 z-10' : 'sticky top-0 shrink-0 border-l'}`} style={full ? { left: rail } : { width: shown }}>
      {!full && <div
        role="separator" aria-orientation="vertical" aria-label="Chat width" aria-valuemin={NARROW} aria-valuemax={most} aria-valuenow={shown} tabIndex={0} title="Drag to resize. Double-click to reset."
        className={`group absolute inset-y-0 -left-2 z-10 grid w-4 cursor-col-resize touch-none place-items-center ${dragging ? 'select-none' : ''}`}
        onPointerDown={(e) => {
          e.preventDefault();
          e.currentTarget.setPointerCapture(e.pointerId);
          setDragging(true);
        }}
        onPointerMove={(e) => dragging && place(document.documentElement.clientWidth - e.clientX)}
        onPointerUp={() => setDragging(false)} onPointerCancel={() => setDragging(false)} onDoubleClick={() => place(400)}
        onKeyDown={(e) => {
          if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
          e.preventDefault();
          place(shown + (e.key === 'ArrowLeft' ? 40 : -40));
        }}
      >
        <span className={`h-14 w-1.5 rounded-full ${dragging ? 'bg-accent' : 'bg-(--planned) group-hover:bg-accent'}`} />
      </div>}
      <Assistant autoFocus />
    </aside>
  );
}

export function Shell() {
  const menu = useRef<HTMLDialogElement>(null);
  const chat = useRef<HTMLDialogElement>(null);
  const { pathname } = useLocation();
  const { chat: chatOpen, setChat, setFull, stage, voice, setVoice } = useAssist();
  const wide = useWide();
  // Wide screens dock the chat beside the page. Narrower ones show it on top.
  useEffect(() => {
    if (chatOpen && !wide) chat.current?.showModal();
    else chat.current?.close();
  }, [chatOpen, wide]);
  useEffect(() => {
    menu.current?.close();
    if (!matchMedia(WIDE).matches) setChat(false);
    // A page that was asked for must not stay hidden behind the chat.
    setFull(false);
    window.scrollTo(0, 0);
    document.title = `${LEARNER.find((n) => n.to === pathname)?.label ?? (pathname === '/practice-test' ? 'Practice test' : pathname === '/plan' ? 'Plan' : pathname === '/stop' ? 'Stop reminders' : pathname.startsWith('/join/') ? 'Join an institute' : pathname.startsWith('/prove/') ? 'Prove it' : pathname.startsWith('/review/') ? 'Review' : 'Page not found')} | DoneLoop`;
  }, [pathname, setChat, setFull]);

  return (
    <>
      <Terrain />
      <a href="#main" className="sr-only z-20 rounded-lg bg-accent p-3 text-on-accent focus:not-sr-only focus:fixed focus:top-3 focus:left-3">
        Skip to content
      </a>
      <div className="flex flex-col gap-5 p-4 pb-40 lg:flex-row lg:items-start lg:gap-0 lg:p-0">
        <nav aria-label="Main" className="side sticky top-0 hidden h-dvh w-[92px] shrink-0 flex-col items-stretch gap-1 overflow-y-auto p-2 lg:flex print:hidden!">
          <NavLink to="/" aria-label="DoneLoop, home" className="mx-auto mt-1 mb-2 grid size-12 place-items-center"><Icon name="vessel" size={30} /></NavLink>
          {LEARNER.map((n) => (
            <NavLink key={n.to} to={n.to} end={n.to === '/'} className={({ isActive }) => `rail flex min-h-15 flex-col items-center justify-center gap-1 rounded-2xl text-center text-[13px] leading-tight font-semibold ${isActive ? 'rail-on' : ''}`}>
              <Icon name={n.icon} size={21} />
              {n.label}
            </NavLink>
          ))}
          <button type="button" aria-pressed={voice} className={`rail mt-auto flex min-h-15 flex-col items-center justify-center gap-1 rounded-2xl text-[13px] leading-tight font-semibold ${voice ? 'rail-on' : ''}`} onClick={() => setVoice(!voice)}>
            <Icon name="mic" size={21} />
            Voice
          </button>
          <button type="button" aria-pressed={chatOpen} className={`rail flex min-h-15 flex-col items-center justify-center gap-1 rounded-2xl text-[13px] leading-tight font-semibold ${chatOpen ? 'rail-on' : ''}`} onClick={() => setChat(!chatOpen)}>
            <Icon name="chat" size={21} />
            Chat
          </button>
          <AccountMenu />
          <LeaveButton />
          <div className="grid place-items-center pt-1 pb-1"><ThemeButton /></div>
        </nav>
        <header className="flex items-center justify-between lg:hidden">
          <Brand />
          <ThemeButton />
        </header>
        <main id="main" tabIndex={-1} className="mx-auto flex w-full min-w-0 max-w-[1500px] flex-1 flex-col gap-5 outline-none lg:py-7 lg:pr-13 lg:pl-8">
          <SampleBanner />
          <Outlet />
        </main>
        {chatOpen && wide && <SideChat />}
      </div>

      {voice && <VoiceMode />}
      {!chatOpen && !voice && !stage && <Edge onOpen={() => setChat(true)} />}
      <dialog ref={chat} aria-label="Chat" className="m-0 mt-auto ml-auto h-[88dvh] w-full max-w-none rounded-t-3xl border border-line bg-solid p-4 text-ink backdrop:bg-black/60 lg:mr-5 lg:mb-5 lg:w-[420px] lg:rounded-2xl" onClose={() => !matchMedia(WIDE).matches && setChat(false)} onClick={(e) => e.target === e.currentTarget && setChat(false)}>
        {chatOpen && !wide && <Assistant />}
      </dialog>

      <nav aria-label="Main" className="glass fixed inset-x-3 bottom-[max(0.75rem,env(safe-area-inset-bottom))] z-10 grid p-1.5 lg:hidden print:hidden grid-cols-5">
        {LEARNER.slice(0, 4).map((n) => (
          <NavLink
            key={n.to}
            to={n.to}
            end={n.to === '/'}
            className={({ isActive }) => `flex min-h-13 flex-col items-center justify-center gap-1 rounded-xl text-[13px] max-[359px]:text-[11px] leading-none font-semibold ${isActive ? 'bg-tint text-ink' : 'text-mute'}`}
          >
            <Icon name={n.icon} />
            {n.label}
          </NavLink>
        ))}
        <button type="button" className="flex min-h-13 flex-col items-center justify-center gap-1 rounded-xl text-[13px] max-[359px]:text-[11px] leading-none font-semibold text-mute" onClick={() => menu.current?.showModal()}>
          <Icon name="menu" />
          More
        </button>
      </nav>

      <dialog
        ref={menu}
        aria-label="All pages"
        className="m-0 mt-auto w-full max-w-none rounded-t-3xl border-t border-line bg-solid p-5 text-ink backdrop:bg-black/60"
        onClick={(e) => e.target === e.currentTarget && menu.current?.close()}
      >
        <div className="mb-2 flex items-center justify-between">
          <h2 className="text-xl font-semibold">All pages</h2>
          <button type="button" aria-label="Close" className="grid size-11 place-items-center rounded-xl border border-line bg-well" onClick={() => menu.current?.close()}>
            <Icon name="close" />
          </button>
        </div>
        <nav aria-label="All pages" className="flex flex-col" onClick={() => menu.current?.close()}>
          <Links />
          <button type="button" className="flex min-h-11 items-center gap-3 rounded-[11px] px-3 text-[15px] font-medium text-mute hover:text-ink" onClick={() => setVoice(true)}><Icon name="mic" size={19} />Voice mode</button>
          <AccountRow />
        </nav>
      </dialog>
    </>
  );
}
