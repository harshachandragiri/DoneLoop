import type { Figure as Data } from '@doneloop/shared';
import { lazy, Suspense } from 'react';
import { Skeleton } from './kit.tsx';

// The chart library is large, so it loads only when there is a chart.
const EChart = lazy(() => import('./EChart.tsx'));
const SERIES = ['--series-1', '--series-2', '--series-3'];
const number = (n: number) => n.toLocaleString('en-IN', { maximumFractionDigits: 2 });

/** Example figures of a lesson, where the AI gives the numbers, or `real` ones from the records. This only draws them. */
export function Figure({ data, real = false }: { data: Data; real?: boolean }) {
  const many = data.series.length > 1;
  // Long names do not fit under upright bars, so those bars lie down and every name can be read.
  const flat = data.kind === 'bar' && data.labels.some((l) => l.length > 10);
  const withUnit = (n: number) => `${number(n)}${data.unit ? (data.unit === '%' ? '%' : ` ${data.unit}`) : ''}`;
  return (
    <figure className={real ? 'm-0 w-full rounded-xl border border-line p-3' : 'm-0 mt-5 border-t border-line pt-4'}>
      <figcaption><span className="font-semibold">{data.title}</span><span className="block text-sm text-mute">{real ? `From your records${data.unit && data.unit !== '%' ? `, in ${data.unit}` : ''}` : `Example figures written by AI, not real data.${data.unit ? ` Shown in ${data.unit}.` : ''}`}</span></figcaption>
      <Suspense fallback={<Skeleton className="mt-3 h-64" />}>
        <EChart className="mt-3 h-64 w-full" height={flat ? Math.max(200, data.labels.length * (many ? 30 + data.series.length * 12 : 44) + 60) : undefined} option={(colour) => (data.kind === 'pie' ? {
          tooltip: { trigger: 'item', confine: true, formatter: `{b}: {c}${data.unit ? ` ${data.unit}` : ''} ({d}%)`, backgroundColor: colour('--solid'), borderColor: colour('--line'), textStyle: { color: colour('--ink') } },
          // Every slice carries its own name, so one colour with gaps is enough and nobody has to match a legend.
          series: [{ type: 'pie', radius: ['28%', '54%'], color: [colour('--series-1')], itemStyle: { borderColor: colour('--solid'), borderWidth: 3, borderRadius: 4 }, label: { color: colour('--ink'), fontSize: 13, alignTo: 'edge', edgeDistance: 2, minMargin: 6, width: 92, overflow: 'break', formatter: (p: { name: string; value: number }) => `${p.name}\n${withUnit(p.value)}` }, labelLine: { length: 8, length2: 8, lineStyle: { color: colour('--mute') } }, data: data.labels.map((name, i) => ({ name, value: data.series[0]!.values[i] })) }],
        } : {
          color: SERIES.map(colour),
          grid: { left: 4, right: flat && !many ? 40 : 12, top: many ? 40 : 24, bottom: 4, containLabel: true },
          ...(many && { legend: { top: 0, left: 0, icon: 'roundRect', itemWidth: 12, itemHeight: 12, textStyle: { color: colour('--mute'), fontSize: 14 } } }),
          tooltip: { trigger: 'axis', confine: true, axisPointer: { type: data.kind === 'line' ? 'line' : 'shadow' }, valueFormatter: (v: unknown) => withUnit(Number(v)), backgroundColor: colour('--solid'), borderColor: colour('--line'), textStyle: { color: colour('--ink') } },
          ...(flat ? {
            xAxis: { type: 'value', splitNumber: 4, axisLabel: { color: colour('--mute'), fontSize: 13, hideOverlap: true }, splitLine: { lineStyle: { color: colour('--line') } } },
            yAxis: { type: 'category', inverse: true, data: data.labels, axisTick: { show: false }, axisLine: { lineStyle: { color: colour('--line') } }, axisLabel: { color: colour('--mute'), fontSize: 13, interval: 0, overflow: 'break', width: 120, lineHeight: 15 } },
          } : {
            xAxis: { type: 'category', data: data.labels, boundaryGap: data.kind === 'bar', axisTick: { show: false }, axisLine: { lineStyle: { color: colour('--line') } }, axisLabel: { color: colour('--mute'), fontSize: 13, interval: 0, overflow: 'break', width: 90, hideOverlap: true } },
            yAxis: { type: 'value', axisLabel: { color: colour('--mute'), fontSize: 13 }, splitLine: { lineStyle: { color: colour('--line') } } },
          }),
          series: data.series.map((s) => (data.kind === 'line'
            ? { type: 'line', name: s.name, data: s.values, lineStyle: { width: 2 }, symbol: 'circle', symbolSize: 8 }
            : { type: 'bar', name: s.name, data: s.values, barMaxWidth: 34, barGap: '8%', itemStyle: { borderRadius: flat ? [0, 4, 4, 0] : [4, 4, 0, 0] }, label: { show: !many, position: flat ? 'right' : 'top', color: colour('--ink'), formatter: (p: { value: number }) => number(p.value) } })),
        })} />
      </Suspense>
      <details className="mt-2 text-sm">
        <summary className="inline-flex min-h-11 cursor-pointer items-center font-semibold text-accent">Show as a table</summary>
        <div tabIndex={0} role="region" aria-label={`${data.title}, as a table`} className="overflow-x-auto">
          <table className="w-full text-left tabular-nums">
            <thead><tr className="text-mute"><th scope="col" className="py-1 pr-4 font-medium">{data.unit || 'Item'}</th>{data.series.map((s) => <th key={s.name} scope="col" className="pr-4 font-medium">{s.name}</th>)}</tr></thead>
            <tbody>{data.labels.map((l, i) => <tr key={i} className="border-t border-line"><th scope="row" className="py-1.5 pr-4 font-medium">{l}</th>{data.series.map((s) => <td key={s.name} className="pr-4">{number(s.values[i]!)}</td>)}</tr>)}</tbody>
          </table>
        </div>
      </details>
    </figure>
  );
}
