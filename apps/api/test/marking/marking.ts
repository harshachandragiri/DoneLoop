/**
 * How well does the AI mark explanations, compared with a person? All explanations here were written for this test.
 *   npx tsx test/marking/marking.ts sheet          writes sheet.csv, for one person to fill in without seeing any AI mark
 *   npx tsx test/marking/marking.ts ai [how many]  marks each explanation twice with the real AI, which costs money. One unless you say more
 *   npx tsx test/marking/marking.ts compare        compares the two, once the sheet is filled in
 */
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import type { Turn } from '@doneloop/shared';
import { markTalk, secondOpinion } from '../../src/checks/examiner.ts';
import { loadConfig } from '../../src/config.ts';
import { SarvamClient } from '../../src/sarvam/client.ts';

type Mark = 'yes' | 'partly' | 'no';
interface Topic { id: string; title: string; objective: string; points: string[]; explanations: string[] }
const at = (name: string) => new URL(name, import.meta.url);
const topics = JSON.parse(readFileSync(at('explanations.json'), 'utf8')) as Topic[];
const items = topics.flatMap((t) => t.explanations.map((text, i) => ({ id: `${t.id}-${i + 1}`, topic: t, text })));
const VALUE: Record<Mark, number> = { no: 0, partly: 1, yes: 2 };

/** Handles quoted cells, which is what a spreadsheet writes. */
export function csv(text: string): string[][] {
  const rows: string[][] = [[]];
  let cell = '';
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i]!;
    if (quoted) {
      if (c !== '"') cell += c;
      else if (text[i + 1] === '"') cell += text[++i];
      else quoted = false;
    } else if (c === '"') quoted = true;
    else if (c === ',' || c === '\n') {
      rows.at(-1)!.push(cell.replace(/\r$/, ''));
      cell = '';
      if (c === '\n') rows.push([]);
    } else cell += c;
  }
  rows.at(-1)!.push(cell);
  return rows.filter((r) => r.some(Boolean));
}
/** Agreement beyond chance, where a yes against a no counts more than a yes against a partly. 1 is perfect, 0 is chance. */
export function kappa(pairs: [Mark, Mark][]): number {
  const n = pairs.length;
  const far = (a: Mark, b: Mark) => ((VALUE[a] - VALUE[b]) / 2) ** 2;
  const seen = pairs.reduce((s, [a, b]) => s + far(a, b), 0) / n;
  const chance = pairs.reduce((s, [a]) => s + pairs.reduce((k, [, b]) => k + far(a, b), 0), 0) / (n * n);
  return chance ? 1 - seen / chance : 1;
}
const percent = (n: number, of: number) => `${Math.round((100 * n) / Math.max(1, of))}% (${n} of ${of})`;

async function main(command: string | undefined, count: number) {
  if (command === 'sheet') {
    if (existsSync(at('sheet.csv'))) throw new Error('sheet.csv is already there. Move it first, so that no marks are lost.');
    const q = (s: string) => `"${s.replace(/"/g, '""')}"`;
    writeFileSync(at('sheet.csv'), `\uFEFF${[['id', 'topic', 'explanation', 'idea', 'your mark (yes, partly or no)'], ...items.flatMap((x) => x.topic.points.map((p, i) => [`${x.id}/${i + 1}`, x.topic.title, x.text, p, '']))].map((r) => r.map(q).join(',')).join('\r\n')}\r\n`);
    return console.log(`sheet.csv has ${items.length} explanations and ${items.length * 4} ideas to mark.`);
  }
  if (command === 'ai') {
    const client = new SarvamClient(loadConfig());
    const done: Record<string, Mark[][]> = existsSync(at('ai.json')) ? JSON.parse(readFileSync(at('ai.json'), 'utf8')) : {};
    let cost = 0;
    const opts = { onCall: (r: { costInr: number }) => void (cost += r.costInr) };
    for (const x of items.filter((i) => !done[i.id]).slice(0, count)) {
      const subject = { title: x.topic.title, objective: x.topic.objective, goal: x.topic.title };
      const turns: Turn[] = [{ from: 'you', text: x.text, spoken: false }];
      const once = async () => {
        const sure = await secondOpinion(client, subject, x.topic.points, turns, null, opts);
        return (await markTalk(client, subject, x.topic.points, turns, { twist: null, situation: null, drawing: null }, sure, opts)).points.map((p) => p.covered);
      };
      done[x.id] = [await once(), await once()];
      writeFileSync(at('ai.json'), JSON.stringify(done, null, 1));
      console.log(x.id, ...done[x.id]!.map((m) => m.join(' ')));
    }
    return console.log(`Cost about ₹${cost.toFixed(2)}.`);
  }
  if (command === 'compare') {
    const ai = JSON.parse(readFileSync(at('ai.json'), 'utf8')) as Record<string, Mark[][]>;
    const human = new Map(csv(readFileSync(at('sheet.csv'), 'utf8').replace(/^\uFEFF/, '')).slice(1).flatMap((r) => (['yes', 'partly', 'no'].includes(r[4]!.trim().toLowerCase()) ? [[r[0]!, r[4]!.trim().toLowerCase() as Mark] as const] : [])));
    const both = Object.entries(ai).flatMap(([id, [a, b]]) => a!.map((m, i) => ({ id: `${id}/${i + 1}`, m, again: b![i]!, person: human.get(`${id}/${i + 1}`) })));
    console.log(`The AI gave the same mark twice for ${percent(both.filter((x) => x.m === x.again).length, both.length)} of ideas.`);
    const pairs = both.flatMap((x) => (x.person ? [{ ...x, person: x.person }] : []));
    if (!pairs.length) return console.log('The sheet has no marks yet, so there is nothing to compare with.');
    console.log(`Same mark as the person: ${percent(pairs.filter((x) => x.m === x.person).length, pairs.length)}. Weighted kappa ${kappa(pairs.map((x) => [x.person, x.m])).toFixed(2)}.`);
    console.log(`Too generous: ${percent(pairs.filter((x) => VALUE[x.m] > VALUE[x.person]).length, pairs.length)}. Too strict: ${percent(pairs.filter((x) => VALUE[x.m] < VALUE[x.person]).length, pairs.length)}.`);
    for (const x of pairs.filter((p) => Math.abs(VALUE[p.m] - VALUE[p.person]) === 2)) console.log(`Opposite marks: ${x.id}, person ${x.person}, AI ${x.m}`);
    return;
  }
  console.log('Use sheet, ai or compare.');
}
if (process.argv[1]?.endsWith('marking.ts')) await main(process.argv[2], Number(process.argv[3] ?? 1));
