import type { ConceptInfo, Goal } from '@doneloop/shared';
import { useQuery } from '@tanstack/react-query';
import { lazy, Suspense } from 'react';
import { Link } from 'react-router';
import { api } from '../api.ts';
import { slugOf } from '../study.ts';
import { Panel, Pill, Skeleton } from './kit.tsx';

const EChart = lazy(() => import('./EChart.tsx'));
const COLUMN = 190;
const ROW = 84;
const ABOVE = 36;
const BELOW = 52;

/** Every concept that was tested, topic by topic, with a line to what it rests on. */
export function ConceptMap({ goal }: { goal: Goal }) {
  const all = useQuery({ queryKey: ['concepts'], queryFn: api.concepts }).data ?? [];
  if (!all.length) return null;
  const topics = goal.topics.flatMap((t, i) => {
    const mine = all.filter((c) => c.topicId === t.id);
    return mine.length ? [{ id: t.id, title: t.title, number: i + 1, mine }] : [];
  });
  // The drawing area has the same shape as the positions, so circles stay round, even with one topic or one row.
  const wide = Math.max(2, topics.length) * COLUMN;
  const deep = (Math.max(2, ...topics.map((t) => t.mine.length)) - 1) * ROW;
  const spot = new Map(topics.flatMap((t, x) => t.mine.map((c, y) => [c.id, { x: x * COLUMN, y: y * ROW }] as const)));
  const weak = all.filter((c) => c.state === 'weak').length;
  const name = (id: string) => all.find((c) => c.id === id)?.name;
  const rests = (c: ConceptInfo) => c.requires.flatMap((r) => name(r) ?? []);
  return (
    <Panel aria-labelledby="map">
      <h2 id="map" className="text-xl font-semibold">{`Concept map, ${all.length - weak} strong and ${weak} weak`}</h2>
      <p className="mt-1 flex flex-wrap gap-x-5 gap-y-1 text-sm text-mute">
        <span className="flex items-center gap-2"><span className="size-3.5 rounded-full bg-(--proven)" />Strong</span>
        <span className="flex items-center gap-2"><span className="size-3 rotate-45 bg-warn" />Weak</span>
        <span>An arrow points to what builds on it. Only concepts you were tested on are here.</span>
      </p>
      <div tabIndex={0} role="region" aria-label="Concept map. The same facts are in the list below." className="mt-3 overflow-x-auto">
        <div style={{ width: wide }}>
          <div aria-hidden="true" className="flex">{topics.map((t) => <span key={t.id} title={t.title} className="line-clamp-2 shrink-0 px-2 text-center text-sm font-semibold" style={{ width: COLUMN }}>{`${t.number}. ${t.title}`}</span>)}</div>
          <div style={{ height: deep + ABOVE + BELOW }}>
            <Suspense fallback={<Skeleton className="h-full" />}>
              <EChart className="h-full w-full" option={(colour) => ({
                tooltip: { confine: true, backgroundColor: colour('--solid'), borderColor: colour('--line'), textStyle: { color: colour('--ink') }, extraCssText: 'max-width:280px;white-space:normal' },
                series: [{
                  type: 'graph', layout: 'none', left: COLUMN / 2, right: COLUMN / 2, top: ABOVE, bottom: BELOW, roam: false, animation: false,
                  // Two unseen corners hold the scale.
                  data: [
                    ...[{ x: 0, y: 0 }, { x: wide - COLUMN, y: deep }].map((p, i) => ({ ...p, id: `corner${i}`, name: '', symbolSize: 0, label: { show: false }, tooltip: { show: false } })),
                    ...all.flatMap((c) => {
                      const at = spot.get(c.id);
                      return at ? [{ ...at, id: c.id, name: c.name, symbol: c.state === 'strong' ? 'circle' : 'diamond', symbolSize: c.state === 'strong' ? 18 : 22, itemStyle: { color: colour(c.state === 'strong' ? '--proven' : '--warn') } }] : [];
                    }),
                  ],
                  links: all.flatMap((c) => c.requires.filter((r) => spot.has(r)).map((r) => ({ source: r, target: c.id, tooltip: { show: false } }))),
                  edgeSymbol: ['none', 'arrow'], edgeSymbolSize: 8,
                  lineStyle: { color: colour('--plan-line'), width: 1.5, curveness: 0.18, opacity: 0.8 },
                  label: { show: true, position: 'bottom', color: colour('--ink'), fontSize: 13, width: COLUMN - 34, overflow: 'break', lineHeight: 16, textBorderColor: colour('--solid'), textBorderWidth: 4 },
                  emphasis: { focus: 'adjacency' },
                }],
              })} />
            </Suspense>
          </div>
        </div>
      </div>
      <details className="mt-3">
        <summary className="inline-flex min-h-11 cursor-pointer items-center font-semibold text-accent">Show as a list</summary>
        <ul>
          {topics.map((t) => (
            <li key={t.id} className="border-t border-line py-3">
              <Link to={`/prove/${slugOf(goal, t.id)}`} className="inline-block min-h-6 font-semibold text-accent">{t.title}</Link>
              <ul>{t.mine.map((c) => <li key={c.id} className="flex flex-wrap items-center gap-2 py-1.5">{c.name}<Pill tone={c.state === 'strong' ? 'ok' : 'warn'}>{c.state === 'strong' ? 'Strong' : 'Weak'}</Pill>{rests(c).length > 0 && <span className="text-sm text-mute">{`Rests on ${rests(c).join(', ')}`}</span>}</li>)}</ul>
            </li>
          ))}
        </ul>
      </details>
    </Panel>
  );
}
