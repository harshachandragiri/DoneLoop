import type { CheckReview, Gap } from '@doneloop/shared';
import type { KeyedQuestion } from '../db/schema.ts';

/** Pure scoring. The model writes questions and finds evidence, but it never gives a mark. */
type Answered = { choice: number; sure: 1 | 2 | 3 };

/** Right counts 1, a lucky guess half, wrong nothing. */
export function quizScore(questions: KeyedQuestion[], answers: Answered[]): number {
  const got = questions.reduce((n, q, i) => n + (answers[i]!.choice === q.correct ? (answers[i]!.sure === 1 ? 0.5 : 1) : 0), 0);
  return Math.round((100 * got) / questions.length);
}
const WORTH = { yes: 1, partly: 0.5, no: 0 };
type Talked = Pick<CheckReview, 'points' | 'corrected' | 'applied'>;
/** Explaining counts 3, putting the mistake right 1 and using it 1. A part that was never asked is left out. */
export function talkScore({ points, corrected, applied }: Talked): number {
  const parts: [number, number][] = [[3, points.reduce((n, p) => n + WORTH[p.covered], 0) / Math.max(1, points.length)]];
  if (corrected) parts.push([1, WORTH[corrected.covered]]);
  if (applied) parts.push([1, WORTH[applied.covered]]);
  return Math.round((100 * parts.reduce((n, [w, got]) => n + w * got, 0)) / parts.reduce((n, [w]) => n + w, 0));
}
export const total = (quiz: number, talk: number) => Math.round((quiz + talk) / 2);

const ORDER: Gap['kind'][] = ['sure_wrong', 'wrong', 'missing', 'unclear', 'guess'];
/** What to prepare next, most urgent first. Being certain and wrong matters most, because nobody looks up what they are sure of. */
export function gaps(questions: KeyedQuestion[], answers: Answered[], { points, corrected, applied }: Talked): Gap[] {
  const out: Gap[] = [];
  questions.forEach((q, i) => {
    const a = answers[i]!;
    if (a.choice !== q.correct) out.push({ kind: a.sure === 3 ? 'sure_wrong' : 'wrong', about: q.about, detail: q.why });
    else if (a.sure === 1) out.push({ kind: 'guess', about: q.about, detail: q.why });
  });
  for (const p of points) if (p.covered !== 'yes') out.push({ kind: p.covered === 'no' ? 'missing' : 'unclear', about: p.point, detail: p.covered === 'no' ? 'Your explanation did not cover this.' : 'You mentioned this, but not clearly enough.' });
  if (corrected && corrected.covered !== 'yes') out.push({ kind: corrected.covered === 'no' ? 'missing' : 'unclear', about: 'Putting a mistake right', detail: `Your student said: "${corrected.wrong}" In fact: ${corrected.right}` });
  if (applied && applied.covered !== 'yes') out.push({ kind: applied.covered === 'no' ? 'missing' : 'unclear', about: 'Using it in a real situation', detail: applied.situation });
  out.sort((a, b) => ORDER.indexOf(a.kind) - ORDER.indexOf(b.kind));
  // With many questions, several can be about the same thing. The most urgent one stands for it.
  return out.filter((g, i) => out.findIndex((x) => x.about.toLowerCase() === g.about.toLowerCase()) === i);
}
