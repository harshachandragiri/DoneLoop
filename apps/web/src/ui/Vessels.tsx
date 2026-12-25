import type { Goal } from '@doneloop/shared';

const MARBLES = 6;
/** One glass vessel per topic. Marbles are study sessions finished. Liquid is proven understanding only, so studying never adds any. */
export function Vessels({ goal, proven = {} }: { goal: Pick<Goal, 'topics' | 'sessions'>; proven?: Record<string, number> }) {
  return (
    <ol aria-label="Proof by topic" className="vessels m-0 flex list-none items-end gap-1 p-0 sm:gap-2 lg:gap-3">
      {goal.topics.map((t, i) => {
        const mine = goal.sessions.filter((s) => s.topicId === t.id && s.kind === 'learn');
        const done = mine.filter((s) => s.done).length;
        const p = proven[t.id];
        const marbles = done && Math.max(1, Math.round((done / mine.length) * Math.min(MARBLES, mine.length)));
        return (
          <li key={t.id} title={t.title} className="vessel min-w-0 flex-1" style={{ '--i': i } as React.CSSProperties}>
            <span className="sr-only">{`${t.title}: ${done} of ${mine.length} study sessions done, ${p === undefined ? 'not assessed' : `${p}% proven`}`}</span>
            <span aria-hidden="true" className="tube">
              {p !== undefined && <span className="liquid" style={{ height: `${p}%` }} />}
              <span className="marbles">{Array.from({ length: marbles }, (_, k) => <span key={k} className="orb marble" />)}</span>
            </span>
          </li>
        );
      })}
    </ol>
  );
}
