import type { Answer, Citation, Language } from '@doneloop/shared';
import { useQuery } from '@tanstack/react-query';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { api } from '../api.ts';
import { Icon, Pill, Skeleton } from './kit.tsx';
import { ReadIn, useTranslated } from './ReadIn.tsx';
import { ReadAloud } from './Voice.tsx';

const GROUNDING: Record<Answer['grounding'], { label: string; tone: 'ok' | 'warn' }> = {
  grounded: { label: 'From your documents', tone: 'ok' },
  partial: { label: 'Partly from your documents', tone: 'warn' },
  not_found: { label: 'Not found in your documents', tone: 'warn' },
};

/** The answer without its question: sentences, each with the page that supports it. */
export function AnswerBody({ answer }: { answer: Answer }) {
  const [open, setOpen] = useState<Citation | null>(null);
  const [language, setLanguage] = useState<Language | null>(null);
  const shown = useTranslated(answer.parts.map((p) => p.text), language);
  const g = GROUNDING[answer.grounding];
  return (
      <div className="flex flex-col items-start gap-2">
        <Pill tone={g.tone}>{g.label}</Pill>
        {answer.grounding === 'not_found' ? (
          <p>Your documents don't answer this, so there is no sourced answer to give.</p>
        ) : (
          <p className="leading-relaxed">
            {answer.parts.map((p, i) => (
              <span key={i}>
                {shown.texts[i]}{' '}
                <button type="button" aria-label={`Source: ${p.citation.documentName}, page ${p.citation.page}`} className="mr-1 rounded-lg bg-tint px-2 py-0.5 text-sm font-bold text-accent" onClick={() => setOpen(p.citation)}>
                  {`p. ${p.citation.page}`}
                </button>{' '}
              </span>
            ))}
          </p>
        )}
        {answer.grounding === 'partial' && <p className="text-sm text-mute">Some of the answer had no exact support, so it was left out.</p>}
        {answer.parts.length > 0 && (
          <div className="flex flex-wrap items-center gap-x-4">
            <ReadIn language={language} onChange={setLanguage} status={shown.status} />
            <ReadAloud key={shown.texts[0]} text={shown.texts.join(' ')} language={shown.done ? language! : undefined} />
          </div>
        )}
        {open && <PageView at={open} onClose={() => setOpen(null)} />}
      </div>
  );
}

function Marked({ text, find }: { text: string; find?: string }) {
  if (!find) return text;
  // Words can stand on two lines on the page.
  const at = new RegExp(`(${find.trim().split(/\s+/).map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('\\s+')})`, 'giu');
  return text.split(at).map((t, i) => (i % 2 ? <mark key={i} className="bg-[#cfe0ff] text-inherit">{t}</mark> : t));
}
const squash = (s: string) => s.normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{M}\p{N}]+/gu, '');

/** One page of a document as Sarvam read it. With a quote, the supporting passage is highlighted. */
export function PageView({ at, onClose, children }: { at: { documentId: string; documentName: string; page: number; quote?: string; /** Words that were searched for, marked wherever they are. */ find?: string }; onClose: () => void; children?: ReactNode }) {
  const [page, setPage] = useState(at.page);
  const ref = useRef<HTMLDialogElement>(null);
  const q = useQuery({ queryKey: ['page', at.documentId, page], queryFn: () => api.page(at.documentId, page) });
  useEffect(() => void ref.current?.showModal(), []);
  // scrollIntoView returns a promise in newer browsers, which React would take for a clean-up function.
  useEffect(() => void ref.current?.querySelector('mark')?.scrollIntoView({ block: 'center' }), [q.data]);
  const quote = page === at.page ? squash(at.quote ?? '') : '';
  return (
    <dialog ref={ref} aria-label={`${at.documentName}, page ${page}`} onClose={onClose} onClick={(e) => e.target === e.currentTarget && ref.current?.close()} className="m-auto max-h-[88dvh] w-[min(46rem,calc(100vw-2rem))] overflow-auto rounded-2xl bg-white p-0 text-[#14203a] backdrop:bg-black/60">
      <div className="sticky top-0 flex items-center justify-between gap-3 border-b border-[#d5deee] bg-white px-5 py-3">
        <div className="min-w-0">
          <h2 className="text-lg font-semibold break-words">{at.documentName}</h2>
          <p className="text-sm text-[#4a5872]">Page {page}{q.data && ` of ${q.data.pageCount}`}, text as read by Sarvam</p>
        </div>
        <button type="button" aria-label="Close" className="grid size-11 shrink-0 place-items-center rounded-xl border border-[#d5deee]" onClick={() => ref.current?.close()}><Icon name="close" /></button>
      </div>
      <div className="flex flex-col gap-3 p-5 sm:p-8">
        {children}
        {quote && <p className="rounded-lg bg-[#eaf1ff] p-3 text-[15px]"><strong>Quoted:</strong> “{at.quote}”</p>}
        {q.isPending && <Skeleton />}
        {q.error && <p className="font-medium">This page is not available. It may have no readable text.</p>}
        {q.data?.blocks.map((b, i) => {
          const text = squash(b.text);
          const hit = quote && text.length > 7 && (text.includes(quote) || quote.includes(text));
          if (b.kind.includes('title')) return <h3 key={i} className="mt-2 text-xl leading-tight font-bold">{page === at.page ? <Marked text={b.text} find={at.find} /> : b.text}</h3>;
          return <p key={i} className="leading-relaxed whitespace-pre-line">{hit ? <mark className="bg-[#cfe0ff] text-inherit">{b.text}</mark> : page === at.page ? <Marked text={b.text} find={at.find} /> : b.text}</p>;
        })}
        {(q.data?.pageCount ?? page) > 1 && (
          <div className="mt-3 flex justify-between gap-3 border-t border-[#d5deee] pt-3">
            <button type="button" disabled={page <= 1} className="min-h-11 rounded-xl border border-[#d5deee] px-4 font-semibold disabled:opacity-40" onClick={() => setPage(page - 1)}>Previous page</button>
            <button type="button" disabled={q.data ? page >= q.data.pageCount : !q.error} className="min-h-11 rounded-xl border border-[#d5deee] px-4 font-semibold disabled:opacity-40" onClick={() => setPage(page + 1)}>Next page</button>
          </div>
        )}
      </div>
    </dialog>
  );
}

