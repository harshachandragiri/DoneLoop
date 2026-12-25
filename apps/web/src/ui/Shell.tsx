import { useEffect, useRef, useState } from 'react';
import { Assistant } from './Assistant.tsx';
import { useGlassLight } from './light.ts';
import { NavLink, Outlet, useLocation } from 'react-router';
import { Icon, type IconName } from './kit.tsx';
import { Terrain } from './Terrain.tsx';

interface Item {
  to: string;
  label: string;
  short: string;
  icon: IconName;
}
export const NAV: Item[] = [
  { to: '/', label: 'Overview', short: 'Home', icon: 'home' },
  { to: '/schedule', label: 'My Schedule', short: 'Plan', icon: 'calendar' },
  { to: '/documents', label: 'Documents', short: 'Docs', icon: 'doc' },
  { to: '/teach-back', label: 'Teach back', short: 'Teach', icon: 'mic' },
  { to: '/quiz', label: 'Quiz', short: 'Quiz', icon: 'check' },
  { to: '/control-tower', label: 'Control Tower', short: 'Tower', icon: 'tower' },
  { to: '/settings', label: 'Settings', short: 'Settings', icon: 'sliders' },
];

function ThemeButton() {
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
  return NAV.map((n) => (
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

export function Shell() {
  const menu = useRef<HTMLDialogElement>(null);
  const chat = useRef<HTMLDialogElement>(null);
  const { pathname } = useLocation();
  useGlassLight();
  useEffect(() => {
    menu.current?.close();
    chat.current?.close();
    window.scrollTo(0, 0);
    document.title = `${NAV.find((n) => n.to === pathname)?.label ?? (pathname === '/goal' ? 'Your goal' : 'Page not found')} | DoneLoop`;
  }, [pathname]);

  return (
    <>
      <Terrain />
      <a href="#main" className="sr-only z-20 rounded-lg bg-accent p-3 text-on-accent focus:not-sr-only focus:fixed focus:top-3 focus:left-3">
        Skip to content
      </a>
      <div className="mx-auto flex max-w-[1760px] flex-col gap-5 p-4 pb-40 lg:flex-row lg:items-start lg:p-5 lg:pb-5">
        <nav aria-label="Main" className="glass sticky top-5 hidden h-[calc(100dvh-2.5rem)] w-[92px] shrink-0 flex-col items-stretch gap-1 overflow-y-auto p-2 lg:flex">
          <NavLink to="/" aria-label="DoneLoop, overview" className="mx-auto mt-1 mb-2 grid size-12 place-items-center text-accent"><Icon name="vessel" size={30} /></NavLink>
          {NAV.map((n) => (
            <NavLink key={n.to} to={n.to} end={n.to === '/'} className={({ isActive }) => `rail flex min-h-15 flex-col items-center justify-center gap-1 rounded-2xl text-center text-[13px] leading-tight font-semibold ${isActive ? 'rail-on text-ink' : 'text-mute hover:text-ink'}`}>
              <Icon name={n.icon} size={21} />
              {n.short}
            </NavLink>
          ))}
          <div className="mt-auto grid place-items-center pt-2 pb-1"><ThemeButton /></div>
        </nav>
        <div className="flex items-center justify-between lg:hidden">
          <Brand />
          <ThemeButton />
        </div>
        <main id="main" tabIndex={-1} className="flex min-w-0 flex-1 flex-col gap-5 outline-none lg:pt-1.5">
          <Outlet />
        </main>
        <aside aria-label="Assistant" className="glass sticky top-5 hidden h-[calc(100dvh-2.5rem)] w-[380px] shrink-0 p-4 xl:block 2xl:w-[420px]"><Assistant /></aside>
      </div>

      <button type="button" className="fixed right-4 bottom-[calc(max(0.75rem,env(safe-area-inset-bottom))+5rem)] z-10 inline-flex min-h-13 items-center gap-2.5 rounded-full bg-accent py-2 pr-5 pl-3 font-semibold text-on-accent shadow-lg lg:bottom-5 xl:hidden" onClick={() => chat.current?.showModal()}>
        <span className="orb size-7" aria-hidden="true" />Ask
      </button>
      <dialog ref={chat} aria-label="Assistant" className="m-0 mt-auto ml-auto h-[88dvh] w-full max-w-none rounded-t-3xl border border-line bg-solid p-4 text-ink backdrop:bg-black/60 lg:mr-5 lg:mb-5 lg:w-[420px] lg:rounded-3xl" onClick={(e) => e.target === e.currentTarget && chat.current?.close()}>
        <div className="flex h-full flex-col">
          <button type="button" className="min-h-9 self-center px-4 text-sm font-semibold text-mute" onClick={() => chat.current?.close()}>Close</button>
          <div className="min-h-0 flex-1"><Assistant /></div>
        </div>
      </dialog>

      <nav aria-label="Main" className="glass fixed inset-x-3 bottom-[max(0.75rem,env(safe-area-inset-bottom))] z-10 grid grid-cols-5 p-1.5 lg:hidden">
        {NAV.slice(0, 4).map((n) => (
          <NavLink
            key={n.to}
            to={n.to}
            end={n.to === '/'}
            className={({ isActive }) => `flex min-h-13 flex-col items-center justify-center gap-1 rounded-xl text-[13px] leading-none font-semibold ${isActive ? 'bg-tint text-ink' : 'text-mute'}`}
          >
            <Icon name={n.icon} />
            {n.short}
          </NavLink>
        ))}
        <button type="button" className="flex min-h-13 flex-col items-center justify-center gap-1 rounded-xl text-[13px] leading-none font-semibold text-mute" onClick={() => menu.current?.showModal()}>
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
        </nav>
      </dialog>
    </>
  );
}
