import { PDFDocument } from 'pdf-lib';
import { AppError } from '../errors.ts';

export const MAX_BYTES = 15 * 1024 * 1024;
export const MAX_PAGES = 80;
export const PAGES_PER_JOB = 20;

/** Trusts the content, not the file name or the browser's claim. */
export function sniff(b: Buffer): 'application/pdf' | 'image/png' | 'image/jpeg' | null {
  if (b.subarray(0, 1024).includes('%PDF-')) return 'application/pdf';
  if (b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'image/png';
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'image/jpeg';
  return null;
}

async function open(content: Buffer) {
  try {
    const pdf = await PDFDocument.load(content, { updateMetadata: false });
    pdf.getPageCount(); // Some damaged files only fail here.
    return pdf;
  } catch (e) {
    if (e instanceof Error && /encrypted/i.test(e.message)) throw new AppError(422, 'DOCUMENT_LOCKED', 'This PDF is password protected. Remove the password and upload it again.');
    throw new AppError(422, 'DOCUMENT_UNREADABLE', 'This PDF is damaged and cannot be opened.');
  }
}

export async function countPages(content: Buffer, mime: string): Promise<number> {
  if (mime !== 'application/pdf') return 1;
  const n = (await open(content)).getPageCount();
  if (n < 1) throw new AppError(422, 'DOCUMENT_UNREADABLE', 'This PDF has no pages.');
  if (n > MAX_PAGES) throw new AppError(422, 'DOCUMENT_TOO_LONG', `This PDF has ${n} pages. The limit is ${MAX_PAGES}.`);
  return n;
}

/** Sarvam reads at most 20 pages per job, so longer PDFs are cut and the page offset is kept. */
export async function splitPdf(content: Buffer, pages: number): Promise<{ offset: number; content: Buffer }[]> {
  if (pages <= PAGES_PER_JOB) return [{ offset: 0, content }];
  const source = await open(content);
  const parts: { offset: number; content: Buffer }[] = [];
  for (let offset = 0; offset < pages; offset += PAGES_PER_JOB) {
    const part = await PDFDocument.create();
    const copied = await part.copyPages(source, Array.from({ length: Math.min(PAGES_PER_JOB, pages - offset) }, (_, i) => offset + i));
    for (const p of copied) part.addPage(p);
    parts.push({ offset, content: Buffer.from(await part.save()) });
  }
  return parts;
}
