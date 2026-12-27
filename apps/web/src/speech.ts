import type { Say } from '@doneloop/shared';
import { useCallback, useEffect, useRef, useState } from 'react';
import { api } from './api.ts';

const RATE = 16_000;
/** The speech service takes up to 30 seconds at a time. */
const PIECE = 25;
const MOST = 180;

/** Averages neighbouring samples down to 16 kHz, then writes a plain WAV file. */
export function toWav(samples: Float32Array, from: number): Blob {
  const ratio = from / RATE;
  const n = Math.floor(samples.length / ratio);
  const out = new DataView(new ArrayBuffer(44 + n * 2));
  const word = (at: number, s: string) => [...s].forEach((c, i) => out.setUint8(at + i, c.charCodeAt(0)));
  word(0, 'RIFF');
  out.setUint32(4, 36 + n * 2, true);
  word(8, 'WAVEfmt ');
  out.setUint32(16, 16, true);
  out.setUint16(20, 1, true);
  out.setUint16(22, 1, true);
  out.setUint32(24, RATE, true);
  out.setUint32(28, RATE * 2, true);
  out.setUint16(32, 2, true);
  out.setUint16(34, 16, true);
  word(36, 'data');
  out.setUint32(40, n * 2, true);
  for (let i = 0; i < n; i++) {
    const a = Math.floor(i * ratio);
    const b = Math.max(a + 1, Math.floor((i + 1) * ratio));
    let sum = 0;
    for (let k = a; k < b; k++) sum += samples[k] ?? 0;
    out.setInt16(44 + i * 2, Math.max(-1, Math.min(1, sum / (b - a))) * 0x7fff, true);
  }
  return new Blob([out.buffer as ArrayBuffer], { type: 'audio/wav' });
}

const WORKLET = `registerProcessor('take', class extends AudioWorkletProcessor { process(i) { if (i[0][0]) this.port.postMessage(i[0][0].slice()); return true; } });`;
type State = 'idle' | 'starting' | 'recording' | 'writing';

/** In hands-free use, this much silence ends the turn, and this long without a word gives up. */
const PAUSE = 1.3;
const PATIENCE = 10;

/**
 * Records the microphone and hands over text, piece by piece. The recording itself is never kept.
 * With `onEnd`, it stops by itself when the speaker pauses, then hands over everything that was said. Silence is never sent.
 */
export function useRecorder(onText: (text: string) => void, onEnd?: (text: string) => void, write: typeof api.listen = api.listen, wait: { pause: number; patience: number } = { pause: PAUSE, patience: PATIENCE }) {
  const [state, setState] = useState<State>('idle');
  const [seconds, setSeconds] = useState(0);
  const [level, setLevel] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const take = useRef(onText);
  take.current = onText;
  const hear = useRef(write);
  hear.current = write;
  const end = useRef(onEnd);
  end.current = onEnd;
  const patient = useRef(wait);
  patient.current = wait;
  const stopRef = useRef<(() => void) | null>(null);
  const alive = useRef(true);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
      stopRef.current?.();
    };
  }, []);

  const start = useCallback(async () => {
    setError(null);
    setSeconds(0);
    setState('starting');
    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true } });
    } catch {
      setState('idle');
      return setError('DoneLoop cannot use the microphone. Allow it in your browser, or type instead.');
    }
    const ctx = new AudioContext();
    const url = URL.createObjectURL(new Blob([WORKLET], { type: 'text/javascript' }));
    try {
      await ctx.audioWorklet.addModule(url);
    } catch {
      // The microphone must not stay on when recording cannot start.
      stream.getTracks().forEach((t) => t.stop());
      void ctx.close();
      setState('idle');
      return setError('Recording could not start in this browser. Type instead.');
    } finally {
      URL.revokeObjectURL(url);
    }
    let parts: Float32Array[] = [];
    let size = 0;
    let total = 0;
    const handsFree = Boolean(end.current);
    const said: string[] = [];
    let voice = 0;
    let last = 0;
    let floor = 0.01;
    let energy = 0;
    let counted = 0;
    // Pieces are sent one after another, so the words stay in order.
    let queue = Promise.resolve();
    const flush = () => {
      if (size < ctx.sampleRate * 0.4) return;
      const all = new Float32Array(size);
      let at = 0;
      for (const p of parts) {
        all.set(p, at);
        at += p.length;
      }
      [parts, size] = [[], 0];
      const wav = toWav(all, ctx.sampleRate);
      queue = queue.then(async () => {
        try {
          const { text } = await hear.current(wav);
          if (text) said.push(text);
          if (text && alive.current) take.current(text);
          if (!text && alive.current) setError('I did not hear any words. Try again closer to the microphone, or type.');
        } catch (e) {
          if (alive.current) setError(e instanceof Error ? e.message : 'That part was not heard. Try again, or type.');
        }
      });
    };
    const stop = () => {
      if (!stopRef.current) return;
      stopRef.current = null;
      node.port.onmessage = null;
      stream.getTracks().forEach((t) => t.stop());
      if (!handsFree || voice) flush();
      void ctx.close();
      if (!alive.current) return;
      setState('writing');
      void queue.then(() => {
        if (!alive.current) return;
        setState('idle');
        end.current?.(said.join(' ').trim());
      });
    };
    const node = new AudioWorkletNode(ctx, 'take');
    let shown = 0;
    node.port.onmessage = (e: MessageEvent<Float32Array>) => {
      parts.push(e.data);
      size += e.data.length;
      total += e.data.length;
      const s = total / ctx.sampleRate;
      energy += e.data.reduce((n, v) => n + v * v, 0);
      counted += e.data.length;
      if (s - shown > 0.12) {
        shown = s;
        setSeconds(Math.floor(s));
        const loud = Math.sqrt(energy / counted);
        [energy, counted] = [0, 0];
        setLevel(Math.min(1, loud * 6));
        if (handsFree) {
          // The room's own noise sets the bar for what counts as speech.
          if (loud > Math.max(0.012, floor * 3)) {
            voice++;
            last = s;
          } else if (voice < 2 && s - last > 0.5) voice = 0;
          floor = Math.min(0.05, loud < floor ? loud : floor * 1.03);
          if (!voice) while (size > ctx.sampleRate * 0.8 && parts.length) size -= parts.shift()!.length;
          if (voice >= 2 ? s - last > patient.current.pause : s > patient.current.patience) return stop();
        }
      }
      // Cuts in a quiet moment when there is one, so a word is not split in two.
      const length = size / ctx.sampleRate;
      const quiet = e.data.every((v) => Math.abs(v) < 0.01);
      if (length >= PIECE || (length >= PIECE - 7 && quiet)) flush();
      if (s >= MOST) stop();
    };
    ctx.createMediaStreamSource(stream).connect(node);
    stopRef.current = stop;
    if (!alive.current) return stop();
    setState('recording');
  }, []);
  return { state, seconds, level, error, start, stop: () => stopRef.current?.() };
}

const SCRIPTS: [RegExp, Say['language']][] = [[/[\u0900-\u097F]/, 'hi-IN'], [/[\u0C00-\u0C7F]/, 'te-IN'], [/[\u0B80-\u0BFF]/, 'ta-IN'], [/[\u0C80-\u0CFF]/, 'kn-IN'], [/[\u0D00-\u0D7F]/, 'ml-IN'], [/[\u0980-\u09FF]/, 'bn-IN'], [/[\u0A80-\u0AFF]/, 'gu-IN'], [/[\u0A00-\u0A7F]/, 'pa-IN'], [/[\u0B00-\u0B7F]/, 'od-IN']];
export const languageOf = (text: string): Say['language'] => SCRIPTS.find(([r]) => r.test(text))?.[1] ?? 'en-IN';

let playing: HTMLAudioElement | null = null;
let turn = 0;
const voices = new Map<string, { audio: string; mime: string }>();
export function hush() {
  turn++;
  playing?.pause();
  playing = null;
}
/** Speaks one text at a time. Resolves when it ends or is stopped. */
export async function speak(text: string, language = languageOf(text)): Promise<void> {
  hush();
  const mine = ++turn;
  const key = `${language} ${text}`;
  const made = voices.get(key) ?? (await api.say({ text: text.slice(0, 1500), language }));
  // Short phrases come back often, such as "Do you mean open Progress?", so they are paid for once.
  if (text.length < 120 && voices.size < 40) voices.set(key, made);
  // Someone stopped it, or something else started, while the voice was being made.
  if (mine !== turn) return;
  const { audio, mime } = made;
  const a = new Audio(`data:${mime};base64,${audio}`);
  playing = a;
  await new Promise<void>((done, fail) => {
    a.onended = a.onpause = () => done();
    a.onerror = () => fail(new Error('This browser could not play the voice.'));
    a.play().catch(fail);
  });
}
