import type { ButtonHTMLAttributes, HTMLAttributes, ReactNode } from 'react';
import { ApiError } from '../api.ts';

const PATHS = {
  home: 'M3 11l9-8 9 8v10h-6v-6H9v6H3z',
  calendar: 'M4 6h16v15H4zM4 11h16M8 3v5M16 3v5',
  doc: 'M6 3h8l5 5v13H6zM14 3v5h5',
  check: 'M4 12l5 5L20 6',
  pen: 'M4 20l1-5L16 4l4 4L9 19zM13 7l4 4',
  mic: 'M12 3a3 3 0 013 3v5a3 3 0 01-6 0V6a3 3 0 013-3zM5 11a7 7 0 0014 0M12 18v3',
  vessel: 'M7 3h10M8 3v15a4 4 0 008 0V3M8 12h8',
  rupee: 'M7 4h11M7 8.5h11M7 4h3.5a4.5 4.5 0 010 9H7l7.5 7.5',
  tower: 'M4 4h6v5H4zM14 4h6v5h-6zM9 15h6v5H9zM7 9v3h10V9M12 12v3',
  sliders: 'M4 7h9M19 7h1M4 17h1M11 17h9M16 4.5a2.5 2.5 0 100 5 2.5 2.5 0 000-5zM8 14.5a2.5 2.5 0 100 5 2.5 2.5 0 000-5z',
  sun: 'M12 8a4 4 0 100 8 4 4 0 000-8zM12 2v3M12 19v3M2 12h3M19 12h3M5 5l2 2M17 17l2 2M19 5l-2 2M7 17l-2 2',
  moon: 'M20 14A8 8 0 0110 4a8 8 0 1010 10z',
  menu: 'M4 7h16M4 12h16M4 17h16',
  send: 'M12 19V5M5 12l7-7 7 7',
  folder: 'M3 6h6l2 2h10v11H3z',
  search: 'M11 4a7 7 0 100 14 7 7 0 000-14zM16 16l5 5',
  upload: 'M12 16V4M7 9l5-5 5 5M4 20h16',
  chat: 'M4 5h16v11H11l-5 4v-4H4zM8 9h8M8 12.5h5',
  chart: 'M4 20h16M7 20v-7M12 20V5M17 20v-11',
  download: 'M12 4v12M7 11l5 5 5-5M4 20h16',
  people: 'M9 5a3.5 3.5 0 100 7 3.5 3.5 0 000-7zM2.5 20a6.5 6.5 0 0113 0M16 5.5a3.5 3.5 0 010 6M18 14.5a6.5 6.5 0 013.5 5.5',
  book: 'M5 4h13v16H7a2 2 0 01-2-2zM5 18a2 2 0 012-2h11M9 8h5',
  building: 'M5 21V4h10v17M15 9h4v12M3 21h18M8 8h4M8 12h4M8 16h4',
  person: 'M12 4a4 4 0 100 8 4 4 0 000-8zM4 21a8 8 0 0116 0',
  retry: 'M20 11a8 8 0 10-2 6M20 4v7h-7',
  flag: 'M5 21V4h13l-3 4 3 4H5',
  stop: 'M7 7h10v10H7z',
  logout: 'M14 4H5v16h9M10 12h11M17 8l4 4-4 4',
  sound: 'M4 10v4h4l5 4V6L8 10zM16 9a4 4 0 010 6M18.5 6.5a8 8 0 010 11',
  left: 'M15 5l-7 7 7 7',
  right: 'M9 5l7 7-7 7',
  plus: 'M12 5v14M5 12h14',
  more: 'M4 12a1 1 0 102 0 1 1 0 10-2 0M11 12a1 1 0 102 0 1 1 0 10-2 0M18 12a1 1 0 102 0 1 1 0 10-2 0',
  close: 'M6 6l12 12M18 6L6 18',
} as const;
export type IconName = keyof typeof PATHS;

export function Icon({ name, size = 20 }: { name: IconName; size?: number }) {
  return (
    <svg aria-hidden="true" width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" className="shrink-0">
      <path d={PATHS[name]} />
    </svg>
  );
}

const BUTTON = 'inline-flex min-h-11 items-center justify-center gap-2 rounded-xl px-4.5 text-[15px] leading-none font-semibold transition-[filter] hover:brightness-110 disabled:opacity-60';
const KINDS = {
  primary: 'bg-accent text-on-accent',
  secondary: 'border border-line bg-well text-ink',
};
export function Button({ kind = 'primary', busy = false, className = '', children, ...rest }: ButtonHTMLAttributes<HTMLButtonElement> & { kind?: keyof typeof KINDS; busy?: boolean }) {
  return (
    <button type="button" {...rest} disabled={busy || rest.disabled} aria-busy={busy} className={`${BUTTON} ${KINDS[kind]} ${className}`}>
      {children}
    </button>
  );
}

export function Panel({ className = '', ...rest }: HTMLAttributes<HTMLElement>) {
  return <section {...rest} className={`glass p-5 sm:p-6 ${className}`} />;
}

const TONES = {
  accent: 'bg-tint text-accent',
  ok: 'bg-ok-tint text-ok',
  warn: 'bg-warn-tint text-warn',
  bad: 'bg-bad-tint text-bad',
};
export function Pill({ tone, children }: { tone: keyof typeof TONES; children: ReactNode }) {
  return <span className={`inline-flex shrink-0 items-center rounded-lg px-2.5 pt-1.5 pb-1 text-[13px] leading-tight font-semibold ${TONES[tone]}`}>{children}</span>;
}

export function PageHeader({ title, children, action }: { title: string; children?: ReactNode; action?: ReactNode }) {
  const text = (
    <>
      <h1 className="m-0 first-letter:uppercase text-[27px] leading-[1.1] font-bold tracking-[-0.01em] sm:text-[34px]">{title}</h1>
      {children && <p className="mt-1.5 max-w-[68ch] text-mute">{children}</p>}
    </>
  );
  return action ? <header className="flex items-start justify-between gap-4"><div className="min-w-0">{text}</div>{action}</header> : <header>{text}</header>;
}

export function Skeleton({ className = 'h-24' }: { className?: string }) {
  return (
    <div role="status" className={`animate-pulse rounded-2xl bg-well ${className}`}>
      <span className="sr-only">Loading</span>
    </div>
  );
}

export function ErrorNote({ error, onRetry }: { error: Error; onRetry?: () => void }) {
  const ref = error instanceof ApiError ? error.correlationId : undefined;
  return (
    <div role="alert" className="rounded-xl bg-bad-tint p-4">
      <p className="font-semibold text-bad">{error.message}</p>
      {ref && <p className="mt-1 text-sm break-all text-mute">Reference: {ref}</p>}
      {onRetry && (
        <Button kind="secondary" className="mt-3" onClick={onRetry}>
          Try again
        </Button>
      )}
    </div>
  );
}
