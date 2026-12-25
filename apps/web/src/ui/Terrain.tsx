type Point = [number, number];

function ring(cx: number, cy: number, r: number, phase: number): string {
  const n = 9;
  const pts: Point[] = Array.from({ length: n }, (_, i) => {
    const a = (2 * Math.PI * i) / n;
    const k = r * (1 + 0.13 * Math.sin(2 * a + phase) + 0.08 * Math.sin(3 * a + phase * 2));
    return [cx + k * 1.35 * Math.cos(a), cy + k * Math.sin(a)];
  });
  const mid = (a: Point, b: Point): Point => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
  const f = (p: Point) => `${p[0].toFixed(0)} ${p[1].toFixed(0)}`;
  const at = (i: number) => pts[i % n]!;
  return `M${f(mid(at(n - 1), at(0)))}${pts.map((p, i) => `Q${f(p)} ${f(mid(p, at(i + 1)))}`).join('')}Z`;
}

const W = 1440;
const H = 960;
const LINES =
  Array.from({ length: 8 }, (_, i) => ring(W * 0.8, H * 0.16, W * (0.05 + 0.052 * i), 0.4 + i * 0.13)).join('') +
  Array.from({ length: 7 }, (_, i) => ring(W * 0.12, H * 0.88, W * (0.04 + 0.05 * i), 2 + i * 0.15)).join('');

/** Contour lines behind the glass, so the blur has something to refract. */
export function Terrain() {
  return (
    <>
    <svg aria-hidden="true" viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="xMidYMid slice" className="pointer-events-none fixed inset-0 -z-20 h-full w-full">
      <defs>
        {(['a', 'b'] as const).map((k) => (
          <radialGradient key={k} id={`glow-${k}`}>
            <stop offset="0" stopColor={`var(--glow-${k})`} />
            <stop offset="1" stopColor={`var(--glow-${k})`} stopOpacity="0" />
          </radialGradient>
        ))}
      </defs>
      <ellipse cx={W * 0.8} cy={H * 0.16} rx={W * 0.5} ry={W * 0.4} fill="url(#glow-a)" />
      <ellipse cx={W * 0.12} cy={H * 0.88} rx={W * 0.42} ry={W * 0.34} fill="url(#glow-b)" />
      <path d={LINES} fill="none" stroke="var(--ring)" strokeOpacity="var(--ring-opacity)" strokeWidth="1.2" />
    </svg>
    {/* Solid glass behind the panels gives the blur something real to bend. */}
    <div aria-hidden="true" className="scene">{['a', 'b', 'c', 'd'].map((k) => <span key={k} className={`orb float-${k}`} />)}</div>
    </>
  );
}
