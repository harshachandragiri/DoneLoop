import { useEffect, useRef, useState, type ReactNode } from 'react';
import { duration, shortDay } from '../format.ts';
import type { Point } from '../study.ts';

const hours = (m: number) => `${Math.round(m / 6) / 10} h`;
/** A round axis top with at most four steps. */
function scale(max: number) {
  const step = [30, 60, 120, 180, 300, 600, 1200, 1800, 3000, 6000].find((s) => max / s <= 4) ?? 12_000;
  const top = Math.max(step, Math.ceil(max / step) * step);
  return { top, ticks: Array.from({ length: top / step + 1 }, (_, i) => i * step) };
}

export function Legend() {
  return (
    <p className="flex gap-5 text-sm text-mute">
      <span className="flex items-center gap-2"><span className="size-3 rounded-[3px] bg-(--done)" />Done</span>
      <span className="flex items-center gap-2"><span className="size-3 rounded-[3px] bg-(--planned)" />Planned</span>
    </p>
  );
}
export function Table({ points, label }: { points: Point[]; label: (day: string) => string }) {
  return (
    <details className="mt-3 text-sm print:hidden">
      <summary className="inline-flex min-h-9 cursor-pointer items-center font-semibold text-accent">Show as a table</summary>
      <div className="max-h-64 overflow-auto">
        <table className="w-full text-left tabular-nums">
          <thead><tr className="text-mute"><th className="py-1 font-medium">When</th><th className="font-medium">Planned</th><th className="font-medium">Done</th></tr></thead>
          <tbody>{points.map((p) => <tr key={p.day} className="border-t border-line"><td className="py-1.5">{label(p.day)}</td><td>{duration(p.planned)}</td><td>{duration(p.done)}</td></tr>)}</tbody>
        </table>
      </div>
    </details>
  );
}

/** Done in front of planned, on one scale, so a short day is visible at once. */
export function Bars({ points, name, label, tip, now }: { points: Point[]; name: string; label: (day: string) => ReactNode; tip: (day: string) => string; now?: string }) {
  const { top, ticks } = scale(Math.max(...points.map((p) => Math.max(p.planned, p.done)), 1));
  return (
    <div role="group" aria-label={name} className="relative h-56 pt-2 pb-8 pl-11">
      <div aria-hidden="true" className="absolute inset-x-0 top-2 bottom-8">
        {ticks.map((t) => (
          <span key={t} className="absolute right-0 left-11 border-t border-line" style={{ bottom: `${(100 * t) / top}%` }}>
            <span className="absolute -top-2.5 -left-11 w-9 text-right text-[13px] text-mute tabular-nums">{hours(t)}</span>
          </span>
        ))}
      </div>
      <ul className="relative flex h-full items-stretch">
        {points.map((p, i) => (
          <li key={p.day} tabIndex={0} aria-label={`${tip(p.day)}: ${duration(p.done)} done of ${duration(p.planned)} planned`} className="bar group relative flex min-w-0 flex-1 justify-center">
            <span className="absolute bottom-0 w-[min(62%,34px)] rounded-t-[4px] bg-(--planned)" style={{ height: `${(100 * p.planned) / top}%` }} />
            <span className="absolute bottom-0 w-[min(62%,34px)] rounded-t-[4px] bg-(--done)" style={{ height: `${(100 * p.done) / top}%` }} />
            {p.done > p.planned && p.planned > 0 && <span className="absolute w-[min(62%,34px)] border-t-2 border-solid" style={{ bottom: `${(100 * p.planned) / top}%`, borderColor: 'var(--solid)' }} />}
            <span aria-hidden="true" className={`absolute top-full mt-1.5 text-[13px] whitespace-nowrap ${p.day === now ? 'font-bold text-ink' : 'text-mute'} ${points.length > 8 && i % Math.ceil(points.length / 7) ? 'hidden' : ''}`}>{label(p.day)}</span>
            <span aria-hidden="true" className={`tip ${i < points.length / 3 ? 'left-0' : i < (points.length * 2) / 3 ? 'left-1/2 -translate-x-1/2' : 'right-0'}`}><strong className="block">{tip(p.day)}</strong>{duration(p.done)} done<br />{duration(p.planned)} planned</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

const H = 240;
const PAD = { left: 48, right: 74, top: 14, bottom: 28 };
/** Total hours: what the plan asks for against what was done. Done stops at today. */
export function Path({ points, today }: { points: Point[]; today: string }) {
  const box = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(640);
  const [at, setAt] = useState<number | null>(null);
  useEffect(() => {
    const ro = new ResizeObserver(([e]) => setWidth(Math.max(280, e!.contentRect.width)));
    ro.observe(box.current!);
    return () => ro.disconnect();
  }, []);
  const { top, ticks } = scale(Math.max(...points.map((p) => Math.max(p.planned, p.done)), 1));
  const x = (i: number) => PAD.left + (i / Math.max(1, points.length - 1)) * (width - PAD.left - PAD.right);
  const y = (m: number) => H - PAD.bottom - (m / top) * (H - PAD.top - PAD.bottom);
  const now = Math.max(0, points.findIndex((p) => p.day === today));
  const line = (list: Point[], k: 'planned' | 'done') => list.map((p, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)} ${y(p[k]).toFixed(1)}`).join('');
  const last = points.at(-1)!;
  const p = at === null ? null : points[at];
  const here = { x: x(now), y: y(points[now]!.done) };
  // Under the line when there is room above the dates, and to the left near the right edge.
  const under = points[now]!.done < points[now]!.planned && here.y + 20 < H - PAD.bottom;
  const flip = here.x + 130 > width;
  const move = (n: number) => setAt((v) => Math.min(points.length - 1, Math.max(0, (v ?? now) + n)));
  return (
    <div ref={box} className="relative">
      <svg
        role="img" tabIndex={0} width={width} height={H} viewBox={`0 0 ${width} ${H}`} className="block max-w-full"
        aria-label={`Total study. Today: ${duration(points[now]!.done)} done, ${duration(points[now]!.planned)} planned. The whole plan is ${duration(last.planned)}.`}
        onPointerMove={(e) => {
          const r = e.currentTarget.getBoundingClientRect();
          setAt(Math.min(points.length - 1, Math.max(0, Math.round(((e.clientX - r.left - PAD.left) / (width - PAD.left - PAD.right)) * (points.length - 1)))));
        }}
        onPointerLeave={() => setAt(null)} onBlur={() => setAt(null)}
        onKeyDown={(e) => {
          if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
            e.preventDefault();
            move(e.key === 'ArrowRight' ? 1 : -1);
          }
        }}
      >
        {ticks.map((t) => (
          <g key={t}>
            <line x1={PAD.left} x2={width - PAD.right} y1={y(t)} y2={y(t)} stroke="var(--line)" />
            <text x={PAD.left - 8} y={y(t) + 4} textAnchor="end" fontSize="13" fill="var(--mute)">{hours(t)}</text>
          </g>
        ))}
        {[0, points.length - 1].map((i) => <text key={i} x={x(i)} y={H - 6} textAnchor={i ? 'end' : 'start'} fontSize="13" fill="var(--mute)">{shortDay(points[i]!.day)}</text>)}
        <path d={line(points, 'planned')} fill="none" stroke="var(--plan-line)" strokeWidth="2" />
        <text x={x(points.length - 1) + 8} y={y(last.planned) + 4} fontSize="14" fill="var(--mute)">Planned</text>
        <path d={line(points.slice(0, now + 1), 'done')} fill="none" stroke="var(--done)" strokeWidth="3" strokeLinejoin="round" />
        <circle cx={x(now)} cy={y(points[now]!.done)} r="5.5" fill="var(--done)" stroke="var(--solid)" strokeWidth="2" />
        <text x={here.x + (flip ? -11 : 11)} y={here.y + (under ? 20 : -7)} textAnchor={flip ? 'end' : 'start'} fontSize="14" fontWeight="600" fill="var(--ink)" stroke="var(--solid)" strokeWidth="4" paintOrder="stroke">{`Done, ${duration(points[now]!.done)}`}</text>
        {at !== null && <line x1={x(at)} x2={x(at)} y1={PAD.top} y2={H - PAD.bottom} stroke="var(--mute)" />}
      </svg>
      {p && (
        <div aria-live="polite" className="tip tip-on" style={{ top: 8, left: Math.min(width - 170, x(at!) + 12) }}>
          <strong className="block">{shortDay(p.day)}</strong>
          {at! <= now && <>{duration(p.done)} done<br /></>}
          {duration(p.planned)} planned
        </div>
      )}
    </div>
  );
}
