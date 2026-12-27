import { useSearchParams } from 'react-router';

export type Tab<K extends string> = readonly [key: K, label: string, count?: number];
/** The open tab is in the address, so the back button and a shared link both work. */
export function useTab<K extends string>(tabs: readonly Tab<K>[], name = 'tab'): [K, (k: K) => void] {
  const [params, setParams] = useSearchParams();
  const now = tabs.find(([k]) => k === params.get(name))?.[0] ?? tabs[0]![0];
  return [now, (k) => setParams((p) => { const n = new URLSearchParams(p); if (k === tabs[0]![0]) n.delete(name); else n.set(name, k); return n; }, { preventScrollReset: true })];
}
export function Tabs<K extends string>({ tabs, now, onPick, label }: { tabs: readonly Tab<K>[]; now: K; onPick: (k: K) => void; label: string }) {
  return (
    <div role="tablist" aria-label={label} className="flex gap-1 overflow-x-auto border-b border-line [scrollbar-width:none]"
      onKeyDown={(e) => {
        const move = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0;
        if (!move) return;
        const next = tabs[(tabs.findIndex(([k]) => k === now) + move + tabs.length) % tabs.length]![0];
        onPick(next);
        e.currentTarget.querySelector<HTMLElement>(`[data-tab="${next}"]`)?.focus();
      }}>
      {tabs.map(([k, text, n]) => (
        <button key={k} type="button" role="tab" data-tab={k} aria-selected={k === now} tabIndex={k === now ? 0 : -1} onClick={() => onPick(k)}
          className="-mb-px inline-flex min-h-11 shrink-0 items-center gap-2 border-b-2 border-transparent px-3.5 text-[15px] font-medium text-mute hover:text-ink aria-selected:border-accent aria-selected:font-semibold aria-selected:text-ink">
          {text}{n !== undefined && <span className="rounded-md bg-well px-1.5 text-[13px]">{n}</span>}
        </button>
      ))}
    </div>
  );
}
