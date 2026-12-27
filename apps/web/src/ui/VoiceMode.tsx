import { useEffect, useRef, useState, type CSSProperties } from 'react';
import { Link } from 'react-router';
import { useAssist } from '../assist.tsx';
import { hush, speak, useRecorder } from '../speech.ts';
import { Choices, Preview, type Act } from './Assistant.tsx';
import { Icon } from './kit.tsx';
import { useWide } from './Shell.tsx';

const LEAVE = /^(stop listening|(stop|close|exit|end|leave) voice( mode)?|bye|goodbye|good bye|bas|बस|बंद करो|band karo)[.!।\s]*$/i;
/** Long answers stay on the screen. Only the start is spoken, up to the end of a sentence. */
function brief(text: string) {
  const t = text.replace(/\s+/g, ' ').trim();
  if (t.length <= 420) return t;
  const cut = t.slice(0, 420);
  const end = Math.max(cut.lastIndexOf('. '), cut.lastIndexOf('। '), cut.lastIndexOf('? '));
  return end > 80 ? cut.slice(0, end + 1) : `${cut.slice(0, cut.lastIndexOf(' '))}.`;
}

/** Talk hands-free: it listens until you pause, acts or asks, answers aloud, then listens again. */
export function VoiceMode({ rail = 92 }: { rail?: number }) {
  const { send, messages, busy, held, setVoice, chat, setChat, stage } = useAssist();
  const wide = useWide();
  const [phase, setPhase] = useState<'listening' | 'working' | 'speaking' | 'paused'>('listening');
  const [heard, setHeard] = useState('');
  const [quiet, setQuiet] = useState(false);
  // The recorder and the voice finish later, so they need the newest `send`, which knows the open preview.
  const latest = useRef(send);
  latest.current = send;
  const turn = useRef(0);
  const dropped = useRef(false);
  const [from] = useState(() => messages.at(-1)?.id ?? 0);

  const recorder = useRecorder(() => {}, (text) => void handle(text));
  const listen = () => {
    turn.current++;
    hush();
    setPhase('listening');
    void recorder.start();
  };
  async function handle(text: string) {
    if (dropped.current) {
      dropped.current = false;
      return;
    }
    if (!text) return setPhase('paused');
    setHeard(text);
    if (LEAVE.test(text)) return setVoice(false);
    const mine = ++turn.current;
    setPhase('working');
    const reply = await latest.current(text.slice(0, 600), true);
    await say(reply, mine);
  }
  async function say(reply: string, mine: number) {
    if (mine !== turn.current) return;
    setPhase('speaking');
    setQuiet(false);
    if (reply) await speak(brief(reply)).catch(() => mine === turn.current && setQuiet(true));
    if (mine === turn.current) listen();
  }
  const first = useRef(listen);
  useEffect(() => {
    // Waits a moment, so a quick unmount never opens the microphone twice.
    const t = setTimeout(() => first.current(), 50);
    return () => {
      clearTimeout(t);
      turn.current = -1e9;
      hush();
    };
  }, []);

  /** A tapped choice goes the same way as a spoken one: do it, say what came of it, listen again. */
  const act: Act = (run) => {
    const mine = ++turn.current;
    hush();
    // What was half said before the tap is not a new request.
    dropped.current = recorder.state !== 'idle';
    recorder.stop();
    setPhase('working');
    void run().then((reply) => say(reply, mine));
  };

  const box = useRef<HTMLElement>(null);
  useEffect(() => {
    const root = document.documentElement.style;
    const watch = new ResizeObserver(() => root.setProperty('--voice-room', `${box.current?.offsetHeight ?? 0}px`));
    if (box.current) watch.observe(box.current);
    return () => {
      watch.disconnect();
      root.removeProperty('--voice-room');
    };
  }, []);

  const waiting = messages.find((m) => m.id === held);
  const last = messages.findLast((m) => m.from === 'assistant' && m.id > from);
  // One thing in one place: beside an open chat, only what still needs a decision is shown here.
  const beside = stage || (chat && wide);
  const shown = waiting ?? (beside ? undefined : last);
  const settled = shown && !waiting && shown.proposal && shown.state !== 'open' && shown.state !== 'saving';
  const status = recorder.error && phase !== 'speaking' && phase !== 'working' ? recorder.error : { listening: recorder.state === 'writing' ? 'Writing down what you said' : recorder.state === 'recording' ? (waiting ? 'Listening for your decision' : 'Listening. Pause when you finish') : 'Starting the microphone', working: busy ?? 'Looking into it', speaking: 'Speaking. Tap to interrupt', paused: 'Tap the microphone when you want to talk' }[phase];
  const tap = () => (phase === 'listening' && recorder.state === 'recording' ? recorder.stop() : listen());
  const blocked = phase === 'working' || recorder.state === 'writing' || recorder.state === 'starting';
  return (
    <section ref={box} aria-label="Voice mode" style={{ '--rail': `${rail}px` } as CSSProperties} className="fixed inset-x-3 bottom-[calc(max(0.75rem,env(safe-area-inset-bottom))+5.25rem)] z-20 mx-auto flex max-h-[68dvh] max-w-[620px] flex-col rounded-3xl border border-line bg-solid shadow-2xl lg:right-[calc(var(--chat-room,0px)+1rem)] lg:bottom-6 lg:left-[calc(var(--rail)+1rem)] print:hidden">
      <div className="flex shrink-0 items-center gap-4 p-4 sm:px-5">
        <button
          type="button" onClick={tap} disabled={blocked} aria-label={phase === 'listening' && recorder.state === 'recording' ? 'I have finished speaking' : phase === 'speaking' ? 'Interrupt and speak' : 'Speak'}
          style={recorder.state === 'recording' ? { boxShadow: `0 0 0 ${4 + recorder.level * 14}px var(--tint)` } : undefined}
          className={`grid size-14 shrink-0 place-items-center rounded-full bg-accent text-on-accent transition-shadow ${blocked ? 'animate-pulse' : ''}`}
        >
          <Icon name={phase === 'speaking' ? 'sound' : 'mic'} size={26} />
        </button>
        <div className="min-w-0 flex-1">
          <p role="status" className="font-semibold">{status}</p>
          <p className="truncate text-[15px] text-mute">{heard ? `You said: ${heard}` : waiting ? 'Say it, or tap below' : 'Try “open my progress” or “what should I do next?”'}</p>
        </div>
        <button type="button" aria-label="End voice mode" className="grid size-11 shrink-0 place-items-center self-start rounded-xl border border-line bg-well" onClick={() => setVoice(false)}><Icon name="close" /></button>
      </div>
      {shown && (
        <div key={shown.id} className="arrive flex min-h-0 flex-col items-start gap-3 overflow-y-auto border-t border-line p-4 sm:px-5">
          {waiting && <p className="text-sm font-semibold text-accent">{waiting.proposal ? 'Your decision' : 'One question for you'}</p>}
          <p className={`text-lg leading-snug ${shown.failed ? 'text-bad' : ''}`}>{shown.text.replace(/\*\*/g, '')}</p>
          {settled && <p className="flex items-center gap-2 text-[15px] text-mute"><Icon name={shown.state === 'done' ? 'check' : 'close'} size={16} />{`${shown.proposal!.title}: ${shown.state === 'done' ? 'done' : 'left as it was'}. It is in the chat.`}</p>}
          {waiting && <Choices m={waiting} act={act} />}
          {waiting?.proposal && <Preview m={waiting} act={act} />}
          {!shown.proposal && shown.links && shown.links.length > 0 && <div className="flex flex-wrap gap-2">{shown.links.map((l) => <Link key={l.to} to={l.to} className="chip inline-flex min-h-11 items-center rounded-xl border border-line px-3.5 font-semibold text-accent">{`Open ${l.label}`}</Link>)}</div>}
          {!beside && !waiting && <button type="button" className="min-h-11 font-semibold text-accent" onClick={() => { if (!wide) setVoice(false); setChat(true); }}>See it in the chat</button>}
        </div>
      )}
      {quiet && <p className="shrink-0 px-5 pb-4 text-sm text-mute">The voice is not available right now, so read the answer on the screen.</p>}
    </section>
  );
}
