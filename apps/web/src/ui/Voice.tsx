import type { Say } from '@doneloop/shared';
import { useEffect, useRef, useState } from 'react';
import type { api } from '../api.ts';
import { hush, speak, useRecorder } from '../speech.ts';
import { Button, Icon } from './kit.tsx';

/** Speech goes into the text box, so the learner can correct it before sending. */
export function Mic({ onText, compact = false, disabled, write, onActive }: { onText: (text: string) => void; compact?: boolean; disabled?: boolean; write?: typeof api.listen; onActive?: (on: boolean) => void }) {
  const r = useRecorder(onText, undefined, write);
  const active = r.state !== 'idle';
  useEffect(() => onActive?.(active), [active, onActive]);
  const on = r.state === 'recording';
  const busy = r.state === 'starting' || r.state === 'writing';
  const act = () => (on ? r.stop() : void r.start());
  const clock = `${Math.floor(r.seconds / 60)}:${String(r.seconds % 60).padStart(2, '0')}`;
  const ring = on ? { boxShadow: `0 0 0 ${3 + r.level * 9}px var(--bad-tint)` } : undefined;
  const status = on ? `Listening, ${clock}` : r.state === 'writing' ? 'Writing down what you said' : '';
  if (compact)
    return (
      <>
        <span role="status" className="sr-only">{status || r.error}</span>
        {(on || r.error) && <span aria-hidden="true" className={`absolute right-0 bottom-full mb-2 max-w-full rounded-lg bg-solid px-3 py-2 text-sm shadow ${r.error && !on ? 'text-bad' : 'text-mute'}`}>{on ? status : r.error}</span>}
        <button type="button" aria-label={on ? 'Stop and write it down' : 'Speak'} aria-pressed={on} disabled={busy || disabled} onClick={act} style={ring} className={`grid size-11 shrink-0 place-items-center rounded-xl disabled:opacity-50 ${on ? 'bg-bad-tint text-bad' : 'text-mute hover:text-ink'}`}>
          <Icon name={on ? 'stop' : 'mic'} />
        </button>
      </>
    );
  return (
    <div className="flex flex-wrap items-center gap-3">
      <Button kind={on ? 'secondary' : 'primary'} busy={busy} disabled={disabled} onClick={act} style={ring}><Icon name={on ? 'stop' : 'mic'} />{on ? 'Stop' : r.state === 'writing' ? 'Writing it down' : 'Speak'}</Button>
      <span role="status" className="text-[15px] text-mute">{status || 'Any Indian language, English or a mix.'}</span>
      {r.error && <p role="alert" className="w-full text-[15px] text-bad">{r.error}</p>}
    </div>
  );
}

export function ReadAloud({ text, language, className = '' }: { text: string; language?: Say['language']; className?: string }) {
  const [state, setState] = useState<'off' | 'on' | 'failed'>('off');
  /** Only its own reading stops when the button goes away. The interview takes the button away just as its own voice begins. */
  const mine = useRef(false);
  useEffect(() => () => {
    if (mine.current) hush();
  }, []);
  return (
    <button
      type="button" className={`inline-flex min-h-11 items-center gap-2 font-semibold text-accent ${className}`}
      onClick={() => {
        if (state === 'on') return hush();
        setState('on');
        mine.current = true;
        const done = (now: 'off' | 'failed') => () => {
          mine.current = false;
          setState(now);
        };
        speak(text, language).then(done('off'), done('failed'));
      }}
    >
      <Icon name={state === 'on' ? 'stop' : 'sound'} size={18} />
      {state === 'on' ? 'Stop reading' : state === 'failed' ? 'Could not read it. Try again' : 'Read aloud'}
    </button>
  );
}
