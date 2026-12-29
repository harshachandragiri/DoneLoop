import { type DocumentInfo, type FoundText, folderParts, folderPath, folderTrail, inFolder } from '@doneloop/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef, useState } from 'react';
import { api } from '../api.ts';
import { useAssist } from '../assist.tsx';
import { plural } from '../format.ts';
import { PageView } from '../ui/Answer.tsx';
import { FILES, reading } from '../ui/Attach.tsx';
import { FileLanguage, fileLanguage } from '../ui/FileLanguage.tsx';
import { Menu, MenuItem } from '../ui/Menu.tsx';
import { CourseTabs } from './Courses.tsx';
import { Button, ErrorNote, Icon, PageHeader, Panel, Pill, Skeleton } from '../ui/kit.tsx';
import { Mic } from '../ui/Voice.tsx';
import { Picture } from '../ui/Picture.tsx';
import { fromDrop, fromPicker, MOST, sortOut, type Put } from '../ui/upload.ts';

const STATUS: Record<DocumentInfo['status'], { label: string; tone: 'accent' | 'ok' | 'bad' }> = {
  queued: { label: 'Waiting', tone: 'accent' },
  reading: { label: 'Reading pages', tone: 'accent' },
  indexing: { label: 'Preparing for search', tone: 'accent' },
  ready: { label: 'Ready', tone: 'ok' },
  failed: { label: 'Failed', tone: 'bad' },
};
const SORTS = {
  new: ['Newest first', (a: DocumentInfo, b: DocumentInfo) => b.createdAt.localeCompare(a.createdAt)],
  name: ['Name', (a: DocumentInfo, b: DocumentInfo) => a.name.localeCompare(b.name)],
  size: ['Most pages', (a: DocumentInfo, b: DocumentInfo) => (b.pageCount ?? 0) - (a.pageCount ?? 0)],
} as const;
const CONTROL = 'h-11 rounded-xl border border-line bg-well px-3';
const ACTION = 'min-h-11 font-semibold text-accent disabled:opacity-60';

type Edit = { kind: 'move'; ids: string[] } | { kind: 'rename'; doc: DocumentInfo } | { kind: 'delete'; ids: string[] } | { kind: 'folder' } | { kind: 'refolder'; path: string } | { kind: 'unfolder'; path: string };
const nameOf = (path: string) => folderParts(path).at(-1) ?? '';
const parentOf = (path: string) => folderTrail(path).at(-2) ?? '';

/** One dialog for everything that changes documents and folders already here. */
function EditDialog({ edit, folders, into, onDone, onClose }: { edit: Edit; folders: string[]; /** The open folder. */ into: string; onDone: () => void; onClose: () => void }) {
  const qc = useQueryClient();
  const { selected, setSelected } = useAssist();
  const ref = useRef<HTMLDialogElement>(null);
  const [text, setText] = useState(edit.kind === 'rename' ? edit.doc.name : edit.kind === 'refolder' ? nameOf(edit.path) : '');
  useEffect(() => void ref.current?.showModal(), []);
  const save = useMutation({
    mutationFn: async (value: string): Promise<unknown> => {
      if (edit.kind === 'folder') return api.addFolder(folderPath(into, value));
      if (edit.kind === 'refolder') return api.renameFolder(edit.path, folderPath(parentOf(edit.path), value));
      if (edit.kind === 'unfolder') return api.removeFolder(edit.path);
      if (edit.kind === 'rename') return api.updateDocument(edit.doc.id, { name: value });
      return Promise.all(edit.ids.map((id) => (edit.kind === 'move' ? api.updateDocument(id, { folder: value }) : api.deleteDocument(id))));
    },
    onSuccess: () => {
      if (edit.kind === 'delete') setSelected(selected.filter((id) => !edit.ids.includes(id)));
      if (edit.kind === 'delete' || edit.kind === 'move') onDone();
      ref.current?.close();
    },
    onSettled: () => qc.invalidateQueries({ queryKey: ['documents'] }),
  });
  const title = edit.kind === 'folder' ? (into ? `New folder in ${nameOf(into)}` : 'New folder') : edit.kind === 'refolder' ? 'Rename folder' : edit.kind === 'unfolder' ? `Remove the folder ${nameOf(edit.path)}?` : edit.kind === 'rename' ? 'Rename document' : edit.kind === 'move' ? `Move ${plural(edit.ids.length, 'document')}` : `Delete ${plural(edit.ids.length, 'document')} for good?`;
  return (
    <dialog ref={ref} aria-label={title} onClose={onClose} onClick={(e) => e.target === e.currentTarget && ref.current?.close()} className="m-auto w-[min(26rem,calc(100vw-2rem))] rounded-3xl border border-line bg-solid p-5 text-ink backdrop:bg-black/60">
      <h2 className="text-xl font-semibold">{title}</h2>
      {edit.kind === 'delete' && <p className="mt-1 text-mute">The file, its text and its search data are removed. This cannot be undone.</p>}
      {edit.kind === 'unfolder' && <p className="mt-1 text-mute">{`Nothing in it is deleted. It moves to ${nameOf(parentOf(edit.path)) || 'All files'}.`}</p>}
      {edit.kind === 'move' && (
        <div className="mt-3 flex max-h-[40dvh] flex-col overflow-y-auto rounded-xl border border-line p-1.5">
          {['', ...folders].map((f) => (
            <button key={f} type="button" disabled={save.isPending} aria-label={f || 'All files'} style={{ paddingLeft: `${0.75 + folderParts(f).length * 1.1}rem` }} className="flex min-h-11 shrink-0 items-center gap-2.5 rounded-lg pr-3 text-left font-medium hover:bg-tint disabled:opacity-60" onClick={() => save.mutate(f)}><span className="text-accent"><Icon name="folder" size={18} /></span><span className="min-w-0 truncate">{nameOf(f) || 'All files'}</span>{f === into && <span className="ml-auto text-sm font-normal text-mute">Open now</span>}</button>
          ))}
        </div>
      )}
      <form
        className="mt-4 flex flex-col gap-3"
        onSubmit={(e) => {
          e.preventDefault();
          save.mutate(edit.kind === 'move' ? folderPath(into, text.trim()) : text.trim());
        }}
      >
        {edit.kind !== 'delete' && edit.kind !== 'unfolder' && (
          <label className="flex flex-col gap-1.5 font-medium">
            {edit.kind === 'move' ? 'Or a new folder' : 'Name'}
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

/** A document: open it, tick it, or choose what to do from one menu. */
function Card({ doc, on, any, place, onSelect, onOpen, onAsk, onEdit, onRetry }: { doc: DocumentInfo; on: boolean; any: boolean; /** Says which folder it is in, when that is not plain. */ place: boolean; onSelect: () => void; onOpen: () => void; onAsk: () => void; onEdit: (e: Edit) => void; onRetry: () => void }) {
  const s = STATUS[doc.status];
  const ready = doc.status === 'ready';
  return (
    <li className={`doc glass group relative flex min-w-0 flex-col gap-2.5 p-3 has-[[aria-expanded=true]]:z-20 ${on ? 'doc-on' : ''}`} draggable onDragStart={(e) => e.dataTransfer.setData('text/doneloop', doc.id)}>
      <button type="button" aria-label={`Open ${doc.name}`} disabled={!ready} onClick={onOpen} className="page relative flex h-36 w-full items-start overflow-hidden rounded-xl p-3 pr-11 text-left text-[12.5px] leading-snug whitespace-pre-line">
        <span className="min-w-0 flex-1 break-words">{doc.preview ?? (reading(doc) ? 'Reading this document' : ready ? 'Open to read the text' : 'This document could not be read')}</span>
        {reading(doc) && <span aria-hidden="true" className="scan" />}
      </button>
      {ready && <input type="checkbox" className={`tick absolute top-5 right-5 size-6 bg-solid focus-visible:opacity-100 ${on || any ? '' : 'pointer-fine:opacity-0 pointer-fine:group-hover:opacity-100'}`} aria-label={`Select ${doc.name}`} checked={on} onChange={onSelect} />}
      <div className="flex items-start gap-1">
        <div className="min-w-0 flex-1 pl-0.5">
          <p className="line-clamp-2 leading-snug font-semibold break-words" title={doc.name}>{doc.name}</p>
          <p className="mt-0.5 text-sm text-mute">{[doc.pageCount && plural(doc.pageCount, 'page'), place && (doc.folder || 'All files')].filter(Boolean).join(', ')}</p>
        </div>
        <Menu label={`Actions for ${doc.name}`} className="-mt-1.5 -mr-1.5 grid size-11 place-items-center rounded-xl text-mute hover:bg-tint hover:text-ink" trigger={<Icon name="more" size={22} />}>
          {ready && <MenuItem icon="chat" onClick={onAsk}>Ask about it</MenuItem>}
          {doc.status === 'failed' && <MenuItem icon="retry" onClick={onRetry}>Try again</MenuItem>}
          <MenuItem icon="folder" onClick={() => onEdit({ kind: 'move', ids: [doc.id] })}>Move</MenuItem>
          <MenuItem icon="pen" onClick={() => onEdit({ kind: 'rename', doc })}>Rename</MenuItem>
          <MenuItem icon="download" href={`/api/v1/documents/${doc.id}/file`}>Download</MenuItem>
          <MenuItem icon="close" bad onClick={() => onEdit({ kind: 'delete', ids: [doc.id] })}>Delete</MenuItem>
        </Menu>
      </div>
      {!ready && <p><Pill tone={s.tone}>{s.label}</Pill></p>}
      {doc.error && <p className="text-sm text-bad">{doc.error}</p>}
      {doc.warning && <p className="text-sm text-warn">{doc.warning}</p>}
    </li>
  );
}

/** What can be dropped on a folder, here or in the path at the top: a document of this page, or files and folders from the device. */
function useDrop(onDoc: (id: string) => void, onFiles: (data: DataTransfer) => void) {
  const [over, setOver] = useState(false);
  const fits = (e: React.DragEvent) => e.dataTransfer.types.includes('text/doneloop') || e.dataTransfer.types.includes('Files');
  return {
    over,
    drop: {
      onDragOver: (e: React.DragEvent) => {
        if (!fits(e)) return;
        e.preventDefault();
        setOver(true);
      },
      onDragLeave: (e: React.DragEvent) => !e.currentTarget.contains(e.relatedTarget as Node | null) && setOver(false),
      onDrop: (e: React.DragEvent) => {
        setOver(false);
        if (!fits(e)) return;
        e.preventDefault();
        const id = e.dataTransfer.getData('text/doneloop');
        if (id) onDoc(id);
        else onFiles(e.dataTransfer);
      },
    },
  };
}
type Dropping = { onDoc: (id: string) => void; onFiles: (data: DataTransfer) => void };

function Folder({ path, docs, onOpen, onUpload, onAsk, onEdit, onDoc, onFiles }: { path: string; docs: DocumentInfo[]; onOpen: () => void; onUpload: () => void; onAsk: (ids: string[]) => void; onEdit: (e: Edit) => void } & Dropping) {
  const { over, drop } = useDrop(onDoc, onFiles);
  const name = nameOf(path);
  const ready = docs.filter((d) => d.status === 'ready');
  return (
    <li {...drop} className={`glass flex min-w-0 items-center has-[[aria-expanded=true]]:z-20 ${over ? 'doc-on' : ''}`}>
      <button type="button" aria-label={`Open the folder ${name}`} className="flex min-h-16 min-w-0 flex-1 items-center gap-3 rounded-2xl py-2 pl-4 text-left" onClick={onOpen}>
        <span className="text-accent"><Icon name="folder" size={26} /></span>
        <span className="min-w-0"><span className="block truncate font-semibold" title={name}>{name}</span><span className="block text-sm text-mute">{docs.length ? plural(docs.length, 'document') : 'Empty'}</span></span>
      </button>
      <Menu label={`Actions for the folder ${name}`} className="mr-1 grid size-11 place-items-center rounded-xl text-mute hover:bg-tint hover:text-ink" trigger={<Icon name="more" size={22} />}>
        <MenuItem icon="upload" onClick={onUpload}>Upload files here</MenuItem>
        {ready.length > 0 && <MenuItem icon="chat" onClick={() => onAsk(ready.map((d) => d.id))}>Ask about it</MenuItem>}
        <MenuItem icon="pen" onClick={() => onEdit({ kind: 'refolder', path })}>Rename</MenuItem>
        <MenuItem icon="close" bad onClick={() => onEdit({ kind: 'unfolder', path })}>Remove</MenuItem>
      </Menu>
    </li>
  );
}
function Crumb({ path, here, onOpen, onDoc, onFiles }: { path: string; here: boolean; onOpen: () => void } & Dropping) {
  const { over, drop } = useDrop(onDoc, onFiles);
  return <button type="button" {...drop} aria-current={here ? 'page' : undefined} onClick={onOpen} className={`min-h-11 max-w-52 truncate rounded-lg px-2 font-semibold ${over ? 'bg-tint text-accent' : here ? 'text-ink' : 'text-accent hover:bg-tint'}`}>{nameOf(path) || 'All files'}</button>;
}

const CAN_PICK_FOLDERS = 'webkitdirectory' in document.createElement('input');

export function Documents() {
  const qc = useQueryClient();
  const { setSelected, setChat } = useAssist();
  const docs = useQuery({ queryKey: ['documents'], queryFn: api.documents, refetchInterval: (q) => (q.state.data?.some(reading) ? 1500 : false) });
  const made = useQuery({ queryKey: ['documents', 'folders'], queryFn: api.folders });
  const refresh = () => qc.invalidateQueries({ queryKey: ['documents'] });
  const [folder, setFolder] = useState('');
  const [search, setSearch] = useState('');
  const [asked, setAsked] = useState('');
  useEffect(() => {
    const t = setTimeout(() => setAsked(search.trim()), 250);
    return () => clearTimeout(t);
  }, [search]);
  const inText = useQuery({ queryKey: ['documents', 'find', asked], queryFn: () => api.findText(asked), enabled: asked.length > 1, placeholderData: (old) => old });
  const [place, setPlace] = useState<FoundText | null>(null);
  const [sort, setSort] = useState<keyof typeof SORTS>('new');
  const [ticked, setTicked] = useState<string[]>([]);
  const [edit, setEdit] = useState<Edit | null>(null);
  const [open, setOpen] = useState<DocumentInfo | null>(null);
  const [noting, setNoting] = useState(false);
  const [dropping, setDropping] = useState(false);
  const file = useRef<HTMLInputElement>(null);
  const directory = useRef<HTMLInputElement>(null);
  /** The folder that the next chosen files go to. */
  const target = useRef('');
  const [progress, setProgress] = useState('');
  const [notes, setNotes] = useState<string[]>([]);
  const upload = useMutation({
    mutationFn: async (wanted: Promise<Put[]> | Put[]) => {
      setNotes([]);
      const { puts, skipped } = sortOut(await wanted);
      const said = skipped ? [`${plural(skipped, 'file')} left out. Only PDF, PNG and JPG files can be read.`] : [];
      if (puts.length > MOST) return setNotes([`That is ${puts.length} files. Add up to ${MOST} at a time.`, ...said]);
      // One file that is refused does not stop the others.
      for (const [i, { file: f, folder: to }] of puts.entries()) {
        setProgress(puts.length > 1 ? `Uploading ${i + 1} of ${puts.length}` : 'Uploading');
        await api.upload(f, fileLanguage(), false, to).catch((e: Error) => said.push(`${f.name}: ${e.message}`));
        void refresh();
      }
      setNotes(said);
    },
    onSettled: () => { setProgress(''); return refresh(); },
  });
  const retry = useMutation({ mutationFn: api.retryDocument, onSettled: refresh });
  const move = useMutation({ mutationFn: (v: { id: string; folder: string }) => api.updateDocument(v.id, { folder: v.folder }), onSettled: refresh });
  const staff = useQuery({ queryKey: ['me'], queryFn: api.me }).data?.role === 'admin';
  const all = docs.data ?? [];
  const folders = [...new Set([...(made.data ?? []), ...all.map((d) => d.folder)].flatMap(folderTrail))].sort((a, b) => a.localeCompare(b));
  // A folder that was renamed or removed gives way to the nearest one that is still there.
  const current = folderTrail(folder).reverse().find((f) => folders.includes(f)) ?? '';
  if (docs.isPending) return <Skeleton className="h-96" />;
  if (docs.error) return <ErrorNote error={docs.error} onRetry={() => void docs.refetch()} />;
  const words = search.trim().toLowerCase();
  // A search looks in the open folder and in every folder inside it.
  const shown = all
    .filter((d) => (words ? inFolder(d.folder, current) && `${d.name} ${d.preview ?? ''}`.toLowerCase().includes(words) : d.folder === current))
    .sort(SORTS[sort][1]);
  const inside = folders.filter((f) => (words ? f !== current && inFolder(f, current) && nameOf(f).toLowerCase().includes(words) : parentOf(f) === current));
  const hits = words.length > 1 ? (inText.data ?? []).filter((h) => all.some((d) => d.id === h.documentId && inFolder(d.folder, current))) : [];
  const picked = ticked.filter((id) => all.some((d) => d.id === id));
  const error = upload.error ?? retry.error ?? move.error ?? made.error;
  const isFile = (e: React.DragEvent) => e.dataTransfer.types.includes('Files');
  const choose = (to: string, input = file) => {
    target.current = to;
    input.current?.click();
  };
  const go = (to: string) => {
    setFolder(to);
    setSearch('');
    setTicked([]);
  };
  const dropOn = (to: string) => ({ onDoc: (id: string) => move.mutate({ id, folder: to }), onFiles: (data: DataTransfer) => { setDropping(false); upload.mutate(fromDrop(data, to)); } });
  const ask = (ids: string[]) => {
    setSelected(ids);
    setTicked([]);
    setChat(true);
  };
  return (
    <div
      className={`flex min-h-[70dvh] flex-col gap-4 ${dropping ? 'dropping' : ''}`}
      onDragOver={(e) => {
        if (!isFile(e)) return;
        e.preventDefault();
        setDropping(true);
      }}
      onDragLeave={(e) => !e.currentTarget.contains(e.relatedTarget as Node | null) && setDropping(false)}
      onDrop={(e) => {
        // A folder under the pointer has taken it already.
        if (!isFile(e) || e.isDefaultPrevented()) return;
        e.preventDefault();
        setDropping(false);
        upload.mutate(fromDrop(e.dataTransfer, current));
      }}
    >
      <PageHeader
        title={staff ? 'Syllabus files' : 'Documents'}
        action={
          <Menu label="Add" disabled={upload.isPending} className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-accent px-4.5 text-[15px] font-semibold text-on-accent hover:brightness-110 disabled:opacity-60" trigger={<><Icon name="plus" size={18} />{upload.isPending ? progress || 'Uploading' : 'Add'}</>}>
            <MenuItem icon="upload" note="PDF or photo, up to 15 MB and 80 pages. Sarvam reads it, so leave out anything confidential." onClick={() => choose(current)}>Upload files</MenuItem>
            {CAN_PICK_FOLDERS && <MenuItem icon="folder" note={`With the folders inside it, up to ${MOST} files`} onClick={() => choose(current, directory)}>Upload a folder</MenuItem>}
            <MenuItem icon="mic" note="Say it or type it" onClick={() => setNoting(true)}>New note</MenuItem>
            <MenuItem icon="plus" onClick={() => setEdit({ kind: 'folder' })}>New folder</MenuItem>
            <FileLanguage />
          </Menu>
        }
      >
        {staff ? 'Add a syllabus here, then make topics from it.' : 'Choose one and ask about it. Every answer shows the page it came from.'}
      </PageHeader>
      {staff && <CourseTabs now="files" />}
      <input
        ref={file} type="file" multiple accept={FILES} className="sr-only" tabIndex={-1} aria-label="Document file"
        onChange={(e) => {
          const f = [...(e.target.files ?? [])];
          e.target.value = '';
          if (f.length) upload.mutate(f.map((x) => ({ file: x, folder: target.current })));
        }}
      />
      <input
        ref={directory} type="file" multiple {...{ webkitdirectory: '' }} className="sr-only" tabIndex={-1} aria-label="Folder of documents"
        onChange={(e) => {
          const f = [...(e.target.files ?? [])];
          e.target.value = '';
          if (f.length) upload.mutate(fromPicker(f, target.current));
        }}
      />
      {error && <ErrorNote error={error} />}
      {notes.length > 0 && (
        <div role="alert" className="flex items-start gap-3 rounded-xl bg-warn-tint py-1.5 pr-1.5 pl-4">
          <ul className="min-w-0 flex-1 py-2 text-[15px]">{notes.map((n, i) => <li key={i} className="break-words">{n}</li>)}</ul>
          <button type="button" aria-label="Close this message" className="grid size-11 shrink-0 place-items-center rounded-xl" onClick={() => setNotes([])}><Icon name="close" size={18} /></button>
        </div>
      )}
      {picked.length > 0 ? (
        <div role="status" className="flex min-h-11 flex-wrap items-center gap-x-5 rounded-xl bg-tint px-4">
          <span className="font-semibold">{`${picked.length} selected`}</span>
          <button type="button" className={ACTION} onClick={() => ask(picked)}>{picked.length === 1 ? 'Ask about it' : 'Ask about these'}</button>
          <button type="button" className={ACTION} onClick={() => setEdit({ kind: 'move', ids: picked })}>Move</button>
          <button type="button" className="min-h-11 font-semibold text-bad" onClick={() => setEdit({ kind: 'delete', ids: picked })}>Delete</button>
          <button type="button" className="ml-auto min-h-11 font-semibold text-mute hover:text-ink" onClick={() => setTicked([])}>Clear</button>
        </div>
      ) : all.length > 0 && (
        <div className="flex gap-3">
          <label className="relative min-w-0 flex-1">
            <span className="sr-only">Search documents</span>
            <span className="pointer-events-none absolute top-3 left-3 text-mute"><Icon name="search" /></span>
            <input type="search" className={`${CONTROL} w-full pl-10`} placeholder="Search names and text" value={search} onChange={(e) => setSearch(e.target.value)} />
          </label>
          <select aria-label="Sort by" className={`${CONTROL} max-w-36`} value={sort} onChange={(e) => setSort(e.target.value as keyof typeof SORTS)}>
            {Object.entries(SORTS).map(([k, [label]]) => <option key={k} value={k}>{label}</option>)}
          </select>
        </div>
      )}
      {current && (
        <nav aria-label="Folder path" className="-ml-2 flex flex-wrap items-center">
          {['', ...folderTrail(current)].map((f, i) => <span key={f} className="flex min-w-0 items-center">{i > 0 && <span className="text-mute"><Icon name="right" size={16} /></span>}<Crumb path={f} here={f === current} onOpen={() => go(f)} {...dropOn(f)} /></span>)}
        </nav>
      )}
      {inside.length > 0 && (
        <ul aria-label="Folders" className="grid grid-cols-[repeat(auto-fill,minmax(min(100%,210px),1fr))] gap-3">
          {inside.map((f) => <Folder key={f} path={f} docs={all.filter((d) => inFolder(d.folder, f))} onOpen={() => go(f)} onUpload={() => choose(f)} onAsk={ask} onEdit={setEdit} {...dropOn(f)} />)}
        </ul>
      )}
      {shown.length ? (
        <ul className="grid grid-cols-[repeat(auto-fill,minmax(min(100%,210px),1fr))] gap-4">
          {shown.map((d) => (
            <Card
              key={d.id} doc={d} on={picked.includes(d.id)} any={picked.length > 0} place={Boolean(words)} onOpen={() => setOpen(d)} onAsk={() => ask([d.id])} onEdit={setEdit} onRetry={() => retry.mutate(d.id)}
              onSelect={() => setTicked(picked.includes(d.id) ? picked.filter((x) => x !== d.id) : [...picked, d.id])}
            />
          ))}
        </ul>
      ) : inside.length === 0 && !hits.length && !(words && (search.trim() !== asked || inText.isFetching)) && (
        <Panel className="grid place-items-center gap-1 py-14 text-center">
          <span className="mb-3 text-mute"><Icon name={current && !words ? 'folder' : 'doc'} size={40} /></span>
          <h2 className="text-xl font-semibold">{words ? 'Nothing matches' : current ? `${nameOf(current)} is empty` : 'No documents yet'}</h2>
          <p className="max-w-[46ch] text-mute">{words ? 'Try another word, or search from All files.' : current ? 'Add files or a folder here, or move a document in.' : 'Add your notes, a chapter or a photo of a page. You can also drop files or a folder here.'}</p>
          {!words && <Button className="mt-4" busy={upload.isPending} onClick={() => choose(current)}><Icon name="upload" size={18} />Upload files</Button>}
        </Panel>
      )}
      {hits.length > 0 && (
        <section aria-labelledby="in-text">
          <h2 id="in-text" className="text-lg font-semibold">Inside your documents</h2>
          <ul className="mt-3 flex flex-col gap-2">
            {hits.map((h) => (
              <li key={`${h.documentId}${h.page}`}>
                <button type="button" className="w-full rounded-xl border border-line bg-solid px-4 py-3 text-left hover:border-accent" onClick={() => setPlace(h)}>
                  <span className="block text-sm font-semibold break-words">{`${h.documentName}, page ${h.page}`}</span>
                  <span className="block break-words text-mute">{h.before}<mark className="rounded bg-tint font-semibold text-accent">{h.hit}</mark>{h.after}</span>
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}
      {place && <PageView at={{ documentId: place.documentId, documentName: place.documentName, page: place.page, find: place.hit }} onClose={() => setPlace(null)} />}
      {dropping && <p role="status" className="pointer-events-none fixed bottom-6 left-1/2 z-40 -translate-x-1/2 rounded-xl bg-accent px-5 py-3 font-semibold text-on-accent">{current ? `Drop to add to ${nameOf(current)}` : 'Drop to upload'}</p>}
      {noting && <NoteDialog folder={current} language={fileLanguage()} onClose={() => setNoting(false)} />}
      {edit && <EditDialog edit={edit} folders={folders} into={current} onDone={() => setTicked([])} onClose={() => setEdit(null)} />}
      {open && <PageView at={{ documentId: open.id, documentName: open.name, page: 1 }} onClose={() => setOpen(null)}>{open.picture && <Picture doc={open} />}</PageView>}
    </div>
  );
}
