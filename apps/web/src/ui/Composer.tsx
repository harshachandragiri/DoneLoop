import type { DocumentInfo, Thing } from '@doneloop/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { useLocation } from 'react-router';
import { api } from '../api.ts';
import { useAssist } from '../assist.tsx';
import { slugOf } from '../study.ts';
import { Chips, Plus, reading, useFiles } from './Attach.tsx';
import { fileLanguage } from './FileLanguage.tsx';
import { Icon } from './kit.tsx';
import { Levels } from './Levels.tsx';
import { Mic } from './Voice.tsx';

const KIND: Record<Thing['kind'], string> = { student: 'Student', admin: 'Admin', course: 'Course', group: 'Group', institute: 'Institute', topic: 'Topic', document: 'Document' };
const useThings = () => useQuery({ queryKey: ['things'], queryFn: api.things, staleTime: 60_000 }).data;

/** What the open page is about, so "who needs help here?" has an answer. It can be turned off. */
export function PageChip() {
  const { withPage, setWithPage } = useAssist();
  const { pathname, search } = useLocation();
  const things = useThings();
  const goal = useQuery({ queryKey: ['goal'], queryFn: api.goal, enabled: pathname.startsWith('/prove/') }).data;
  const last = pathname.split('/')[2];
  const ids = [last, ...new URLSearchParams(search).values()];
  const about = things?.filter((t) => ids.includes(t.id) || (t.kind === 'topic' && goal?.topics.some((x) => x.id === t.id) && slugOf(goal, t.id) === last)) ?? [];
  if (!about.length || !withPage) return null;
  return (
    <p className="flex items-center gap-1 self-start rounded-xl border border-line bg-well pl-3 text-sm">
      <span className="line-clamp-1 break-all">{`About ${about.map((t) => t.name).join(' and ')}`}</span>
      <button type="button" aria-label="Ask about everything instead" className="grid size-9 shrink-0 place-items-center text-mute hover:text-ink" onClick={() => setWithPage(false)}><Icon name="close" size={14} /></button>
    </p>
  );
}

/** The line to type in. "@" offers the students, courses, topics or documents this account can see. */
export function Composer({ start, autoFocus }: { start: string; autoFocus: boolean }) {
  const { send, busy, selected, setSelected } = useAssist();
  const qc = useQueryClient();
  const role = useQuery({ queryKey: ['me'], queryFn: api.me }).data?.role;
  // A super admin has no documents.
  const allowed = role === 'learner' || role === 'admin';
  const files = useFiles(allowed);
  const chosen = files.all.filter((d) => selected.includes(d.id));
  const now = useRef(selected);
  now.current = selected;
  const upload = useMutation({
    mutationFn: async (list: File[]) => {
      for (const f of list) {
        const d = await api.upload(f, fileLanguage(), true);
        // Shown at once, before the list is loaded again.
        qc.setQueryData<DocumentInfo[]>(d.keepUntil ? ['documents', 'attached'] : ['documents'], (old = []) => [d, ...old.filter((x) => x.id !== d.id)]);
        setSelected((now.current = [...new Set([...now.current, d.id])]));
      }
    },
    onSettled: () => qc.invalidateQueries({ queryKey: ['documents'] }),
  });
  const attach = (list: File[]) => !upload.isPending && upload.mutate(list);
  const waiting = upload.isPending || chosen.some(reading);
  const [text, setText] = useState(start.slice(0, 600));
  const [picked, setPicked] = useState<Thing[]>([]);
  const [query, setQuery] = useState<string | null>(null);
  const [at, setAt] = useState(0);
  const box = useRef<HTMLTextAreaElement>(null);
  const caret = useRef<number | null>(null);
  const things = useThings();
  useEffect(() => {
    if (caret.current === null) return;
    box.current?.setSelectionRange(caret.current, caret.current);
    caret.current = null;
  }, [text]);
  const list = useMemo(() => {
    if (query === null || !things) return [];
    const q = query.toLowerCase();
    const fits = things.filter((t) => t.name.toLowerCase().includes(q));
    return [...fits.filter((t) => t.name.toLowerCase().startsWith(q)), ...fits.filter((t) => !t.name.toLowerCase().startsWith(q))].slice(0, 6);
  }, [query, things]);
  const look = (value: string, end: number) => {
    const m = /(?:^|\s)@([^@\n]{0,30})$/u.exec(value.slice(0, end));
    setQuery(m ? m[1]! : null);
    setAt(0);
  };
  const pick = (t: Thing) => {
    const end = box.current?.selectionStart ?? text.length;
    const from = text.slice(0, end).lastIndexOf('@');
    const next = `${text.slice(0, from)}@${t.name} ${text.slice(end)}`.slice(0, 600);
    caret.current = from + t.name.length + 2;
    setText(next);
    setPicked((all) => [...all.filter((x) => x.id !== t.id), t]);
    setQuery(null);
    box.current?.focus();
  };
  const submit = () => {
    const t = text.trim();
    if (!t || busy || waiting) return;
    const refs = picked.filter((p) => t.includes(`@${p.name}`)).slice(0, 5);
    setText('');
    setPicked([]);
    setQuery(null);
    void send(t, false, refs);
  };
  const key = (e: KeyboardEvent) => {
    if (list.length && !e.nativeEvent.isComposing) {
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault();
        setAt((n) => (n + (e.key === 'ArrowDown' ? 1 : list.length - 1)) % list.length);
        return;
      }
      if (e.key === 'Enter' || e.key === 'Tab') {
        e.preventDefault();
        pick(list[at]!);
        return;
      }
      if (e.key === 'Escape') {
        // Only the list closes, not the chat around it.
        e.preventDefault();
        e.stopPropagation();
        setQuery(null);
        return;
      }
    }
    if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
      e.preventDefault();
      submit();
    }
  };
  return (
    <>
    <Chips files={files.all} sending={upload.isPending ? upload.variables.map((f) => f.name) : []} />
    {upload.error && <p role="alert" className="pt-2 text-sm text-bad">{upload.error.message}</p>}
    <form
      onSubmit={(e) => { e.preventDefault(); submit(); }}
      onDragOver={(e) => allowed && e.dataTransfer.types.includes('Files') && (e.preventDefault(), e.stopPropagation())}
      onDrop={(e) => {
        if (!allowed || !e.dataTransfer.files.length) return;
        e.preventDefault();
        e.stopPropagation();
        attach([...e.dataTransfer.files]);
      }}
      className={`prompt relative mt-2 flex items-end gap-2 rounded-2xl border border-line p-1.5 focus-within:border-accent ${allowed ? '' : 'pl-4'}`}
    >
      {list.length > 0 && (
        <ul id="things" role="listbox" aria-label="Point at one of these" className="absolute inset-x-0 bottom-full z-10 mb-2 max-h-72 overflow-y-auto rounded-2xl border border-line bg-solid p-1.5 shadow-lg">
          {list.map((t, i) => (
            <li key={`${t.kind}${t.id}`} id={`thing-${i}`} role="option" aria-selected={i === at} className="flex min-h-11 cursor-pointer items-center justify-between gap-3 rounded-xl px-3 py-1.5 aria-selected:bg-tint" onPointerDown={(e) => { e.preventDefault(); pick(t); }} onPointerEnter={() => setAt(i)}>
              <span className="min-w-0 font-medium break-words">{t.name}</span>
              <span className="shrink-0 text-sm text-mute">{t.note || KIND[t.kind]}</span>
            </li>
          ))}
        </ul>
      )}
      {allowed && <Plus disabled={upload.isPending} onFiles={attach} />}
      <textarea
        ref={box} aria-label="Message the assistant" rows={1} maxLength={600} value={text} autoFocus={autoFocus}
        role="combobox" aria-expanded={list.length > 0} aria-controls="things" aria-autocomplete="list" aria-activedescendant={list.length ? `thing-${at}` : undefined}
        placeholder={chosen.length ? `Ask about ${chosen.length === 1 ? 'this document' : 'these documents'}` : things?.length ? 'Ask, or type @ to point' : 'Type or speak'}
        className="field-sizing-content max-h-36 min-h-11 min-w-0 flex-1 resize-none bg-transparent py-2.5 outline-none"
        onChange={(e) => { setText(e.target.value); look(e.target.value, e.target.selectionStart); }}
        onBlur={() => setQuery(null)}
        onKeyDown={key}
        onPaste={(e) => {
          if (!allowed || !e.clipboardData.files.length) return;
          e.preventDefault();
          attach([...e.clipboardData.files]);
        }}
      />
      <Mic compact disabled={Boolean(busy)} onText={(t) => setText((old) => `${old.trim()} ${t}`.trim().slice(0, 600))} />
      <button type="submit" aria-label="Send" title={waiting ? 'The file is still being read' : undefined} disabled={!text.trim() || waiting || Boolean(busy)} className="grid size-11 shrink-0 place-items-center rounded-xl bg-accent text-on-accent disabled:opacity-50"><Icon name="send" /></button>
    </form>
    <Levels />
    </>
  );
}
