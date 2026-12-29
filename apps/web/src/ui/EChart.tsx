import { BarChart, GraphChart, LineChart, PieChart } from 'echarts/charts';
import { GridComponent, LegendComponent, TooltipComponent } from 'echarts/components';
import { init, use, type EChartsCoreOption } from 'echarts/core';
import { SVGRenderer } from 'echarts/renderers';
import { useEffect, useRef } from 'react';

use([BarChart, LineChart, PieChart, GraphChart, GridComponent, LegendComponent, TooltipComponent, SVGRenderer]);

/** Reads a colour of the current theme, such as "--ink". */
export type Colour = (name: string) => string;

/** Draws again when the theme or the width changes. The picture is decoration for a screen reader: every chart has a table beside it. */
export default function EChart({ option, className, height }: { option: (colour: Colour) => EChartsCoreOption; className: string; height?: number }) {
  const box = useRef<HTMLDivElement>(null);
  const latest = useRef(option);
  latest.current = option;
  useEffect(() => {
    const chart = init(box.current!, null, { renderer: 'svg' });
    const draw = () => {
      const css = getComputedStyle(document.documentElement);
      chart.setOption({ animation: !matchMedia('(prefers-reduced-motion: reduce)').matches, textStyle: { fontFamily: css.getPropertyValue('--font-sans') || 'sans-serif' }, ...latest.current((n) => css.getPropertyValue(n).trim()) }, true);
    };
    draw();
    const size = new ResizeObserver(() => chart.resize());
    size.observe(box.current!);
    const theme = new MutationObserver(draw);
    theme.observe(document.documentElement, { attributeFilter: ['data-theme'] });
    return () => {
      size.disconnect();
      theme.disconnect();
      chart.dispose();
    };
  }, []);
  return <div ref={box} aria-hidden="true" className={className} style={{ height }} />;
}
