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

/** Records the microphone and hands over text, piece by piece. The recording itself is never kept. */
export function useRecorder(onText: (text: string) => void) {
  const [state, setState] = useState<State>('idle');
  const [seconds, setSeconds] = useState(0);
  const [level, setLevel] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const take = useRef(onText);
  take.current = onText;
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
    await ctx.audioWorklet.addModule(url);
    URL.revokeObjectURL(url);
    let parts: Float32Array[] = [];
    let size = 0;
    let total = 0;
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
          const { text } = await api.listen(wav);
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
      flush();
      void ctx.close();
      if (!alive.current) return;
      setState('writing');
      void queue.then(() => alive.current && setState('idle'));
    };
    const node = new AudioWorkletNode(ctx, 'take');
    let shown = 0;
    node.port.onmessage = (e: MessageEvent<Float32Array>) => {
      parts.push(e.data);
      size += e.data.length;
      total += e.data.length;
      const s = total / ctx.sampleRate;
      if (s - shown > 0.12) {
        shown = s;
        setSeconds(Math.floor(s));
        setLevel(Math.min(1, Math.sqrt(e.data.reduce((n, v) => n + v * v, 0) / e.data.length) * 6));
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

const SCRIPTS: [RegExp, Say['language']][] = [[/[\u0900-\u097F]/, 'hi-IN'], [/[\u0C00-\u0C7F]/, 'te-IN'], [/[\u0B80-\u0BFF]/, 'ta-IN'], [/[\u0C80-\u0CFF]/, 'kn-IN'], [/[\u0D00-\u0D7F]/, 'ml-IN'], [/[\u0980-\u09FF]/, 'bn-IN'], [/[\u0A80-\u0AFF]/, 'gu-IN'], [/[\u0A00-\u0A7F]/, 'pa-IN']];
export const languageOf = (text: string): Say['language'] => SCRIPTS.find(([r]) => r.test(text))?.[1] ?? 'en-IN';

let playing: HTMLAudioElement | null = null;
export function hush() {
  playing?.pause();
  playing = null;
}
/** Speaks one text at a time. Resolves when it ends or is stopped. */
export async function speak(text: string, language = languageOf(text)): Promise<void> {
  hush();
  const { audio, mime } = await api.say({ text: text.slice(0, 1500), language });
  const a = new Audio(`data:${mime};base64,${audio}`);
  playing = a;
  await new Promise<void>((done, fail) => {
    a.onended = a.onpause = () => done();
    a.onerror = () => fail(new Error('This browser could not play the voice.'));
    a.play().catch(fail);
  });
}
