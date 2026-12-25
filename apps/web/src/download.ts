import { type Answer, type Check, type DocumentInfo, type Goal, SURE } from '@doneloop/shared';
import { step, studies } from './study.ts';

export function save(name: string, type: string, content: string) {
  const url = URL.createObjectURL(new Blob([content], { type: `${type};charset=utf-8` }));
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}
// A leading = + - @ would run as a formula in a spreadsheet.
const cell = (v: string | number) => `"${String(v).replace(/^([=+\-@\t\r])/, "'$1").replace(/"/g, '""')}"`;
export function logCsv(goal: Goal): string {
  const rows = goal.sessions.map((s) => {
    const i = goal.topics.findIndex((t) => t.id === s.topicId);
    return [s.day, i + 1, goal.topics[i]?.title ?? '', s.kind === 'learn' ? 'Learn' : 'Revise', s.minutes, s.done ? 'Yes' : 'No', s.doneOn ?? ''];
  });
  // The first character tells Excel that this is UTF-8, so Indian scripts survive.
  return `\uFEFF${[['Planned day', 'Topic number', 'Topic', 'Type', 'Minutes', 'Done', 'Done on'], ...rows].map((r) => r.map(cell).join(',')).join('\r\n')}`;
}
const text = (s: string) => s.replace(/[\\;,]/g, '\\$&').replace(/\r?\n/g, '\\n');
/** Calendar lines may hold at most 75 bytes. */
function fold(line: string): string {
  const out: string[] = [];
  let part = '';
  for (const c of line) {
    if (new TextEncoder().encode(part + c).length > 73) {
      out.push(part);
      part = '';
    }
    part += c;
  }
  return [...out, part].join('\r\n ');
}
export function calendar(goal: Goal, now = new Date()): string {
  const plain = (d: string) => d.replaceAll('-', '');
  const events = studies(goal).flatMap((s) => [
    'BEGIN:VEVENT', `UID:${s.ids[0]}@doneloop`, `DTSTAMP:${now.toISOString().replace(/[-:]|\.\d+/g, '')}`,
    `DTSTART;VALUE=DATE:${plain(s.day)}`, `DTEND;VALUE=DATE:${plain(step(s.day, 1))}`, 'TRANSP:TRANSPARENT',
    `SUMMARY:${text(`${s.kind === 'learn' ? 'Study' : 'Revise'}: ${s.title} (${s.minutes} min)`)}`, 'END:VEVENT',
  ]);
  return ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//DoneLoop//EN', ...events, 'END:VCALENDAR', ''].map(fold).join('\r\n');
}
export const answersMd = (answers: Answer[]) =>
  `# Questions and answers\n\n${answers.map((a) => `## ${a.question}\n\n${a.parts.length ? a.parts.map((p) => `${p.text}\n\n> ${p.citation.quote.replace(/\n/g, '\n> ')}\n>\n> ${p.citation.documentName}, page ${p.citation.page}\n`).join('\n') : 'Not found in the documents.\n'}`).join('\n')}`;
export const checksMd = (goal: Goal, checks: Check[]) =>
  `# Check results\n\n${checks.flatMap((c) => {
    const r = c.review;
    if (!r) return [];
    return [[
      `## ${goal.topics.find((t) => t.id === c.topicId)?.title}, ${c.finishedOn}`,
      `**${c.score}%, ${c.passed ? 'passed' : 'not yet'}.** Pass mark ${c.passMark}%. Quiz ${c.quizScore}%, explaining ${c.talkScore}%.`,
      r.feedback,
      ...r.questions.map((q, i) => `${i + 1}. ${q.question}\n   - Your answer: ${q.options[q.choice]} (${SURE[q.sure as 1 | 2 | 3].toLowerCase()}, ${q.choice === q.correct ? 'right' : 'wrong'})\n   - Right answer: ${q.options[q.correct]}\n   - Why: ${q.why}`),
      `### Ideas explained\n\n${r.points.map((p) => `- ${p.point}: ${{ yes: 'shown', partly: 'partly', no: 'missing' }[p.covered]}${p.quote ? `. You said: "${p.quote}"` : ''}`).join('\n')}`,
      ...(c.gaps.length ? [`### Prepare next\n\n${c.gaps.map((g) => `- ${g.about}: ${g.detail}`).join('\n')}`] : []),
    ].join('\n\n')];
  }).join('\n\n')}\n`;
export const everything = (goal: Goal | null, documents: DocumentInfo[], answers: Answer[], checks: Check[]) => JSON.stringify({ exportedAt: new Date().toISOString(), goal, checks, documents, answers }, null, 2);
