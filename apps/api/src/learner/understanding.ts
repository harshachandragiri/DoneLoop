import type { ConceptState } from '@doneloop/shared';

/** Pure rules over what a learner has shown. The model never decides whether something is understood. */
export type Result = 'shown' | 'partly' | 'missing' | 'wrong';
export interface Seen {
  conceptId: string;
  /** The check or test it came from. One attempt can touch a concept more than once. */
  attemptId: string;
  result: Result;
  misconception: string | null;
}
const WORTH: Record<Result, number> = { shown: 1, partly: 0.5, missing: 0, wrong: 0 };
const STRONG = 0.75;

/** Judged by the latest attempt that touched it, so an old mistake does not follow someone who has learned since. `seen` is in time order. */
export function stand(seen: Seen[]): { state: ConceptState; misconception: string | null } | null {
  const last = seen.at(-1);
  if (!last) return null;
  const now = seen.filter((s) => s.attemptId === last.attemptId);
  const mean = now.reduce((n, s) => n + WORTH[s.result], 0) / now.length;
  return { state: mean >= STRONG ? 'strong' : 'weak', misconception: now.findLast((s) => s.misconception)?.misconception ?? null };
}

/** The weak concept furthest back that this one rests on, or null when nothing below it is weak. */
export function root(id: string, requires: Map<string, string[]>, weak: Set<string>): string | null {
  let best: { id: string; depth: number } | null = null;
  const been = new Set([id]);
  const walk = (at: string, depth: number) => {
    for (const next of requires.get(at) ?? []) {
      if (been.has(next)) continue;
      been.add(next);
      if (weak.has(next) && (!best || depth > best.depth)) best = { id: next, depth };
      walk(next, depth + 1);
    }
  };
  walk(id, 1);
  return (best as { id: string } | null)?.id ?? null;
}
