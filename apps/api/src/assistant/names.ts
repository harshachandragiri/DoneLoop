import type { Thing } from '@doneloop/shared';

/** Something in the collections that a question can be about, and how a query finds it. */
export interface Named extends Thing { field: string; value: string }
export interface Link { kind: string; name: string; note: string; field: string; value: string; from: 'question' | 'page' | 'reference' }
export const link = (t: Named, from: Link['from']): Link => ({ kind: t.kind, name: t.name, note: t.note, field: t.field, value: t.value, from });

export const words = (s: string): string[] => s.toLowerCase().normalize('NFKD').replace(/['’.]/g, '').match(/[\p{L}\p{M}\p{N}]+/gu) ?? [];
/** At most one letter added, left out, changed or swapped. Short words must match exactly. */
export function close(a: string, b: string, least = 5): boolean {
  if (a === b) return true;
  if (Math.min(a.length, b.length) < least || Math.abs(a.length - b.length) > 1 || /\d/.test(a + b)) return false;
  let i = 0;
  while (a[i] === b[i]) i++;
  const [x, y] = [a.slice(i), b.slice(i)];
  return x.slice(1) === y.slice(1) || x.slice(1) === y || x === y.slice(1) || (x[0] === y[1] && x[1] === y[0] && x.slice(2) === y.slice(2));
}
/** Words that say what kind of group it is, not which one. */
const KIND = new Set('class section batch semester sem group year department dept the of'.split(' '));

/** Words that many course titles share, or that a question has anyway. */
const SHARED = new Set('course courses class classes programming programs program development developer engineering learning introduction basics basic beginner beginners advanced complete guide level with from data full stack skills training practical first second'.split(' '));

/**
 * Finds what a question names, before the model reads it, so a section is never looked for among the courses.
 * Someone who could be two people is returned as a choice, because only the person asking knows.
 */
export function find(message: string, things: Named[]): { links: Link[]; unsure: { said: string; list: Named[] } | null } {
  const said = words(message);
  const taken = new Array<boolean>(said.length).fill(false);
  const links: Named[] = [];
  const at = (part: string[], loose: boolean) => said.findIndex((_, i) => {
    if (i + part.length > said.length || taken.slice(i, i + part.length).some(Boolean)) return false;
    const exact = part.filter((w, k) => said[i + k] === w).length;
    // "Zoy Ghosh" is close to "Zoya Ghosh", because the other word is right.
    return exact === part.length || (loose && part.every((w, k) => close(said[i + k]!, w, exact ? 3 : 5)));
  });
  const take = (i: number, n: number) => taken.fill(true, i, i + n);
  const known = things.map((t) => ({ t, w: words(t.name) })).filter((x) => x.w.length && x.w.join('').length > 2).sort((a, b) => b.w.length - a.w.length);
  // The longest name first: "SQL joins" is not "SQL".
  for (const loose of [false, true]) {
    for (const { w } of known) {
      const i = at(w, loose);
      if (i < 0) continue;
      const all = known.filter((x) => x.w.join(' ') === w.join(' ')).map((x) => x.t);
      const people = all.filter((t) => t.kind === 'student');
      take(i, w.length);
      if (people.length > 1) return { links: links.map((t) => link(t, 'question')), unsure: { said: people[0]!.name, list: people } };
      links.push(...all.filter((t) => !links.includes(t)));
    }
  }
  // "10a" and "section A" for "Class 10 A".
  const tight = said.join(' ');
  for (const { t, w } of known) if (t.kind === 'group' && !links.includes(t)) {
    const own = w.filter((x) => !KIND.has(x));
    if (own.length && own.length < w.length && own.join('').length > 1 && [own.join(' '), own.join('')].some((k) => ` ${tight} `.includes(` ${k} `))) links.push(t);
  }
  // "DevOps" is enough for "DevOps Engineering", when no other course has that word.
  for (const { t, w } of known) if (t.kind === 'course' && !links.includes(t)) {
    const i = said.findIndex((x, k) => !taken[k] && w.some((y) => y.length >= 4 && !SHARED.has(y) && close(x, y, 6) && known.every((o) => o.t === t || o.t.kind !== 'course' || o.t.name === t.name || !o.w.includes(y))));
    if (i >= 0) links.push(t);
  }
  if (!/\b(named|called|names?)\b/i.test(message)) {
    for (const [i, w] of said.entries()) {
      if (taken[i] || w.length < 3) continue;
      const list = known.filter((x) => x.t.kind === 'student' && x.w[0] === w).map((x) => x.t);
      if (list.length === 1) links.push(list[0]!);
      else if (list.length > 1) return { links: links.map((t) => link(t, 'question')), unsure: { said: w[0]!.toUpperCase() + w.slice(1), list } };
    }
  }
  return { links: links.map((t) => link(t, 'question')), unsure: null };
}
/** One line for a button. The note tells two people with the same name apart. */
export const label = (t: Named) => (t.note ? `${t.name} (${t.note})` : t.name);

/** "Who needs help here?" is about what they have open. "This week" is not. */
export const pointing = (message: string) => /\b(here|this|these|those|yahan|yahaan|iss?|inme|inmein)\b/i.test(message.replace(/\b(this|these) (week|month|year|time|morning|days?)\b/gi, '')) || /यहाँ|यहां|इसमें|इनमें/.test(message);
export const tell = (l: Link) => `- ${l.kind} "${l.name.replace(/[<>\n]/g, ' ')}"${l.note ? ` (${l.note.replace(/[<>\n]/g, ' ')})` : ''}: ${l.field} = '${l.value.replaceAll("'", "''")}'`;

/** "How is he doing?" as the first thing said, with nobody named and nothing open. Guessing who is meant would give the wrong person's figures. */
export const dangling = (message: string) => words(message).length <= 9
  && /\b(he|she|him|his|her|hers|them|that one|(the )?other (one|two)|(those|these) (two|ones)|the two( of them)?|this (student|one|person|class|section|group|course|institute)|(us|uss) wal[ei]|uska|uski|unka|unki|iska|iski)\b/i.test(message)
  && !/\b(who|students?|learners?|sections?|classes|groups?|batches|courses|topics?|institutes?|schools|colleges|admins?)\b/i.test(message.replace(/\bthis (student|one|person|class|section|group|course|institute)\b/gi, ''));
