import { AskStyle } from '@doneloop/shared';
import { useState } from 'react';

const KEY = 'dl-answer-style';
const NORMAL: AskStyle = { think: 'normal', answer: 'normal' };
const THINK: [AskStyle['think'], string, string][] = [
  ['quick', 'Quick', 'Up to 3 steps. Good for a simple question.'],
  ['normal', 'Normal', 'Up to 6 steps.'],
  ['deep', 'Deep', 'Reasons before each step, up to 10. Slower, and costs more.'],
];
const ANSWER: [AskStyle['answer'], string, string][] = [
  ['short', 'Short', 'One or two sentences.'],
  ['normal', 'Normal', 'As long as the question needs.'],
  ['detailed', 'Detailed', 'With the reasons and an example.'],
  ['simple', 'Simple words', 'As if you were new to it.'],
];

/** Kept on this device. The last choice also holds when the browser does not let us store it. */
let chosen: AskStyle | null = null;
export function answerStyle(): AskStyle {
  if (chosen) return chosen;
  try {
    chosen = AskStyle.catch(NORMAL).parse(JSON.parse(localStorage.getItem(KEY) ?? 'null'));
  } catch {
    chosen = NORMAL;
  }
  return chosen;
}

/** How far the assistant thinks and how it words the answer, for the next message on. */
export function Levels() {
  const [style, setStyle] = useState(answerStyle);
  const set = (next: Partial<AskStyle>) => {
    chosen = { ...style, ...next };
    setStyle(chosen);
    try {
      localStorage.setItem(KEY, JSON.stringify(chosen));
    } catch {
      // It still holds until the page is closed.
    }
  };
  const box = (label: string, value: string, all: [string, string, string][], pick: (v: string) => void) => (
    <label className="flex items-center gap-1.5 text-sm text-mute">
      {label}
      <select aria-label={label} value={value} title={all.find(([k]) => k === value)![2]} onChange={(e) => pick(e.target.value)} className={`min-h-9 rounded-lg border border-line bg-well px-2 font-semibold ${value === 'normal' ? 'text-ink' : 'text-accent'}`}>
        {all.map(([k, name, what]) => <option key={k} value={k} title={what}>{name}</option>)}
      </select>
    </label>
  );
  return (
    <div className="flex flex-wrap gap-x-4 gap-y-1 pt-2">
      {box('Thinking', style.think, THINK, (v) => set({ think: v as AskStyle['think'] }))}
      {box('Answer', style.answer, ANSWER, (v) => set({ answer: v as AskStyle['answer'] }))}
    </div>
  );
}
