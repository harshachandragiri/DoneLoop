import { useEffect, useRef, useState } from 'react';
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
  const { pathname } = useLocation();
  useEffect(() => {
    menu.current?.close();
    window.scrollTo(0, 0);
    document.title = `${NAV.find((n) => n.to === pathname)?.label ?? (pathname === '/goal' ? 'Your goal' : 'Page not found')} | DoneLoop`;
  }, [pathname]);

  return (
    <>
      <Terrain />
      <a href="#main" className="sr-only z-20 rounded-lg bg-accent p-3 text-on-accent focus:not-sr-only focus:fixed focus:top-3 focus:left-3">
        Skip to content
      </a>
      <div className="mx-auto flex max-w-[1480px] flex-col gap-5 p-4 pb-28 lg:flex-row lg:items-start lg:p-5">
        <nav aria-label="Main" className="glass sticky top-5 hidden w-56 shrink-0 flex-col gap-0.5 px-3 py-4 lg:flex">
          <div className="flex items-center justify-between pb-3 pl-3">
            <Brand />
          </div>
          <Links />
          <div className="mt-3 flex justify-between border-t border-line pt-3 pl-3">
            <span className="self-center text-sm text-mute">Theme</span>
            <ThemeButton />
          </div>
        </nav>
        <div className="flex items-center justify-between lg:hidden">
          <Brand />
          <ThemeButton />
        </div>
        <main id="main" tabIndex={-1} className="flex min-w-0 flex-1 flex-col gap-5 outline-none lg:pt-1.5">
          <Outlet />
        </main>
      </div>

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
