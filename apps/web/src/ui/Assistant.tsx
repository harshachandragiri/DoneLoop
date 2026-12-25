import { useMutation, useQuery } from '@tanstack/react-query';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Link, useLocation } from 'react-router';
import { api } from '../api.ts';
import { useAssist, type Message } from '../assist.tsx';
import { plural } from '../format.ts';
import { AnswerBody } from './Answer.tsx';
import { Button, Icon, Pill } from './kit.tsx';
import { Mic } from './Voice.tsx';

const WHERE: Record<string, [string, string]> = { goal: ['/', 'Go to the form'], plan: ['/plan', 'See the plan'], topics: ['/plan', 'See the topics'], replan: ['/schedule', 'See the schedule'], sessions: ['/schedule', 'See the schedule'], approve: ['/schedule', 'See the schedule'], move: ['/documents', 'See the documents'] };

export function Preview({ m }: { m: Message }) {
  const { accept, choose, dismiss, undo } = useAssist();
  const p = m.proposal!;
  const live = m.state === 'open' || m.state === 'saving';
  // A goal that was filled in can be undone. One that was built became a plan.
  const [to, label] = p.kind === 'open' ? [p.to, 'Open it again'] : p.kind === 'goal' && !m.undo ? ['/plan', 'See the plan'] : WHERE[p.kind]!;
  return (
    <section aria-label={`Preview: ${p.title}`} className={`preview w-full rounded-2xl border p-4 ${live ? 'border-accent' : 'border-line opacity-85'}`}>
      <h3 className="flex items-center justify-between gap-2 font-semibold">
        {p.title}
        <span className="text-sm font-medium text-mute">{{ open: 'Preview', saving: 'Saving', done: 'Done', undone: 'Undone', dismissed: 'Not used' }[m.state!]}</span>
      </h3>
      <dl className="mt-2 max-h-72 overflow-y-auto">
        {p.rows.map((r, i) => (
          <div key={i} className="border-t border-line py-2 first:border-0">
            <dt className="text-sm text-mute">{r.label}{r.assumed && ', my suggestion'}</dt>
            <dd className="font-medium break-words">
              {r.from && <><del className="mr-2 font-normal text-mute">{r.from}</del><span className="sr-only">changes to </span></>}
              {r.to}
            </dd>
          </div>
        ))}
      </dl>
      {p.note && <p className="mt-1 text-sm text-mute">{p.note}</p>}
      {live && (
        <>
          <div className="mt-3 flex flex-wrap gap-2">
            <Button busy={m.state === 'saving'} onClick={() => void accept(m, p.kind === 'goal')}>{p.kind === 'goal' ? 'Yes, build my plan' : p.kind === 'open' ? 'Yes, open it' : 'Yes, do it'}</Button>
            {p.kind === 'goal' && <Button kind="secondary" disabled={m.state === 'saving'} onClick={() => void accept(m)}>Edit the details first</Button>}
            <Button kind="secondary" disabled={m.state === 'saving'} onClick={() => dismiss(m)}>No</Button>
          </div>
          {m.options && m.options.length > 0 && (
            <div className="mt-3 flex flex-col items-start gap-2 border-t border-line pt-3">
              <p className="text-sm text-mute">Or choose another way</p>
              {m.options.map((o) => <Button key={o.title} kind="secondary" disabled={m.state === 'saving'} onClick={() => void choose(m, o)}>{o.title}</Button>)}
            </div>
          )}
          {p.kind !== 'open' && <p className="mt-2 text-sm text-mute">Nothing changes until you say yes.</p>}
        </>
      )}
      {m.state === 'done' && (
        <div className="mt-2 flex flex-wrap gap-x-5">
          <Link to={to} className="inline-flex min-h-11 items-center font-semibold text-accent">{label}</Link>
          {m.undo && <button type="button" className="min-h-11 font-semibold text-accent" onClick={() => void undo(m)}>Undo</button>}
        </div>
      )}
    </section>
  );
}

/** Short answers to a question. They are gone once it is answered. */
export function Choices({ m }: { m: Message }) {
  const { send, busy, messages } = useAssist();
  if (!m.choices?.length || busy || messages.at(-1)?.id !== m.id) return null;
  return <div className="flex flex-wrap gap-2">{m.choices.map((c) => <button key={c} type="button" className="chip min-h-11 rounded-xl border border-line px-3.5 py-2 text-[15px] font-semibold" onClick={() => void send(c)}>{c}</button>)}</div>;
}

const FROM = { records: 'From your records', documents: 'From your documents', help: 'From the DoneLoop guide', general: 'General knowledge, can be wrong' } as const;
/** An answer with what it rests on: figures, quotes and the steps taken. */
function Reply({ m }: { m: Message }) {
  const b = m.basis;
  const onlyDocuments = b?.answer && b.sources.length === 1;
  const tables = b?.tables.filter((t) => t.rows.length > 1 || (t.rows.length === 1 && t.columns.length > 1)) ?? [];
  return (
    <>
      {onlyDocuments ? <AnswerBody answer={b.answer!} /> : <p className={m.failed ? 'rounded-xl bg-bad-tint p-3 text-bad' : 'whitespace-pre-line'}>{m.text}</p>}
      {tables.map((t, i) => (
        <div key={i} className="max-h-80 w-full overflow-auto rounded-xl border border-line">
          <table className="w-full text-left text-[15px]">
            <caption className="bg-well px-3 py-2 text-left font-semibold">{t.title}</caption>
            <thead><tr>{t.columns.map((c) => <th key={c} scope="col" className="border-t border-line px-3 py-1.5 text-sm font-medium text-mute">{c}</th>)}</tr></thead>
            <tbody>{t.rows.map((r, k) => <tr key={k}>{r.map((c, n) => <td key={n} className="border-t border-line px-3 py-1.5 align-top">{c}</td>)}</tr>)}</tbody>
          </table>
        </div>
      ))}
      {b?.answer && !onlyDocuments && <AnswerBody answer={b.answer} />}
      {b && !onlyDocuments && b.sources.length > 0 && <div className="flex flex-wrap gap-1.5">{b.sources.filter((s) => s !== 'documents').map((s) => <Pill key={s} tone={s === 'general' ? 'warn' : 'accent'}>{FROM[s]}</Pill>)}</div>}
      {b && b.steps.length > 0 && (
        <details className="text-sm text-mute"><summary className="min-h-8 cursor-pointer py-1 font-semibold">How I found this</summary><ol className="list-decimal pl-5">{b.steps.map((s, i) => <li key={i}>{s}</li>)}</ol></details>
      )}
      {b?.runId && <Link to={`/control-tower?run=${b.runId}`} className="inline-flex min-h-8 items-center gap-1.5 text-sm font-semibold text-accent"><Icon name="tower" size={16} />See the flow</Link>}
    </>
  );
}

/** The recorded steps of the answer being worked out right now. */
function Working({ fallback }: { fallback: string }) {
  const run = useQuery({ queryKey: ['live'], queryFn: api.live, refetchInterval: 600, gcTime: 0, staleTime: 0 }).data;
  const steps = run?.kind === 'Assistant' || run?.kind === 'Create syllabus' ? run.steps : [];
  return (
    <div role="status" className="text-mute">
      {steps.filter((s) => s.status !== 'running').slice(-4).map((s) => <p key={s.id} className="flex items-center gap-2.5 text-sm"><Icon name={s.status === 'failed' ? 'close' : 'check'} size={14} />{s.name}</p>)}
      <p className="flex items-center gap-2.5"><span className="size-2.5 animate-pulse rounded-full bg-accent" aria-hidden="true" />{steps.findLast((s) => s.status === 'running')?.name ?? fallback}</p>
    </div>
  );
}

/** Suggestions depend on what the learner can do right now. */
function useIdeas(): string[] {
  const { pathname } = useLocation();
  const goal = useQuery({ queryKey: ['goal'], queryFn: api.goal }).data;
  const documents = useQuery({ queryKey: ['documents'], queryFn: api.documents, enabled: pathname === '/documents' }).data;
  if (pathname === '/documents') return documents?.length ? ['What are the main ideas here?', 'Put these in a folder called Notes'] : ['Which files can I upload?'];
  if (!goal) return ['I want to learn SQL in 6 weeks, 1 hour on weekdays', 'Become a data analyst by March, I know Excel'];
  if (goal.status === 'draft') return ['Make it 3 hours a day', 'Remove the last topic', 'Approve the plan'];
  const open = goal.sessions.some((s) => s.day === goal.today && !s.done);
  const missed = goal.sessions.some((s) => s.day < goal.today && !s.done);
  const n = goal.topics.findIndex((t) => !t.passed && goal.sessions.some((s) => s.topicId === t.id && s.done)) + 1;
  return ['How much did I study this week?', ...(open ? ["I finished today's first session"] : []), ...(missed ? ['I missed some days, spread the work out'] : []), ...(n ? [`Quiz me on topic ${n}`] : []), 'What should I work on next?', 'What if I study 2 hours a day?', 'How does a check work?'];
}

/** Every kept chat, newest first. */
function Past({ onPick }: { onPick: () => void }) {
  const { talk, busy, openChat, removeChat, newChat } = useAssist();
  const list = useQuery({ queryKey: ['chats'], queryFn: api.chats, staleTime: 0 });
  const [sure, setSure] = useState<string | null>(null);
  const open = useMutation({ mutationFn: openChat, onSuccess: onPick });
  const remove = useMutation({ mutationFn: removeChat, onSuccess: () => setSure(null) });
  const failed = list.error ?? open.error ?? remove.error;
  return (
    <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto py-3">
      <Button kind="secondary" className="self-start" disabled={Boolean(busy)} onClick={() => { newChat(); onPick(); }}>New chat</Button>
      {failed && <p role="alert" className="rounded-xl bg-bad-tint p-3 text-bad">{failed.message}</p>}
      {list.data && !list.data.length && <p className="text-mute">Nothing yet. What you ask is kept here.</p>}
      <ul>
        {list.data?.map((c) => (
          <li key={c.id} className="flex items-center gap-2 border-t border-line py-1.5 first:border-0">
            <button type="button" aria-current={c.id === talk?.id} disabled={Boolean(busy) || open.isPending} className="min-h-11 min-w-0 flex-1 rounded-xl px-2 text-left hover:bg-well aria-current:bg-tint" onClick={() => open.mutate(c.id)}>
              <span className="line-clamp-2 font-semibold break-words">{c.title}</span>
              <span className="text-sm text-mute">{`${c.topicId ? 'Topic, ' : ''}${new Date(c.updatedAt).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })}`}</span>
            </button>
            {sure === c.id ? <Button kind="secondary" className="text-bad!" busy={remove.isPending} onClick={() => remove.mutate(c.id)}>Delete it</Button> : <button type="button" aria-label={`Delete the chat ${c.title}`} disabled={Boolean(busy)} className="grid size-11 shrink-0 place-items-center rounded-xl text-mute hover:text-ink" onClick={() => setSure(c.id)}><Icon name="close" size={18} /></button>}
          </li>
        ))}
      </ul>
    </div>
  );
}

const STARTS = ['I want to learn SQL in 6 weeks, 1 hour on weekdays', 'Python शुरू से सीखना है, रोज़ 1 घंटा, 2 महीने में', 'Become a data analyst by March, I know Excel'];

/** `stage` is the large version on the page itself, for making a plan. The docked one can fill the window. */
export function Assistant({ autoFocus = false, stage = false, start = '' }: { autoFocus?: boolean; stage?: boolean; start?: string }) {
  const { messages, busy, send, talk, newChat, selected, setSelected, setChat, setVoice, full, setFull } = useAssist();
  const usual = useIdeas();
  const ideas = stage ? STARTS : usual;
  const [text, setText] = useState(start.slice(0, 600));
  const [past, setPast] = useState(false);
  const end = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (messages.length) end.current?.parentElement?.scrollTo({ top: end.current.parentElement.scrollHeight });
  }, [messages, busy]);
  const submit = (e?: FormEvent) => {
    e?.preventDefault();
    const t = text.trim();
    if (!t || busy) return;
    setText('');
    void send(t);
  };
  return (
    <div className={`flex h-full min-h-0 flex-col ${stage || full ? 'mx-auto w-full max-w-[860px]' : ''}`}>
      <div className={`flex min-h-11 flex-wrap items-center justify-between gap-x-2 ${stage && !messages.length ? 'hidden' : ''}`}>
        {/* A topic's name needs the whole width when the chat sits beside the page. */}
        <h2 className={`flex min-w-0 items-center gap-2.5 text-lg font-semibold ${talk?.topicId && !past && !stage && !full ? 'order-last basis-full pb-1' : ''}`}><span className="text-accent"><Icon name="chat" size={22} /></span><span className="line-clamp-1 break-all">{past ? 'Your chats' : talk?.topicId ? talk.title : 'Chat'}</span></h2>
        <span className="ml-auto flex shrink-0 items-center gap-2">
          <Button kind="secondary" className="px-3!" onClick={() => { setChat(false); setVoice(true); }}><Icon name="mic" size={18} /><span className={stage || full ? '' : 'sr-only'}>Voice mode</span></Button>
          {!stage && <button type="button" aria-pressed={past} className="min-h-11 text-sm font-semibold text-mute hover:text-ink" onClick={() => setPast(!past)}>{past ? 'Back' : 'Chats'}</button>}
          {messages.length > 0 && !past && <button type="button" disabled={Boolean(busy)} className="min-h-11 text-sm font-semibold text-mute hover:text-ink disabled:opacity-50" onClick={newChat}>New chat</button>}
          {!stage && <button type="button" aria-pressed={full} className="hidden min-h-11 text-sm font-semibold text-mute hover:text-ink xl:block" onClick={() => setFull(!full)}>{full ? 'Beside the page' : 'Full screen'}</button>}
          {!stage && <button type="button" aria-label="Close chat" className="grid size-11 place-items-center rounded-xl text-mute hover:text-ink" onClick={() => { setChat(false); setFull(false); }}><Icon name="close" /></button>}
        </span>
      </div>
      {past && <Past onPick={() => setPast(false)} />}
      <div hidden={past} className="relative -mx-1 flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto px-1 py-3" role="log" aria-label="Conversation">
        {!messages.length && stage && (
          <div className="m-auto flex w-full flex-col items-center gap-4 py-2 text-center">
            <button type="button" aria-label="Talk to make your plan" className="grid size-20 place-items-center rounded-full bg-accent text-on-accent transition-transform hover:scale-105" onClick={() => setVoice(true)}><Icon name="mic" size={34} /></button>
            <div>
              <h2 className="text-2xl leading-tight font-bold sm:text-3xl">What do you want to learn?</h2>
              <p className="mx-auto mt-2 max-w-[52ch] text-mute">Tap the microphone and talk, or type below. Say the skill, your deadline and your time each day, in any Indian language, English or a mix. Replies are in English.</p>
            </div>
            <div className="flex flex-wrap justify-center gap-2">
              {!start && ideas.map((i, n) => <button key={i} type="button" className={`chip min-h-11 rounded-xl border border-line px-3.5 py-2 text-[15px] font-medium ${n === 2 ? 'hidden sm:block' : ''}`} onClick={() => void send(i)}>{i}</button>)}
            </div>
          </div>
        )}
        {!messages.length && !stage && (
          <div className="flex flex-col gap-3 py-2">
            <p className="text-xl leading-snug font-semibold">What do you want to do?</p>
            <p className="text-mute">Ask about your study, your documents, the subject or DoneLoop itself. Before I change anything, you see a preview.</p>
            <div className="mt-1 flex flex-col gap-2">
              {ideas.map((i) => (
                <button key={i} type="button" className="chip min-h-11 rounded-xl border border-line px-3.5 py-2 text-left text-[15px] font-medium" onClick={() => void send(i)}>{i}</button>
              ))}
            </div>
          </div>
        )}
        {messages.map((m) =>
          m.from === 'you' ? (
            <p key={m.id} className="max-w-[88%] self-end rounded-2xl rounded-br-md bg-accent px-3.5 py-2.5 font-medium break-words text-on-accent">{m.text}</p>
          ) : (
            <div key={m.id} className="flex flex-col items-start gap-2.5">
              <Reply m={m} />
              {m.proposal && <Preview m={m} />}
              <Choices m={m} />
              {!m.proposal && m.links && m.links.length > 0 && (
                <div className="flex flex-wrap gap-2">
                  {m.links.map((l) => <Link key={l.to} to={l.to} className="chip inline-flex min-h-11 items-center rounded-xl border border-line px-3.5 font-semibold text-accent">{`Open ${l.label}`}</Link>)}
                </div>
              )}
            </div>
          ),
        )}
        {busy && <Working fallback={busy} />}
        <div ref={end} />
      </div>
      {selected.length > 0 && !past && (
        <p className="flex items-center justify-between gap-2 pt-2 text-sm text-mute">
          {`Asking about ${plural(selected.length, 'selected document')}`}
          <button type="button" className="min-h-9 font-semibold text-accent" onClick={() => setSelected([])}>Use all</button>
        </p>
      )}
      <form hidden={past} onSubmit={submit} className="prompt relative mt-2 flex items-end gap-2 rounded-2xl border border-line p-1.5 pl-4 focus-within:border-accent">
        <textarea
          aria-label="Message the assistant" rows={1} maxLength={600} value={text} autoFocus={autoFocus}
          placeholder="Type or speak"
          className="field-sizing-content max-h-36 min-h-11 min-w-0 flex-1 resize-none bg-transparent py-2.5 outline-none"
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
              e.preventDefault();
              submit();
            }
          }}
        />
        <Mic compact disabled={Boolean(busy)} onText={(t) => setText((old) => `${old.trim()} ${t}`.trim().slice(0, 600))} />
        <button type="submit" aria-label="Send" disabled={!text.trim() || Boolean(busy)} className="grid size-11 shrink-0 place-items-center rounded-xl bg-accent text-on-accent disabled:opacity-50"><Icon name="send" /></button>
      </form>
    </div>
  );
}
