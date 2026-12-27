import { LANGUAGES, type Answer, type DocumentInfo } from '@doneloop/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { api } from '../api.ts';
import { useAssist } from '../assist.tsx';
import { plural } from '../format.ts';
import { AnswerBody, PageView } from '../ui/Answer.tsx';
import { CourseTabs } from './Courses.tsx';
import { Button, ErrorNote, Icon, PageHeader, Panel, Pill, Skeleton } from '../ui/kit.tsx';
import { Mic } from '../ui/Voice.tsx';
import { Picture } from '../ui/Picture.tsx';

const STATUS: Record<DocumentInfo['status'], { label: string; tone: 'accent' | 'ok' | 'bad' }> = {
  queued: { label: 'Waiting', tone: 'accent' },
  reading: { label: 'Reading pages', tone: 'accent' },
  indexing: { label: 'Preparing for search', tone: 'accent' },
  ready: { label: 'Ready', tone: 'ok' },
  failed: { label: 'Failed', tone: 'bad' },
};
const busy = (d: DocumentInfo) => d.status !== 'ready' && d.status !== 'failed';
const SORTS = {
  new: ['Newest first', (a: DocumentInfo, b: DocumentInfo) => b.createdAt.localeCompare(a.createdAt)],
  name: ['Name', (a: DocumentInfo, b: DocumentInfo) => a.name.localeCompare(b.name)],
  size: ['Most pages', (a: DocumentInfo, b: DocumentInfo) => (b.pageCount ?? 0) - (a.pageCount ?? 0)],
} as const;
const CONTROL = 'h-11 rounded-xl border border-line bg-well px-3';
const ACTION = 'min-h-11 font-semibold text-accent disabled:opacity-60';

type Edit = { kind: 'move'; ids: string[] } | { kind: 'rename'; doc: DocumentInfo } | { kind: 'delete'; ids: string[] } | { kind: 'folder' } | { kind: 'unfolder'; name: string };

/** One dialog for everything that changes documents and folders already here. */
function EditDialog({ edit, folders, onFolder, onClose }: { edit: Edit; folders: string[]; onFolder: (name: string | null) => void; onClose: () => void }) {
  const qc = useQueryClient();
  const { selected, setSelected } = useAssist();
  const ref = useRef<HTMLDialogElement>(null);
  const [text, setText] = useState(edit.kind === 'rename' ? edit.doc.name : '');
  useEffect(() => void ref.current?.showModal(), []);
  const save = useMutation({
    mutationFn: async (value: string): Promise<unknown> => {
      if (edit.kind === 'folder') return api.addFolder(value);
      if (edit.kind === 'unfolder') return api.removeFolder(edit.name);
      if (edit.kind === 'rename') return api.updateDocument(edit.doc.id, { name: value });
      return Promise.all(edit.ids.map((id) => (edit.kind === 'move' ? api.updateDocument(id, { folder: value }) : api.deleteDocument(id))));
    },
    onSuccess: (_, value) => {
      if (edit.kind === 'folder') onFolder(value);
      if (edit.kind === 'unfolder') onFolder(null);
      if (edit.kind === 'delete') setSelected(selected.filter((id) => !edit.ids.includes(id)));
      ref.current?.close();
    },
    onSettled: () => qc.invalidateQueries({ queryKey: ['documents'] }),
  });
  const title = edit.kind === 'folder' ? 'New folder' : edit.kind === 'unfolder' ? `Remove the folder ${edit.name}?` : edit.kind === 'rename' ? 'Rename document' : edit.kind === 'move' ? `Move ${plural(edit.ids.length, 'document')}` : `Delete ${plural(edit.ids.length, 'document')} for good?`;
  return (
    <dialog ref={ref} aria-label={title} onClose={onClose} onClick={(e) => e.target === e.currentTarget && ref.current?.close()} className="m-auto w-[min(26rem,calc(100vw-2rem))] rounded-3xl border border-line bg-solid p-5 text-ink backdrop:bg-black/60">
      <h2 className="text-xl font-semibold">{title}</h2>
      {edit.kind === 'delete' && <p className="mt-1 text-mute">The file, its text and its search data are removed. This cannot be undone.</p>}
      {edit.kind === 'unfolder' && <p className="mt-1 text-mute">Its documents are kept. They move to No folder.</p>}
      {edit.kind === 'move' && (
        <div className="mt-3 flex flex-wrap gap-2">
          {folders.map((f) => <Button key={f} kind="secondary" busy={save.isPending} onClick={() => save.mutate(f)}>{f}</Button>)}
          <Button kind="secondary" busy={save.isPending} onClick={() => save.mutate('')}>No folder</Button>
        </div>
      )}
      <form
        className="mt-4 flex flex-col gap-3"
        onSubmit={(e) => {
          e.preventDefault();
          save.mutate(text.trim());
        }}
      >
        {edit.kind !== 'delete' && edit.kind !== 'unfolder' && (
          <label className="flex flex-col gap-1.5 font-medium">
            {edit.kind === 'move' ? 'New folder' : 'Name'}
            <input className={CONTROL} value={text} required maxLength={edit.kind === 'rename' ? 160 : 40} onChange={(e) => setText(e.target.value)} />
          </label>
        )}
        {save.error && <ErrorNote error={save.error} />}
        <div className="flex gap-2">
          <Button type="submit" busy={save.isPending}>{edit.kind === 'delete' ? 'Delete' : edit.kind === 'folder' ? 'Create folder' : edit.kind === 'unfolder' ? 'Remove folder' : edit.kind === 'move' ? 'Create and move' : 'Save'}</Button>
          <Button kind="secondary" onClick={() => ref.current?.close()}>Cancel</Button>
        </div>
      </form>
    </dialog>
  );
}

/** Speak or type a note. Speech comes back as clean text, which can be corrected before it is saved. */
function NoteDialog({ folder, language, onClose }: { folder: string; language: string; onClose: () => void }) {
  const qc = useQueryClient();
  const ref = useRef<HTMLDialogElement>(null);
  const [name, setName] = useState('');
  const [text, setText] = useState('');
  const [speaking, setSpeaking] = useState(false);
  const [leaving, setLeaving] = useState(false);
  useEffect(() => void ref.current?.showModal(), []);
  const save = useMutation({ mutationFn: () => api.addNote({ name: name.trim(), text: text.trim(), folder, language }), onSuccess: () => ref.current?.close(), onSettled: () => qc.invalidateQueries({ queryKey: ['documents'] }) });
  const leave = () => {
    if ((text.trim() || speaking) && !leaving) setLeaving(true);
    else ref.current?.close();
  };
  return (
    <dialog ref={ref} aria-label="New note" onClose={onClose} onCancel={(e) => { if (e.target !== ref.current) return; e.preventDefault(); leave(); }} className="m-auto w-[min(36rem,calc(100vw-2rem))] rounded-3xl border border-line bg-solid p-5 text-ink backdrop:bg-black/60">
      <h2 className="text-xl font-semibold">New note</h2>
      <p className="mt-1 text-mute">Say what you learned. It is written down without the "um"s, and you can correct it before saving.</p>
      <form className="mt-4 flex flex-col gap-3" onSubmit={(e) => { e.preventDefault(); save.mutate(); }}>
        <label className="flex flex-col gap-1.5 font-medium">Name<input className={CONTROL} value={name} required maxLength={160} onChange={(e) => setName(e.target.value)} /></label>
        <label className="flex flex-col gap-1.5 font-medium">Note<textarea className="min-h-44 rounded-xl border border-line bg-well p-3 font-normal" value={text} required minLength={20} maxLength={20_000} onChange={(e) => { setText(e.target.value); setLeaving(false); }} /></label>
        <Mic write={api.dictate} onActive={setSpeaking} disabled={save.isPending} onText={(t) => { setText((old) => (old.trim() ? `${old.trimEnd()} ${t}` : t)); setLeaving(false); }} />
        {save.error && <ErrorNote error={save.error} />}
        {leaving && <p role="alert" className="text-warn">This note is not saved. Press Discard to close it anyway.</p>}
        <div className="flex gap-2">
          <Button type="submit" busy={save.isPending} disabled={speaking || !name.trim() || text.trim().length < 20}>Save note</Button>
          <Button kind="secondary" onClick={leave}>{leaving ? 'Discard' : 'Cancel'}</Button>
        </div>
      </form>
    </dialog>
  );
}

function Card({ doc, on, onSelect, onOpen, onEdit, onRetry }: { doc: DocumentInfo; on: boolean; onSelect: () => void; onOpen: () => void; onEdit: (e: Edit) => void; onRetry: () => void }) {
  const s = STATUS[doc.status];
  return (
    <li className={`doc glass flex min-w-0 flex-col gap-3 p-3.5 ${on ? 'doc-on' : ''}`} draggable onDragStart={(e) => e.dataTransfer.setData('text/doneloop', doc.id)}>
      <button type="button" aria-label={`Open ${doc.name}`} disabled={doc.status !== 'ready'} onClick={onOpen} className="sheets relative block h-44 w-full text-left">
        <span aria-hidden="true" className="sheet sheet-3" />
        <span aria-hidden="true" className="sheet sheet-2" />
        <span className="sheet sheet-1 overflow-hidden p-3.5 text-[13px] leading-snug whitespace-pre-line">
          {doc.preview ?? (busy(doc) ? 'Reading this document' : doc.status === 'failed' ? 'This document could not be read' : 'Open to read the text')}
        </span>
        {busy(doc) && <span aria-hidden="true" className="scan" />}
      </button>
      <div className="flex items-start gap-2.5">
        <input type="checkbox" className="tick mt-0.5 size-5.5 shrink-0" aria-label={`Select ${doc.name}`} checked={on} disabled={doc.status !== 'ready'} onChange={onSelect} />
        <div className="min-w-0 flex-1">
          <p className="line-clamp-2 font-semibold break-words" title={doc.name}>{doc.name}</p>
          <p className="text-sm text-mute">{[doc.pageCount && plural(doc.pageCount, 'page'), doc.folder].filter(Boolean).join(', ')}</p>
        </div>
      </div>
      {doc.error && <p className="text-sm text-bad">{doc.error}</p>}
      {doc.warning && <p className="text-sm text-warn">{doc.warning}</p>}
      <div className="mt-auto flex flex-wrap items-center gap-x-4 border-t border-line pt-1.5 text-[15px]">
        {doc.status !== 'ready' && <Pill tone={s.tone}>{s.label}</Pill>}
        {doc.status === 'failed' && <button type="button" className={ACTION} onClick={onRetry}>Try again</button>}
        <button type="button" aria-label={`Move ${doc.name}`} className={ACTION} onClick={() => onEdit({ kind: 'move', ids: [doc.id] })}>Move</button>
        <button type="button" aria-label={`Rename ${doc.name}`} className={ACTION} onClick={() => onEdit({ kind: 'rename', doc })}>Rename</button>
        <a href={`/api/v1/documents/${doc.id}/file`} download aria-label={`Download ${doc.name}`} className="inline-flex min-h-11 items-center font-semibold text-accent">Download</a>
        <button type="button" aria-label={`Delete ${doc.name}`} className="min-h-11 font-semibold text-mute hover:text-bad" onClick={() => onEdit({ kind: 'delete', ids: [doc.id] })}>Delete</button>
      </div>
    </li>
  );
}

function Folder({ name, count, on, onClick, onDrop }: { name: string; count: number; on: boolean; onClick: () => void; onDrop?: (id: string) => void }) {
  const [over, setOver] = useState(false);
  return (
    <button
      type="button" aria-pressed={on} onClick={onClick}
      className={`folder min-h-24 min-w-36 shrink-0 p-3 pt-5 text-left ${on ? 'folder-on' : ''} ${over ? 'folder-over' : ''}`}
      onDragOver={(e) => {
        if (!onDrop || !e.dataTransfer.types.includes('text/doneloop')) return;
        e.preventDefault();
        setOver(true);
      }}
      onDragLeave={() => setOver(false)}
      onDrop={(e) => {
        setOver(false);
        const id = e.dataTransfer.getData('text/doneloop');
        if (!id || !onDrop) return;
        e.preventDefault();
        onDrop(id);
      }}
    >
      <span className="block truncate font-semibold">{name}</span>
      <span className="text-sm text-mute">{plural(count, 'document')}</span>
    </button>
  );
}

/** Shown whenever the chat is not open beside the page. */
function Questions({ ready }: { ready: number }) {
  const qc = useQueryClient();
  const { selected } = useAssist();
  const answers = useQuery({ queryKey: ['answers'], queryFn: api.answers });
  const [question, setQuestion] = useState('');
  const ask = useMutation({
    mutationFn: (q: string) => api.ask({ question: q, documentIds: selected }),
    onSuccess: (a) => {
      qc.setQueryData<Answer[]>(['answers'], (old = []) => [...old, a]);
      setQuestion('');
    },
  });
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (question.trim().length >= 3) ask.mutate(question.trim());
  };
  const scope = selected.length || ready;
  return (
    <Panel aria-label="Questions and answers" className="flex flex-col gap-5">
      {answers.error && <ErrorNote error={answers.error} onRetry={() => void answers.refetch()} />}
      {answers.data?.length ? (
        <ul className="flex max-h-[60dvh] flex-col gap-6 overflow-y-auto pr-1" aria-live="polite">
          {answers.data.map((a) => (
            <li key={a.id} className="flex flex-col gap-3">
              <p className="max-w-[85%] self-end rounded-2xl bg-accent px-4 py-3 font-medium break-words text-on-accent">{a.question}</p>
              <AnswerBody answer={a} />
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-mute">{ready ? 'Ask something your documents should answer. Then try something they cannot.' : 'Upload a document to start asking.'}</p>
      )}
      {ask.error && <ErrorNote error={ask.error} />}
      <form className="flex flex-wrap gap-2.5" onSubmit={submit}>
        <input aria-label="Your question" className="h-12 min-w-0 flex-[1_1_200px] rounded-xl border border-line bg-well px-4" maxLength={600} disabled={!ready || ask.isPending} value={question} placeholder={ready ? `Ask ${plural(scope, 'document')}` : 'No document is ready yet'} onChange={(e) => setQuestion(e.target.value)} />
        <Button type="submit" className="min-h-12" busy={ask.isPending} disabled={!ready || question.trim().length < 3}>{ask.isPending ? 'Checking sources' : 'Ask'}</Button>
      </form>
    </Panel>
  );
}

export function Documents() {
  const qc = useQueryClient();
  const { selected, setSelected, chat } = useAssist();
  const docs = useQuery({ queryKey: ['documents'], queryFn: api.documents, refetchInterval: (q) => (q.state.data?.some(busy) ? 1500 : false) });
  const made = useQuery({ queryKey: ['documents', 'folders'], queryFn: api.folders });
  const refresh = () => qc.invalidateQueries({ queryKey: ['documents'] });
  const [language, setLanguage] = useState('en-IN');
  const [folder, setFolder] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [sort, setSort] = useState<keyof typeof SORTS>('new');
  const [edit, setEdit] = useState<Edit | null>(null);
  const [open, setOpen] = useState<DocumentInfo | null>(null);
  const [noting, setNoting] = useState(false);
  const [dropping, setDropping] = useState(false);
  const file = useRef<HTMLInputElement>(null);
  const upload = useMutation({
    mutationFn: async (files: File[]) => {
      for (const f of files) {
        const d = await api.upload(f, language);
        if (folder) await api.updateDocument(d.id, { folder });
      }
    },
    onSettled: refresh,
  });
  const retry = useMutation({ mutationFn: api.retryDocument, onSettled: refresh });
  const move = useMutation({ mutationFn: (v: { id: string; folder: string }) => api.updateDocument(v.id, { folder: v.folder }), onSettled: refresh });
  const staff = useQuery({ queryKey: ['me'], queryFn: api.me }).data?.role === 'admin';
  if (docs.isPending) return <Skeleton className="h-96" />;
  if (docs.error) return <ErrorNote error={docs.error} onRetry={() => void docs.refetch()} />;
  const all = docs.data;
  const folders = [...new Set([...(made.data ?? []), ...all.map((d) => d.folder).filter(Boolean)])].sort((a, b) => a.localeCompare(b));
  const current = folder && !folders.includes(folder) ? null : folder;
  const shown = all
    .filter((d) => (current === null || d.folder === current) && `${d.name} ${d.preview ?? ''}`.toLowerCase().includes(search.trim().toLowerCase()))
    .sort(SORTS[sort][1]);
  const empty = current !== null && !all.some((d) => d.folder === current);
  const ready = all.filter((d) => d.status === 'ready').length;
  const picked = selected.filter((id) => all.some((d) => d.id === id));
  const error = upload.error ?? retry.error ?? move.error ?? made.error;
  const isFile = (e: React.DragEvent) => e.dataTransfer.types.includes('Files');
  return (
    <div
      className="flex flex-col gap-5"
      onDragOver={(e) => {
        if (!isFile(e)) return;
        e.preventDefault();
        setDropping(true);
      }}
      onDragLeave={(e) => !e.currentTarget.contains(e.relatedTarget as Node | null) && setDropping(false)}
      onDrop={(e) => {
        if (!isFile(e)) return;
        e.preventDefault();
        setDropping(false);
        upload.mutate([...e.dataTransfer.files]);
      }}
    >
      {staff ? <><PageHeader title="Syllabus files">Add a syllabus here, then make topics from it.</PageHeader><CourseTabs now="files" /></> : <PageHeader title="Documents">Ask about them, and every answer shows the page it came from, or says it isn't there.</PageHeader>}
      <Panel aria-label="Add and find" className={`flex flex-wrap items-center gap-3 ${dropping ? 'dropping' : ''}`}>
        <label className="relative min-w-0 flex-[1_1_200px]">
          <span className="sr-only">Search documents</span>
          <span className="pointer-events-none absolute top-3 left-3 text-mute"><Icon name="search" /></span>
          <input type="search" className={`${CONTROL} w-full pl-10`} placeholder="Search names and first lines" value={search} onChange={(e) => setSearch(e.target.value)} />
        </label>
        <select aria-label="Sort by" className={CONTROL} value={sort} onChange={(e) => setSort(e.target.value as keyof typeof SORTS)}>
          {Object.entries(SORTS).map(([k, [label]]) => <option key={k} value={k}>{label}</option>)}
        </select>
        <select aria-label="Language of the document" className={CONTROL} value={language} onChange={(e) => setLanguage(e.target.value)}>
          {Object.entries(LANGUAGES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
        </select>
        <input
          ref={file} type="file" multiple accept=".pdf,.png,.jpg,.jpeg" className="sr-only" tabIndex={-1} aria-label="Document file"
          onChange={(e) => {
            const f = [...(e.target.files ?? [])];
            e.target.value = '';
            if (f.length) upload.mutate(f);
          }}
        />
        <Button busy={upload.isPending} onClick={() => file.current?.click()}><Icon name="upload" size={18} />{upload.isPending ? 'Uploading' : 'Upload'}</Button>
        <Button kind="secondary" onClick={() => setNoting(true)}><Icon name="mic" size={18} />Speak a note</Button>
        <p className="w-full text-sm text-mute">{dropping ? 'Drop to upload.' : "Drop files anywhere here. PDF, PNG or JPG, up to 15 MB and 80 pages. Sarvam reads them, so don't upload anything confidential."}</p>
      </Panel>
      {error && <ErrorNote error={error} />}
      <div className="flex flex-col gap-1">
        <div role="group" aria-label="Folders" className="flex gap-3 overflow-x-auto px-1 pt-2 pb-3">
          <Folder name="All documents" count={all.length} on={current === null} onClick={() => setFolder(null)} onDrop={(id) => move.mutate({ id, folder: '' })} />
          <button type="button" className="folder folder-new flex min-h-24 min-w-36 shrink-0 flex-col items-start justify-center gap-1 p-3 pt-5 font-semibold text-accent" onClick={() => setEdit({ kind: 'folder' })}><Icon name="folder" size={20} />New folder</button>
          {folders.map((f) => <Folder key={f} name={f} count={all.filter((d) => d.folder === f).length} on={current === f} onClick={() => setFolder(f)} onDrop={(id) => move.mutate({ id, folder: f })} />)}
        </div>
        {current !== null && <button type="button" className={`${ACTION} self-start px-1`} onClick={() => setEdit({ kind: 'unfolder', name: current })}>Remove this folder</button>}
      </div>
      {picked.length > 0 && (
        <div role="status" className="flex flex-wrap items-center gap-x-5 rounded-2xl bg-tint px-4 py-1">
          <span className="font-semibold">{`${picked.length} selected`}</span>
          <span className="text-mute">Questions use only these.</span>
          <button type="button" className={ACTION} onClick={() => setEdit({ kind: 'move', ids: picked })}>Move</button>
          <button type="button" className="min-h-11 font-semibold text-bad" onClick={() => setEdit({ kind: 'delete', ids: picked })}>Delete</button>
          <button type="button" className={ACTION} onClick={() => setSelected([])}>Clear</button>
        </div>
      )}
      {shown.length ? (
        <ul className="grid grid-cols-[repeat(auto-fill,minmax(min(100%,230px),1fr))] gap-4">
          {shown.map((d) => (
            <Card
              key={d.id} doc={d} on={picked.includes(d.id)} onOpen={() => setOpen(d)} onEdit={setEdit} onRetry={() => retry.mutate(d.id)}
              onSelect={() => setSelected(picked.includes(d.id) ? picked.filter((x) => x !== d.id) : [...picked, d.id])}
            />
          ))}
        </ul>
      ) : (
        <Panel className="grid place-items-center gap-1 py-12 text-center">
          <span aria-hidden="true" className="sheets relative mb-4 block h-32 w-28"><span className="sheet sheet-3" /><span className="sheet sheet-2" /><span className="sheet sheet-1" /></span>
          <h2 className="text-xl font-semibold">{empty ? `${current} is empty` : all.length ? 'No document matches' : 'Nothing here yet'}</h2>
          <p className="text-mute">{empty ? 'Upload now to add files to this folder, or use Move on a document you already have.' : all.length ? 'Try another word or folder.' : 'Upload notes, a chapter or a photo of a page.'}</p>
        </Panel>
      )}
      <div className={chat ? 'xl:hidden' : ''}><Questions ready={ready} /></div>
      {noting && <NoteDialog folder={current ?? ''} language={language} onClose={() => setNoting(false)} />}
      {edit && <EditDialog edit={edit} folders={folders} onFolder={setFolder} onClose={() => setEdit(null)} />}
      {open && <PageView at={{ documentId: open.id, documentName: open.name, page: 1 }} onClose={() => setOpen(null)}>{open.picture && <Picture doc={open} />}</PageView>}
    </div>
  );
}
