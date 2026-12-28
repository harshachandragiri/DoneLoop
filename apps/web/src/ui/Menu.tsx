import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { Icon, type IconName } from './kit.tsx';

/** A button that opens a short list of actions. Choosing one, clicking elsewhere or Escape closes it. */
export function Menu({ label, trigger, className = '', side = 'below', disabled = false, children }: { label: string; trigger: ReactNode; className?: string; side?: 'above' | 'below'; disabled?: boolean; children: ReactNode }) {
  const [open, setOpen] = useState(false);
  const [up, setUp] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const items = () => [...(root.current?.querySelectorAll<HTMLElement>('[role=menuitem]:not(:disabled)') ?? [])];
  // Near the bottom it opens upwards, clear of the bar that phones have there.
  useLayoutEffect(() => {
    if (!open) return setUp(false);
    const height = panel.current!.offsetHeight;
    const at = button.current!.getBoundingClientRect();
    if (at.bottom + height > innerHeight - 90 && at.top > height) setUp(true);
  }, [open]);
  useEffect(() => {
    if (!open) return;
    items()[0]?.focus();
    const away = (e: Event) => !root.current?.contains(e.target as Node) && setOpen(false);
    document.addEventListener('pointerdown', away);
    return () => document.removeEventListener('pointerdown', away);
  }, [open]);
  return (
    <div
      ref={root} className={`relative ${open ? 'z-30' : ''}`}
      onKeyDown={(e) => {
        if (!open) return;
        if (e.key === 'Escape') {
          // Only the menu closes, not the chat or dialog around it.
          e.preventDefault();
          e.stopPropagation();
          setOpen(false);
          button.current?.focus();
        }
        if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
          if (e.target instanceof HTMLSelectElement) return;
          e.preventDefault();
          const all = items();
          all[(all.indexOf(document.activeElement as HTMLElement) + (e.key === 'ArrowDown' ? 1 : all.length - 1)) % all.length]?.focus();
        }
      }}
      onBlur={(e) => e.relatedTarget && !e.currentTarget.contains(e.relatedTarget) && setOpen(false)}
    >
      <button ref={button} type="button" aria-label={label} aria-haspopup="menu" aria-expanded={open} disabled={disabled} className={className} onClick={() => setOpen(!open)}>{trigger}</button>
      {open && (
        <div ref={panel} role="menu" aria-label={label} onClick={(e) => (e.target as Element).closest('[role=menuitem]') && setOpen(false)} className={`absolute flex w-max max-w-[min(19rem,80vw)] min-w-44 flex-col rounded-2xl border border-line bg-solid p-1.5 text-left font-normal text-ink shadow-lg ${side === 'above' ? 'bottom-full left-0 mb-2' : `right-0 ${up ? 'bottom-full mb-1' : 'top-full mt-1'}`}`}>
          {children}
        </div>
      )}
    </div>
  );
}

const ITEM = 'flex min-h-11 w-full items-center gap-3 rounded-xl px-3 py-2 text-left text-[15px] font-medium hover:bg-tint focus-visible:bg-tint disabled:opacity-50';
export function MenuItem({ icon, note, bad = false, disabled, href, onClick, children }: { icon?: IconName; note?: string; bad?: boolean; disabled?: boolean; href?: string; onClick?: () => void; children: ReactNode }) {
  const inside = (
    <>
      {icon && <Icon name={icon} size={18} />}
      <span className="min-w-0"><span className="block">{children}</span>{note && <span className="block text-[13px] leading-snug font-normal text-mute">{note}</span>}</span>
    </>
  );
  if (href) return <a role="menuitem" href={href} download className={ITEM}>{inside}</a>;
  return <button type="button" role="menuitem" disabled={disabled} className={`${ITEM} ${bad ? 'text-bad' : ''}`} onClick={onClick}>{inside}</button>;
}
