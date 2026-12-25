import { useEffect } from 'react';

/** Moves the light on the glass with the pointer, and tilts the cards that ask for it. One listener for the whole page. */
export function useGlassLight() {
  useEffect(() => {
    if (!matchMedia('(hover: hover) and (pointer: fine)').matches || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    let frame = 0;
    let last: HTMLElement | null = null;
    const move = (e: PointerEvent) => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        document.documentElement.style.setProperty('--px', String((e.clientX / innerWidth - 0.5).toFixed(3)));
        document.documentElement.style.setProperty('--py', String((e.clientY / innerHeight - 0.5).toFixed(3)));
        const target = e.target instanceof Element ? e.target : null;
        const panel = target?.closest<HTMLElement>('.glass');
        if (panel) {
          const r = panel.getBoundingClientRect();
          panel.style.setProperty('--x', `${e.clientX - r.left}px`);
          panel.style.setProperty('--y', `${e.clientY - r.top}px`);
        }
        const card = target?.closest<HTMLElement>('.tilt') ?? null;
        if (last && last !== card) last.style.transform = '';
        last = card;
        if (card) {
          const r = card.getBoundingClientRect();
          card.style.transform = `perspective(800px) rotateX(${(-10 * ((e.clientY - r.top) / r.height - 0.5)).toFixed(1)}deg) rotateY(${(12 * ((e.clientX - r.left) / r.width - 0.5)).toFixed(1)}deg) translateZ(14px)`;
        }
      });
    };
    addEventListener('pointermove', move, { passive: true });
    return () => {
      cancelAnimationFrame(frame);
      removeEventListener('pointermove', move);
    };
  }, []);
}
