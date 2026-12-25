import { useEffect, useRef } from 'react';
import type { Progress } from '../study.ts';

const MARBLES = 6;
/** One test tube per topic. Marbles are study finished. Liquid is proven understanding only, so studying never adds any. */
export function Vessels({ topics, selected, onSelect, proven = {} }: { topics: Progress['topics']; selected: string; onSelect: (id: string) => void; proven?: Record<string, number> }) {
  const room = useRef<HTMLDivElement>(null);
  const first = useRef(selected);
  // Many topics do not fit on a phone, so the rack scrolls and opens at the topic being studied.
  useEffect(() => {
    const at = room.current?.querySelector<HTMLElement>(`[data-topic="${first.current}"]`);
    if (at) room.current!.scrollLeft = at.offsetLeft - room.current!.clientWidth / 2;
  }, []);
  return (
    <div ref={room} className="rack-room">
    <div role="group" aria-label="Topics" className="rack">
      {topics.map((t) => {
        const p = proven[t.id];
        const marbles = t.done && Math.max(1, Math.round((t.done / t.planned) * Math.min(MARBLES, t.sessions)));
        return (
          <button
            key={t.id} data-topic={t.id} type="button" title={t.title} aria-pressed={selected === t.id} onClick={() => onSelect(t.id)} className="vessel"
            aria-label={`Topic ${t.number}, ${t.title}: ${t.finished} of ${t.sessions} study blocks done, ${p === undefined ? 'not assessed' : `best check ${p}%${t.passed ? ', proven' : ', not passed yet'}`}`}
          >
            <span className="tube">
              {p !== undefined && <span className="liquid" style={{ height: `${p}%` }} />}
              <span className="marbles">{Array.from({ length: marbles }, (_, k) => <span key={k} className="marble" />)}</span>
            </span>
            <span className={`vessel-n ${t.passed ? 'vessel-ok' : ''}`}>{t.passed ? `${t.number}\u2009✓` : t.number}</span>
          </button>
        );
      })}
    </div>
    </div>
  );
}
