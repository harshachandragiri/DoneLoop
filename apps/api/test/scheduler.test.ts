import { describe, expect, it } from 'vitest';
import { feasibility, finishDay, plan, studyOrder, type PlanInput } from '../src/goals/scheduler.ts';

/** Repeatable pseudo-random inputs, so a failure can be reproduced from its seed. */
function random(seed: number) {
  let s = seed;
  const next = (n: number) => ((s = (s * 48271) % 2147483647), s % n);
  const topics = Array.from({ length: 1 + next(14) }, (_, i) => ({ minutes: 30 * (1 + next(20)), requires: i ? [...new Set(Array.from({ length: next(3) }, () => next(i)))] : [] }));
  const studyDays = [0, 1, 2, 3, 4, 5, 6].filter(() => next(3) > 0);
  const input: PlanInput = { topics, dailyMinutes: 60 + 30 * next(15), studyDays: studyDays.length ? studyDays : [next(7)], start: `2026-0${1 + next(9)}-1${next(9)}` };
  return input;
}

describe('plan', () => {
  it('keeps every rule across 300 random goals', () => {
    for (let seed = 1; seed <= 300; seed++) {
      const input = random(seed * 7919);
      const out = plan(input);
      const label = `seed ${seed}`;
      const perDay = new Map<string, number>();
      for (const s of out) {
        perDay.set(s.day, (perDay.get(s.day) ?? 0) + s.minutes);
        expect(input.studyDays, label).toContain(new Date(`${s.day}T00:00:00Z`).getUTCDay());
        expect(s.day >= input.start, label).toBe(true);
      }
      expect(Math.max(...perDay.values()), label).toBeLessThanOrEqual(input.dailyMinutes);
      input.topics.forEach((t, i) => {
        const mine = out.map((s, at) => ({ ...s, at })).filter((s) => s.topic === i);
        const learn = mine.filter((s) => s.kind === 'learn');
        expect(learn.reduce((n, s) => n + s.minutes, 0), label).toBe(t.minutes);
        expect(mine.filter((s) => s.kind === 'revise'), label).toHaveLength(2);
        for (const r of t.requires) {
          const last = out.findLastIndex((s) => s.topic === r && s.kind === 'learn');
          expect(last, label).toBeLessThan(learn[0]!.at);
        }
        for (const s of mine) if (s.kind === 'revise') expect(s.day > learn.at(-1)!.day, label).toBe(true);
      });
      expect(plan(input), label).toEqual(out);
    }
  });

  it('refuses topics that depend on each other in a loop', () => {
    expect(studyOrder([{ requires: [1] }, { requires: [0] }])).toBeNull();
    expect(studyOrder([{ requires: [0] }])).toBeNull();
    expect(studyOrder([{ requires: [1] }, { requires: [] }])).toEqual([1, 0]);
  });
});

describe('feasibility', () => {
  it('says how many of the first topics fit', () => {
    const three: PlanInput = { topics: [{ minutes: 120, requires: [] }, { minutes: 120, requires: [0] }, { minutes: 1200, requires: [1] }], dailyMinutes: 60, studyDays: [0, 1, 2, 3, 4, 5, 6], start: '2026-12-25' };
    const f = feasibility(three, '2027-01-03');
    expect(f).toMatchObject({ fits: false, topicsThatFit: 2 });
    expect(feasibility({ ...three, topics: three.topics.slice(0, 2) }, '2027-01-03').fits).toBe(true);
    expect(feasibility(three, '2027-12-31')).toMatchObject({ fits: true, topicsThatFit: 3 });
  });
  const input: PlanInput = { topics: [{ minutes: 600, requires: [] }], dailyMinutes: 60, studyDays: [0, 1, 2, 3, 4, 5, 6], start: '2026-12-25' };
  it('says how late a plan is and the smallest daily time that fits', () => {
    const f = feasibility(input, '2026-12-29');
    expect(f).toMatchObject({ fits: false, finish: finishDay(plan(input)), dailyMinutesToFit: 120 });
    expect(finishDay(plan({ ...input, dailyMinutes: 120 })) <= '2026-12-29').toBe(true);
    expect(finishDay(plan({ ...input, dailyMinutes: 90 })) > '2026-12-29').toBe(true);
  });
  it('admits when no daily time is enough', () => {
    expect(feasibility({ ...input, topics: [{ minutes: 1200, requires: [] }] }, '2026-12-26').dailyMinutesToFit).toBeNull();
  });
});
