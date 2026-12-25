import { LANGUAGES, type Answer, type Citation, type DocumentInfo } from '@doneloop/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { api } from '../api.ts';
import { plural } from '../format.ts';
import { Button, ErrorNote, Icon, PageHeader, Panel, Pill, Skeleton } from '../ui/kit.tsx';

const STATUS: Record<DocumentInfo['status'], { label: string; tone: 'accent' | 'ok' | 'bad' }> = {
  queued: { label: 'Waiting', tone: 'accent' },
  reading: { label: 'Reading pages', tone: 'accent' },
  indexing: { label: 'Preparing for search', tone: 'accent' },
  ready: { label: 'Ready', tone: 'ok' },
  failed: { label: 'Failed', tone: 'bad' },
};
const busy = (d: DocumentInfo) => d.status !== 'ready' && d.status !== 'failed';

function Library({ documents }: { documents: DocumentInfo[] }) {
  const qc = useQueryClient();
  const refresh = () => qc.invalidateQueries({ queryKey: ['documents'] });
  const [language, setLanguage] = useState('en-IN');
  const [confirming, setConfirming] = useState<string | null>(null);
  const file = useRef<HTMLInputElement>(null);
  const upload = useMutation({ mutationFn: (f: File) => api.upload(f, language), onSettled: refresh });
  const retry = useMutation({ mutationFn: api.retryDocument, onSettled: refresh });
  const remove = useMutation({ mutationFn: api.deleteDocument, onSettled: () => { setConfirming(null); void refresh(); } });
  const error = upload.error ?? retry.error ?? remove.error;
  return (
    <Panel aria-labelledby="library">
      <h2 id="library" className="text-xl font-semibold">Your documents</h2>
      <div className="mt-3 flex flex-wrap items-end gap-3">
        <label className="flex flex-[1_1_140px] flex-col gap-1.5 font-medium">
          Language
          <select className="h-11 rounded-xl border border-line bg-well px-3" value={language} onChange={(e) => setLanguage(e.target.value)}>
            {Object.entries(LANGUAGES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </select>
        </label>
        <input
          ref={file} type="file" accept=".pdf,.png,.jpg,.jpeg" className="sr-only" tabIndex={-1} aria-label="Document file"
          onChange={(e) => {
            const f = e.target.files?.[0];
            e.target.value = '';
            if (f) upload.mutate(f);
          }}
        />
        <Button busy={upload.isPending} onClick={() => file.current?.click()}>{upload.isPending ? 'Uploading' : 'Upload'}</Button>
      </div>
      <p className="mt-2 text-sm text-mute">PDF, PNG or JPG, up to 15 MB and 80 pages. Files are sent to Sarvam to be read, so don't upload anything confidential.</p>
      {error && <div className="mt-3"><ErrorNote error={error} /></div>}
      <ul className="mt-3">
        {documents.map((d) => (
          <li key={d.id} className="border-t border-line py-3">
            <div className="flex items-start gap-3">
              <div className="min-w-0 flex-1">
                <p className="font-semibold break-words">{d.name}</p>
                <p className="text-sm text-mute">{d.pageCount && plural(d.pageCount, 'page')}</p>
              </div>
              <Pill tone={STATUS[d.status].tone}>{STATUS[d.status].label}</Pill>
            </div>
            {d.error && <p className="mt-1 text-sm text-bad">{d.error}</p>}
            {d.warning && <p className="mt-1 text-sm text-warn">{d.warning}</p>}
            <div className="flex flex-wrap items-center gap-x-4">
              {d.status === 'failed' && <button type="button" className="min-h-11 font-semibold text-accent" onClick={() => retry.mutate(d.id)}>Try again</button>}
              {confirming === d.id ? (
                <>
                  <span className="text-sm">Delete for good?</span>
                  <button type="button" className="min-h-11 font-semibold text-bad" disabled={remove.isPending} onClick={() => remove.mutate(d.id)}>Delete</button>
                  <button type="button" className="min-h-11 font-semibold text-accent" onClick={() => setConfirming(null)}>Keep</button>
                </>
              ) : (
                <button type="button" aria-label={`Delete ${d.name}`} className="min-h-11 text-sm font-semibold text-mute" onClick={() => setConfirming(d.id)}>Delete</button>
              )}
            </div>
          </li>
        ))}
        {!documents.length && <li className="border-t border-line py-4 text-mute">Nothing here yet. Upload notes, a chapter or a photo of a page.</li>}
      </ul>
    </Panel>
  );
}

const GROUNDING: Record<Answer['grounding'], { label: string; tone: 'ok' | 'warn' }> = {
  grounded: { label: 'From your documents', tone: 'ok' },
  partial: { label: 'Partly from your documents', tone: 'warn' },
  not_found: { label: 'Not found in your documents', tone: 'warn' },
};

function AnswerView({ answer, onOpen }: { answer: Answer; onOpen: (c: Citation) => void }) {
  const g = GROUNDING[answer.grounding];
  return (
    <li className="flex flex-col gap-3">
      <p className="max-w-[85%] self-end rounded-2xl bg-accent px-4 py-3 font-medium break-words text-on-accent">{answer.question}</p>
      <div className="flex flex-col items-start gap-2">
        <Pill tone={g.tone}>{g.label}</Pill>
        {answer.grounding === 'not_found' ? (
          <p>Your documents don't answer this, so there is no sourced answer to give.</p>
        ) : (
          <p className="text-[17px] leading-relaxed">
            {answer.parts.map((p, i) => (
              <span key={i}>
                {p.text}{' '}
                <button type="button" aria-label={`Source: ${p.citation.documentName}, page ${p.citation.page}`} className="mr-1 rounded-lg bg-tint px-2 py-0.5 text-sm font-bold text-accent" onClick={() => onOpen(p.citation)}>
                  {`p. ${p.citation.page}`}
                </button>{' '}
              </span>
            ))}
          </p>
        )}
        {answer.grounding === 'partial' && <p className="text-sm text-mute">Some of the answer had no exact support, so it was left out.</p>}
      </div>
    </li>
  );
}

const squash = (s: string) => s.normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{M}\p{N}]+/gu, '');

function PageView({ citation, onClose }: { citation: Citation; onClose: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  const q = useQuery({ queryKey: ['page', citation.documentId, citation.page], queryFn: () => api.page(citation.documentId, citation.page) });
  useEffect(() => void ref.current?.showModal(), []);
  // scrollIntoView returns a promise in newer browsers, which React would take for a clean-up function.
  useEffect(() => void ref.current?.querySelector('mark')?.scrollIntoView({ block: 'center' }), [q.data]);
  const quote = squash(citation.quote);
  return (
    <dialog ref={ref} aria-label={`${citation.documentName}, page ${citation.page}`} onClose={onClose} onClick={(e) => e.target === e.currentTarget && ref.current?.close()} className="m-auto max-h-[88dvh] w-[min(46rem,calc(100vw-2rem))] overflow-auto rounded-2xl bg-white p-0 text-[#14203a] backdrop:bg-black/60">
      <div className="sticky top-0 flex items-center justify-between gap-3 border-b border-[#d5deee] bg-white px-5 py-3">
        <div className="min-w-0">
          <h2 className="text-lg font-semibold break-words">{citation.documentName}</h2>
          <p className="text-sm text-[#4a5872]">Page {citation.page}{q.data && ` of ${q.data.pageCount}`}, text as read by Sarvam</p>
        </div>
        <button type="button" aria-label="Close" className="grid size-11 shrink-0 place-items-center rounded-xl border border-[#d5deee]" onClick={() => ref.current?.close()}><Icon name="close" /></button>
      </div>
      <div className="flex flex-col gap-3 p-5 sm:p-8">
        <p className="rounded-lg bg-[#eaf1ff] p-3 text-[15px]"><strong>Quoted:</strong> “{citation.quote}”</p>
        {q.isPending && <Skeleton />}
        {q.error && <p className="font-medium">This page is no longer available. The document may have been deleted.</p>}
        {q.data?.blocks.map((b, i) => {
          const text = squash(b.text);
          const hit = text.length > 7 && (text.includes(quote) || quote.includes(text));
          if (b.kind.includes('title')) return <h3 key={i} className="mt-2 text-xl leading-tight font-bold">{b.text}</h3>;
          return <p key={i} className="leading-relaxed whitespace-pre-line">{hit ? <mark className="bg-[#cfe0ff] text-inherit">{b.text}</mark> : b.text}</p>;
        })}
      </div>
    </dialog>
  );
}

export function Documents() {
  const qc = useQueryClient();
  const docs = useQuery({ queryKey: ['documents'], queryFn: api.documents, refetchInterval: (q) => (q.state.data?.some(busy) ? 1500 : false) });
  const answers = useQuery({ queryKey: ['answers'], queryFn: api.answers });
  const [question, setQuestion] = useState('');
  const [open, setOpen] = useState<Citation | null>(null);
  const end = useRef<HTMLLIElement>(null);
  const ask = useMutation({
    mutationFn: (q: string) => api.ask({ question: q, documentIds: [] }),
    onSuccess: (a) => {
      qc.setQueryData<Answer[]>(['answers'], (old = []) => [...old, a]);
      setQuestion('');
      requestAnimationFrame(() => end.current?.scrollIntoView({ block: 'nearest' }));
    },
  });
  if (docs.isPending) return <Skeleton className="h-96" />;
  if (docs.error) return <ErrorNote error={docs.error} onRetry={() => void docs.refetch()} />;
  const ready = docs.data.filter((d) => d.status === 'ready').length;
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (question.trim().length >= 3) ask.mutate(question.trim());
  };
  return (
    <>
      <PageHeader title="Ask your documents">Every answer shows the page it came from, or says it isn't there.</PageHeader>
      <div className="grid items-start gap-5 xl:grid-cols-[minmax(0,1fr)_minmax(0,1.6fr)]">
        <Library documents={docs.data} />
        <Panel aria-label="Questions and answers" className="flex flex-col gap-5">
          {answers.error && <ErrorNote error={answers.error} onRetry={() => void answers.refetch()} />}
          {answers.data?.length ? (
            <ul className="flex max-h-[60dvh] flex-col gap-6 overflow-y-auto pr-1" aria-live="polite">
              {answers.data.map((a) => <AnswerView key={a.id} answer={a} onOpen={setOpen} />)}
              <li ref={end} aria-hidden="true" />
            </ul>
          ) : (
            <p className="text-mute">{ready ? 'Ask something your documents should answer. Then try something they cannot.' : 'Upload a document to start asking.'}</p>
          )}
          {ask.error && <ErrorNote error={ask.error} />}
          <form className="flex flex-wrap gap-2.5" onSubmit={submit}>
            <input aria-label="Your question" className="h-12 min-w-0 flex-[1_1_200px] rounded-xl border border-line bg-well px-4" maxLength={600} disabled={!ready || ask.isPending} value={question} placeholder={ready ? `Ask ${plural(ready, 'document')}` : 'No document is ready yet'} onChange={(e) => setQuestion(e.target.value)} />
            <Button type="submit" className="min-h-12" busy={ask.isPending} disabled={!ready || question.trim().length < 3}>{ask.isPending ? 'Checking sources' : 'Ask'}</Button>
          </form>
        </Panel>
      </div>
      {open && <PageView citation={open} onClose={() => setOpen(null)} />}
    </>
  );
}
