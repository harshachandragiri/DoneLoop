import { useRef, useState } from 'react';
import { Icon } from './kit.tsx';

const KEY = 'dl-edge';
const stored = () => {
  try {
    const n = Number(localStorage.getItem(KEY) ?? 0.5);
    return n >= 0 && n <= 1 ? n : 0.5;
  } catch {
    return 0.5;
  }
};
/** A handle on the right edge that opens the chat. It slides up and down, never sideways, and remembers its place. */
export function Edge({ onOpen }: { onOpen: () => void }) {
  const [at, setAt] = useState(stored);
  const [dragging, setDragging] = useState(false);
  const drag = useRef<{ y: number; from: number; moved: boolean } | null>(null);
  const place = (n: number) => {
    const v = Math.min(1, Math.max(0, n));
    setAt(v);
    try {
      localStorage.setItem(KEY, String(v));
    } catch {
      // Storage can be blocked. The handle still moves for this visit.
    }
  };
  return (
    <button
      type="button" aria-label="Open chat. Drag, or press the up and down arrows, to move this button."
      className={`edge ${dragging ? 'edge-drag' : ''}`} style={{ '--at': at } as React.CSSProperties}
      onPointerDown={(e) => {
        e.currentTarget.setPointerCapture(e.pointerId);
        drag.current = { y: e.clientY, from: at, moved: false };
      }}
      onPointerMove={(e) => {
        const d = drag.current;
        if (!d) return;
        const by = e.clientY - d.y;
        if (!d.moved && Math.abs(by) < 6) return;
        d.moved = true;
        setDragging(true);
        place(d.from + by / Math.max(1, innerHeight - 200));
      }}
      onPointerUp={() => setDragging(false)}
      onPointerCancel={() => {
        drag.current = null;
        setDragging(false);
      }}
      onClick={() => {
        // The browser sends a click after a drag too. That one must not open the chat.
        const moved = drag.current?.moved;
        drag.current = null;
        if (!moved) onOpen();
      }}
      onKeyDown={(e) => {
        if (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') return;
        e.preventDefault();
        place(at + (e.key === 'ArrowUp' ? -0.06 : 0.06));
      }}
    >
      <Icon name="chat" size={24} />
    </button>
  );
}
