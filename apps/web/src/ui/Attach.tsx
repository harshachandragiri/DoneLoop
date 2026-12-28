import type { DocumentInfo } from '@doneloop/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef, useState } from 'react';
import { api } from '../api.ts';
import { useAssist } from '../assist.tsx';
import { plural } from '../format.ts';
import { FileLanguage } from './FileLanguage.tsx';
import { Button, ErrorNote, Icon, Skeleton } from './kit.tsx';
import { Menu, MenuItem } from './Menu.tsx';

/** The same number that is searched fairly. With more, each one would add only a line or two. */
const MOST = 5;
export const FILES = '.pdf,.png,.jpg,.jpeg';
export const reading = (d: DocumentInfo) => d.status !== 'ready' && d.status !== 'failed';
const wait = (q: { state: { data?: DocumentInfo[] } }) => (q.state.data?.some(reading) ? 1500 : false);

/** Saved documents, and the files that are only here for a chat. */
export function useFiles(on: boolean) {
  const saved = useQuery({ queryKey: ['documents'], queryFn: api.documents, refetchInterval: wait, enabled: on });
  const passing = useQuery({ queryKey: ['documents', 'attached'], queryFn: api.attached, refetchInterval: wait, enabled: on });
  return { saved, passing, all: [...(passing.data ?? []), ...(saved.data ?? [])] };
}

function Row({ doc, on, full, onPick, onRemove }: { doc: DocumentInfo; on: boolean; full: boolean; onPick: () => void; onRemove?: () => void }) {
  const ready = doc.status === 'ready';
  return (
    <li className="flex items-center gap-1">
      <label className={`flex min-h-12 min-w-0 flex-1 items-center gap-3 rounded-xl px-2.5 py-1.5 ${ready ? 'cursor-pointer hover:bg-tint' : 'opacity-60'}`}>
        <input type="checkbox" className="tick size-5.5 shrink-0" checked={on} disabled={!ready || (full && !on)} onChange={onPick} />
        <span className="min-w-0">
          <span className="line-clamp-1 font-medium break-all">{doc.name}</span>
          <span className="block text-sm text-mute">{ready ? [doc.pageCount && plural(doc.pageCount, 'page'), doc.folder].filter(Boolean).join(', ') : doc.status === 'failed' ? 'Could not be read' : 'Still being read'}</span>
        </span>
      </label>
      {onRemove && <button type="button" aria-label={`Remove ${doc.name}`} className="grid size-11 shrink-0 place-items-center rounded-xl text-mute hover:text-bad" onClick={onRemove}><Icon name="close" size={16} /></button>}
    </li>
  );
}

function Picker({ onClose }: { onClose: () => void }) {
  const qc = useQueryClient();
  const { selected, setSelected } = useAssist();
  const { saved, passing } = useFiles(true);
  const [on, setOn] = useState(selected);
  const [search, setSearch] = useState('');
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => void ref.current?.showModal(), []);
  const remove = useMutation({
    mutationFn: api.deleteDocument,
    onSuccess: (_, id) => {
      setOn((l) => l.filter((x) => x !== id));
      setSelected(selected.filter((x) => x !== id));
    },
    onSettled: () => qc.invalidateQueries({ queryKey: ['documents'] }),
  });
  const fits = (d: DocumentInfo) => `${d.name} ${d.folder}`.toLowerCase().includes(search.trim().toLowerCase());
  const row = (d: DocumentInfo, gone?: () => void) => <Row key={d.id} doc={d} on={on.includes(d.id)} full={on.length >= MOST} onPick={() => setOn((l) => (l.includes(d.id) ? l.filter((x) => x !== d.id) : [...l, d.id]))} onRemove={gone} />;
  const list = saved.data?.filter(fits) ?? [];
  const today = passing.data?.filter(fits) ?? [];
  return (
    <dialog ref={ref} aria-label="Choose documents" onClose={onClose} onClick={(e) => e.target === e.currentTarget && ref.current?.close()} className="m-auto w-[min(30rem,calc(100vw-2rem))] rounded-3xl border border-line bg-solid p-0 text-ink backdrop:bg-black/60">
      <div className="flex max-h-[80dvh] flex-col gap-3 p-5">
        <div>
          <h2 className="text-xl font-semibold">Choose documents</h2>
          <p className="mt-1 text-mute">{`Answers then come only from these. Up to ${MOST}.`}</p>
        </div>
        <label className="relative">
          <span className="sr-only">Search documents</span>
          <span className="pointer-events-none absolute top-3 left-3 text-mute"><Icon name="search" /></span>
          <input type="search" className="h-11 w-full rounded-xl border border-line bg-well px-3 pl-10" placeholder="Search by name or folder" value={search} onChange={(e) => setSearch(e.target.value)} />
        </label>
        {(saved.error ?? remove.error) && <ErrorNote error={(saved.error ?? remove.error)!} />}
        <div className="-mx-1 min-h-32 flex-1 overflow-y-auto px-1">
          {saved.isPending ? <Skeleton /> : (
            <>
              {today.length > 0 && <><h3 className="px-2.5 pt-1 text-sm font-semibold text-mute">Only for chats, removed within a day</h3><ul>{today.map((d) => row(d, () => remove.mutate(d.id)))}</ul></>}
              {today.length > 0 && list.length > 0 && <h3 className="px-2.5 pt-3 text-sm font-semibold text-mute">Saved documents</h3>}
              <ul>{list.map((d) => row(d))}</ul>
              {!list.length && !today.length && <p className="px-2.5 py-6 text-center text-mute">{search ? 'No document matches.' : 'No documents yet. Attach a file from your device instead.'}</p>}
            </>
          )}
        </div>
        <div className="flex gap-2">
          <Button onClick={() => { setSelected(on); ref.current?.close(); }}>{on.length ? `Use ${plural(on.length, 'document')}` : 'Use all documents'}</Button>
          <Button kind="secondary" onClick={() => ref.current?.close()}>Cancel</Button>
        </div>
      </div>
    </dialog>
  );
}

/** The plus beside the message box: a saved document, or a file from the device that is not saved. */
export function Plus({ onFiles, disabled }: { onFiles: (files: File[]) => void; disabled: boolean }) {
  const [picking, setPicking] = useState(false);
  const file = useRef<HTMLInputElement>(null);
  return (
    <>
      <Menu label="Add documents" side="above" disabled={disabled} className="grid size-11 place-items-center rounded-xl text-mute hover:bg-tint hover:text-ink disabled:opacity-50" trigger={<Icon name="plus" size={22} />}>
        <MenuItem icon="doc" note="Answers come only from the ones you choose" onClick={() => setPicking(true)}>Choose from Documents</MenuItem>
        <MenuItem icon="upload" note="Not saved in Documents, and removed within a day. PDF or photo, up to 20 pages. Sarvam reads it." onClick={() => file.current?.click()}>Ask about a file</MenuItem>
        <FileLanguage />
      </Menu>
      <input ref={file} type="file" multiple accept={FILES} className="sr-only" tabIndex={-1} aria-label="File to ask about" onChange={(e) => { const f = [...(e.target.files ?? [])]; e.target.value = ''; if (f.length) onFiles(f); }} />
      {picking && <Picker onClose={() => setPicking(false)} />}
    </>
  );
}

/** What the next question is about. The files stay until they are taken off, so a follow-up needs nothing more. */
export function Chips({ files, sending }: { files: DocumentInfo[]; sending: string[] }) {
  const qc = useQueryClient();
  const { selected, setSelected } = useAssist();
  const keep = useMutation({ mutationFn: (id: string) => api.updateDocument(id, { keep: true }), onSettled: () => qc.invalidateQueries({ queryKey: ['documents'] }) });
  const shown = files.filter((d) => selected.includes(d.id));
  if (!shown.length && !sending.length) return null;
  return (
    <div className="pt-2">
      <ul aria-label="Asking about" className="flex max-h-32 flex-wrap gap-2 overflow-y-auto">
        {shown.map((d) => (
          <li key={d.id} title={d.error ?? d.name} className={`flex max-w-full items-center gap-2 rounded-xl border border-line bg-well pl-3 text-sm ${d.status === 'failed' ? 'text-bad' : ''}`}>
            <span className={reading(d) ? 'animate-pulse text-accent' : 'text-accent'}><Icon name="doc" size={16} /></span>
            <span className="line-clamp-1 max-w-44 font-medium break-all">{d.name}</span>
            {reading(d) && <span className="shrink-0 text-mute">Reading</span>}
            {d.status === 'failed' && <span className="shrink-0">Not readable</span>}
            {d.status === 'ready' && d.keepUntil && <button type="button" aria-label={`Save ${d.name} to Documents`} disabled={keep.isPending} className="min-h-9 shrink-0 font-semibold text-accent" onClick={() => keep.mutate(d.id)}>Save</button>}
            <button type="button" aria-label={`Do not ask about ${d.name}`} className="grid size-9 shrink-0 place-items-center text-mute hover:text-ink" onClick={() => setSelected(selected.filter((x) => x !== d.id))}><Icon name="close" size={14} /></button>
          </li>
        ))}
        {sending.map((n, i) => <li key={`${n}${i}`} className="flex max-w-full animate-pulse items-center gap-2 rounded-xl border border-line bg-well px-3 py-2 text-sm"><Icon name="upload" size={16} /><span className="line-clamp-1 max-w-44 font-medium break-all">{n}</span></li>)}
      </ul>
      {keep.error && <p role="alert" className="pt-1 text-sm text-bad">{keep.error.message}</p>}
    </div>
  );
}
