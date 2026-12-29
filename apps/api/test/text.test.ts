import { PDFDocument } from 'pdf-lib';
import { describe, expect, it } from 'vitest';
import { figures } from '../src/checks/examiner.ts';
import { topicOf, type Source, verify } from '../src/documents/answer.ts';
import { fuse } from '../src/documents/documents.ts';
import { countPages, sniff, splitPdf } from '../src/documents/files.ts';
import { chunk, quoted, toPlain } from '../src/documents/text.ts';
import { csv, kappa } from './marking/marking.ts';
import { toTopics } from '../src/goals/syllabus.ts';

describe('text', () => {
  it('turns tables into readable rows and leaves maths alone', () => {
    expect(toPlain('<table><tr><td>Setting</td><td>Recall</td></tr><tr><td>A &amp; B</td><td>71%</td></tr></table>')).toBe('Setting | Recall\nA & B | 71%');
    expect(toPlain('if a < b and c > d')).toBe('if a < b and c > d');
  });
  it('keeps each chunk on one page under its heading, and loses no text', () => {
    const long = Array.from({ length: 80 }, (_, i) => `Sentence number ${i} explains one thing.`).join(' ');
    const out = chunk([{ page: 1, blocks: [{ kind: 'section-title', text: 'Intro' }, { kind: 'paragraph', text: long }] }, { page: 2, blocks: [{ kind: 'paragraph', text: 'Next page.' }] }]);
    expect(out.every((c) => c.content.length <= 1200 && c.section === 'Intro')).toBe(true);
    for (let i = 0; i < 80; i++) expect(out.some((c) => c.content.includes(`Sentence number ${i} explains one thing.`))).toBe(true);
    expect(out.at(-1)).toMatchObject({ page: 2, content: 'Next page.' });
    expect(out[1]!.content.startsWith(out[0]!.content.split('. ').at(-1)!.slice(0, 15))).toBe(true);
  });
  it('splits text that has no sentence ends', () => {
    expect(chunk([{ page: 1, blocks: [{ kind: 'paragraph', text: 'x'.repeat(5000) }] }]).map((c) => c.content.length).reduce((a, b) => a + b)).toBe(5000);
  });
});

describe('citations', () => {
  const source: Source = { documentId: 'd', documentName: 'n', page: 14, section: '', content: 'Repeating a small\noverlap keeps a sentence readable. यह वाक्य सुरक्षित रहता है।' };
  it('accepts real quotes despite spacing and curly quotes, and rejects invented ones', () => {
    expect(quoted('“Repeating a small overlap”', source.content)).toBe(true);
    expect(quoted('वाक्य सुरक्षित रहता है', source.content)).toBe(true);
    expect(quoted('Repeating a large overlap', source.content)).toBe(false);
    expect(quoted('a', source.content)).toBe(false);
  });
  it('drops claims with no proof or an unknown source', () => {
    const q = 'overlap keeps a sentence';
    expect(verify([{ text: 'True', source: 1, quote: q }, { text: 'Made up', source: 1, quote: 'overlap is magic' }, { text: 'Bad source', source: 9, quote: q }], [source]).map((p) => p.text)).toEqual(['True']);
  });
});

describe('files', () => {
  const pdf = async (n: number) => {
    const d = await PDFDocument.create();
    for (let i = 0; i < n; i++) d.addPage([200 + i, 200]);
    return Buffer.from(await d.save());
  };
  it('recognises files by content', async () => {
    expect(sniff(await pdf(1))).toBe('application/pdf');
    expect(sniff(Buffer.from('<html>'))).toBeNull();
    expect(sniff(Buffer.alloc(0))).toBeNull();
  });
  it('splits long PDFs without losing or reordering pages', async () => {
    const parts = await splitPdf(await pdf(45), 45);
    expect(parts.map((p) => p.offset)).toEqual([0, 20, 40]);
    const widths = (await Promise.all(parts.map(async (p) => (await PDFDocument.load(p.content)).getPages().map((g) => g.getWidth())))).flat();
    expect(widths).toEqual(Array.from({ length: 45 }, (_, i) => 200 + i));
  });
  it('explains damaged and over-long PDFs', async () => {
    await expect(countPages(Buffer.from('%PDF-1.7 broken'), 'application/pdf')).rejects.toMatchObject({ code: 'DOCUMENT_UNREADABLE' });
    await expect(countPages(await pdf(81), 'application/pdf')).rejects.toMatchObject({ code: 'DOCUMENT_TOO_LONG' });
  });
});

it('ranks passages found by both searches first', () => expect(fuse(['a', 'b', 'c'], ['c', 'd'])[0]).toBe('c'));

it('removes impossible prerequisites and repeats from a drafted syllabus', () => {
  const t = (number: number, title: string, requires: number[], minutes = 100) => ({ number, title, objective: 'Do it', minutes, requires });
  const out = toTopics({ topics: [t(1, 'A', [1]), t(2, 'a', []), t(3, 'B', [1, 3, 4, 99]), t(4, 'C', [2, 3], 9999)] });
  expect(out.map((x) => [x.title, x.requires, x.minutes])).toEqual([['A', [], 90], ['B', [0], 90], ['C', [1], 1200]]);
});

describe('marking test tool', () => {
  it('reads what a spreadsheet writes', () => expect(csv('"a, ""b""",c\r\n"two\nlines",d\r\n')).toEqual([['a, "b"', 'c'], ['two\nlines', 'd']]));
  it('measures agreement beyond chance', () => {
    expect(kappa([['yes', 'yes'], ['no', 'no'], ['partly', 'partly']])).toBe(1);
    expect(kappa([['yes', 'no'], ['no', 'yes']])).toBe(-1);
    expect(kappa([['yes', 'partly'], ['no', 'no'], ['yes', 'yes']])).toBeGreaterThan(kappa([['yes', 'no'], ['no', 'no'], ['yes', 'yes']]));
  });
});

it('reads every figure a lesson states', () => expect([...figures('₹1,000 at १०% is 1100.5 in ௫ years, ౧౨')]).toEqual([1000, 10, 1100.5, 5, 12]));

describe('a question about a document', () => {
  it('is searched without the words that only say which document', () => {
    expect(['According to my Java conventions document, how long can a line be?', 'What is attention according to my paper?', 'What is written in my document?', 'Who is in the letter?'].map(topicOf)).toEqual(['how long can a line be?', 'What is attention?', 'What is written in my document?', 'Who is in the letter?']);
  });
  it('accepts a quote from the heading above a passage, and never speaks of source numbers', () => {
    const s = [{ documentId: 'd', documentName: 'git.pdf', page: 1, section: 'git branch [branch-name]', content: 'create a new branch at the current commit' }];
    expect(verify([{ text: 'Source 1 states that git branch makes one, as stated in source 1.', source: 1, quote: 'git branch [branch-name]' }, { text: 'It deletes it.', source: 1, quote: 'delete the branch now' }], s).map((p) => p.text)).toEqual(['Git branch makes one.']);
    // A source number in front goes, a real number stays.
    expect(verify(['4 A branch is a copy.', '4 branches are made.'].map((text) => ({ text, source: 1, quote: 'git branch [branch-name]' })), s).map((p) => p.text)).toEqual(['A branch is a copy.', '4 branches are made.']);
  });
});
