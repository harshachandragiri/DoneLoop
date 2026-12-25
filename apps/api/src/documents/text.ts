export interface Block {
  kind: string;
  text: string;
}
export interface Page {
  page: number;
  blocks: Block[];
}
export interface Chunk {
  page: number;
  section: string;
  content: string;
}

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', '#39': "'" };
/** Tables arrive as HTML. Rows become lines and cells are separated by bars. */
export function toPlain(text: string): string {
  if (!/<\/?(table|tr|td|th|br|p|ul|li|b|i|sup|sub)\b/i.test(text)) return text.trim();
  return text
    .replace(/<\/t[dh]>\s*<t[dh][^>]*>/gi, ' | ')
    .replace(/<\/(tr|p|li)>|<br\s*\/?>/gi, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&(#39|\w+);/g, (m, k: string) => ENTITIES[k] ?? m)
    .replace(/\n{2,}/g, '\n')
    .trim();
}

const MAX = 1200;
/** Splits long text at sentence ends, repeating the last sentence so an idea on a border stays whole. */
function split(text: string): string[] {
  if (text.length <= MAX) return [text];
  const sentences = (text.match(/[^.!?।\n]+[.!?।\n]*\s*/g) ?? [text]).flatMap((s) => (s.length <= MAX ? [s] : (s.match(new RegExp(`[\\s\\S]{1,${MAX}}`, 'g')) ?? [])));
  const out: string[] = [];
  let part: string[] = [];
  const size = () => part.reduce((n, s) => n + s.length, 0);
  for (const s of sentences) {
    if (part.length && size() + s.length > MAX) {
      out.push(part.join('').trim());
      const last = part.at(-1)!;
      part = last.length + s.length <= MAX && last.length < MAX / 3 ? [last] : [];
    }
    part.push(s);
  }
  out.push(part.join('').trim());
  return out.filter(Boolean);
}

/** A chunk never crosses a page, so every citation has one exact page. */
export function chunk(pages: Page[]): Chunk[] {
  const out: Chunk[] = [];
  let section = '';
  for (const { page, blocks } of pages) {
    let buffer: string[] = [];
    const flush = () => {
      if (buffer.length) out.push(...split(buffer.join('\n')).map((content) => ({ page, section, content })));
      buffer = [];
    };
    for (const b of blocks) {
      if (b.kind === 'page-number' || !b.text) continue;
      if (b.kind.includes('title')) {
        flush();
        section = b.text.slice(0, 200);
        continue;
      }
      if (buffer.join('\n').length + b.text.length > MAX) flush();
      buffer.push(b.text);
    }
    flush();
  }
  return out;
}

const normal = (s: string) => s.normalize('NFKC').toLowerCase().replace(/[\s|]+/g, ' ').replace(/[“”„]/g, '"').replace(/[‘’]/g, "'").replace(/[‐-―]/g, '-').trim();
/** True only if the quote really appears in the source. */
export function quoted(quote: string, source: string): boolean {
  const q = normal(quote).replace(/^["'.\s]+|["'.\s]+$/g, '');
  return q.length >= 8 && normal(source).includes(q);
}

/** Takes formatting marks out of a reply, but leaves a star that belongs to a query or a sum. */
export const unmark = (s: string) => s.replace(/\*\*|`+/g, '').replace(/^#{1,6}\s+/gm, '').replace(/^\*\s+/gm, '- ').trim();
