import type { AssistantReply, ChatInfo, DocumentInfo, Goal, GoalDraft, Proposal, Thing, TopicInput } from '@doneloop/shared';
import { useMutation, useQueryClient, type UseMutationResult } from '@tanstack/react-query';
import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { useLocation, useNavigate } from 'react-router';
import { api } from './api.ts';
import { daysUntil, duration, localDay, plural, roughly, shortDay, timezone } from './format.ts';
import { answerStyle } from './ui/Levels.tsx';

export interface Message {
  id: number;
  from: 'you' | 'assistant';
  text: string;
  /** Names of the documents it was asked about. */
  files?: string[];
  proposal?: Proposal;
  state?: 'open' | 'saving' | 'done' | 'undone' | 'dismissed';
  undo?: () => Promise<unknown>;
  links?: AssistantReply['links'];
  /** What an answer rests on. */
  basis?: Pick<AssistantReply, 'sources' | 'answer' | 'tables' | 'chart' | 'steps' | 'runId'>;
  failed?: boolean;
  /** Short answers to the question just asked. */
  choices?: string[];
  /** The assistant waits for this answer. */
  ask?: string;
  /** Other ways to go than the one in the preview. */
  options?: Proposal[];
}
/** Keeps the first topics. The ones after them are removed, so no link can point at a missing topic. */
export const firstTopics = (g: Goal, n: number): TopicInput[] => g.topics.slice(0, n).map(({ title, objective, minutes, requires }) => ({ title, objective, minutes, requires: requires.filter((r) => r < n) }));
/** Why a plan does not fit, in plain words. */
export function honest(g: Goal): string {
  const { neededMinutes, finish, daysLate } = g.feasibility;
  return `This goal needs about ${plural(Math.round(neededMinutes / 60), 'hour')} of study. At ${duration(g.dailyMinutes)} a day that takes ${roughly(daysUntil(finish))}, until ${shortDay(finish)}. ${daysLate > 7 ? `Finishing by ${shortDay(g.deadline)} is not realistic at this pace.` : `That is ${plural(daysLate, 'day')} after your deadline.`}`;
}
/** The decision or question the assistant is waiting on, if there is one. */
export const waitingOn = (all: Message[]): Message | undefined => {
  const last = all.at(-1);
  return all.findLast((m) => m.state === 'open' || m.state === 'saving') ?? (last?.from === 'assistant' && last.choices?.length ? last : undefined);
};
interface Assist {
  form: GoalDraft;
  setForm: (f: Partial<GoalDraft>) => void;
  /** Changes each time the assistant fills the form, so the fields can light up. */
  filled: number;
  build: UseMutationResult<Goal, Error, GoalDraft>;
  selected: string[];
  setSelected: (ids: string[]) => void;
  messages: Message[];
  busy: string | null;
  /** Resolves to what to say aloud. */
  send: (text: string, voice?: boolean, refs?: Thing[]) => Promise<string>;
  /** The open page goes along with a question, unless that is turned off. */
  withPage: boolean;
  setWithPage: (on: boolean) => void;
  accept: (m: Message, alsoBuild?: boolean) => Promise<string>;
  /** Takes another way instead of the one in the preview. */
  choose: (m: Message, p: Proposal) => Promise<string>;
  dismiss: (m: Message) => void;
  undo: (m: Message) => Promise<void>;
  /** The kept chat on the screen. Null until something is said in a new one. */
  talk: ChatInfo | null;
  /** Starts an empty chat, opens the one of a topic, or opens a kept one. */
  newChat: () => void;
  topicChat: (topicId: string) => Promise<void>;
  openChat: (id: string) => Promise<void>;
  removeChat: (id: string) => Promise<void>;
  chat: boolean;
  setChat: (open: boolean) => void;
  /** The docked chat fills the window. */
  full: boolean;
  setFull: (on: boolean) => void;
  /** The chat is part of the page right now, so its handle is not needed. */
  stage: boolean;
  setStage: (on: boolean) => void;
  /** In voice mode a waiting decision is shown only in the voice box. It joins the chat once it is settled. */
  held: number | null;
  voice: boolean;
  setVoice: (on: boolean) => void;
}
const Context = createContext<Assist | null>(null);
export function useAssist(): Assist {
  const c = useContext(Context);
  if (!c) throw new Error('AssistProvider is missing');
  return c;
}

const EMPTY = (): GoalDraft => ({ title: '', background: '', dailyMinutes: 120, studyDays: [1, 2, 3, 4, 5, 6], deadline: localDay(30) });
const YES = /^(yes|yeah|yep|yup|ok|okay|sure|correct|right|do it|go ahead|open it|apply|accept|haan|han|ha|avunu|aamam|हाँ|हां|हा|जी|ஆம்|ஆமா|అవును|సరే|ಹೌದು|ಸರಿ|হ্যাঁ|હા|ਹਾਂ|അതെ|हो)(?=$|[\s,.!।])/i;
const NO = /^(no|nope|cancel|stop|don'?t|nahi|nahin|vaddu|नहीं|नही|இல்லை|வேண்டாம்|వద్దు|లేదు|కాదు|ಬೇಡ|ಇಲ್ಲ|না|ના|ਨਹੀਂ|അല്ല|വേണ്ട|नाही|नको)(?=$|[\s,.!।])/i;
/** Words that may follow a yes without changing what was asked. */
const FILLER = /^(yes|please|sure|open|it|that|this|do|go|ahead|thanks|thank|you|ji|जी|haan|हाँ|हां|kholo|खोलो|kar|कर|karo|करो|do|दो|cheyyi|cheyi|chey|చెయ్|చేయి|చెయ్యి|చేయండి|ఓపెన్|ఓకే|పర్వాలేదు|பண்ணு|பண்ணுங்க|திற|ಮಾಡಿ|ಮಾಡು|ಓಪನ್|করো|খোলো|કરો|ਕਰੋ|ചെയ്യൂ|करा|ओपन)$/i;
/** Anything more than a plain yes, such as "yes, but on weekdays", goes to the assistant as a new request. */
export function agrees(text: string, opening: boolean): boolean {
  const t = text.trim();
  if (!YES.test(t)) return false;
  const rest = t.replace(YES, '').split(/[\s,.!।]+/).filter(Boolean);
  // Opening a page is harmless, so a short sentence in any language is enough.
  return rest.every((w) => FILLER.test(w)) || (opening && rest.length <= 3 && !/\d|\?|^(but|not|no|instead)$/i.test(rest.join(' ')));
}
/** Latin words that may follow a no without asking for something else, as in "no, leave it". */
const POLITE = /^(no|nope|thanks|thank|you|please|it|that|this|do|don'?t|not|now|yet|later|leave|want|need|cancel|stop|sorry|nahi|nahin|chahiye|mat|karo|rehne|vaddu|ji|sir|maam)$/i;
/** "No, weekdays only" is a change to what was offered, so it goes to the assistant like any other request. */
export const refuses = (text: string) => {
  const t = text.trim();
  if (!NO.test(t) || t.split(/\s+/).length > 4 || /\d/.test(t)) return false;
  return t.replace(NO, '').split(/[\s,.!।]+/).every((w) => !/[a-z]/i.test(w) || POLITE.test(w));
};
const message = (e: unknown) => (e instanceof Error ? e.message : 'Something went wrong. Try again.');

export function AssistProvider({ children }: { children: ReactNode }) {
  const qc = useQueryClient();
  const go = useNavigate();
  const { pathname, search } = useLocation();
  const [withPage, setWithPage] = useState(true);
  useEffect(() => setWithPage(true), [pathname, search]);
  const [form, put] = useState(EMPTY);
  const [touched, setTouched] = useState(false);
  const [filled, setFilled] = useState(0);
  const [selected, setSelected] = useState<string[]>([]);
  const [messages, setMessages] = useState<Message[]>([]);
  const [busy, setBusy] = useState<string | null>(null);
  const [chat, setChat] = useState(false);
  const [stage, setStage] = useState(false);
  const [full, setFull] = useState(false);
  const [voice, setVoice] = useState(false);
  /** A goal the assistant is still asking about. */
  const [pending, setPending] = useState<AssistantReply['asking']>(null);
  const next = useRef(1);
  const [talk, setTalk] = useState<ChatInfo | null>(null);
  /** The chat as an id that is on its way, so two lines at once do not start two chats. */
  const room = useRef<Promise<string> | null>(null);
  /** Lines are kept one after another, so they stay in order. */
  const line = useRef<Promise<unknown>>(Promise.resolve());
  const reset = () => {
    setSelected([]);
    setMessages([]);
    setPending(null);
  };
  const enter = async (id: string) => {
    const log = await api.openChat(id);
    reset();
    room.current = Promise.resolve(id);
    setTalk(log);
    setMessages(log.messages.map((m) => ({ id: next.current++, from: m.from, text: m.text, files: m.files, ...(m.basis && { links: m.basis.links, basis: m.basis, ...(m.basis.ask && { ask: m.basis.ask.id, choices: m.basis.ask.choices }) }) })));
  };
  // Goes on with the last chat after a refresh. Something said before it has loaded wins.
  const begun = useRef(false);
  useEffect(() => {
    if (begun.current) return;
    begun.current = true;
    api.chats().then(async ([last]) => {
      if (last && !room.current) await enter(last.id);
    }).catch(() => {});
  }, []);
  const chatId = () => (room.current ??= api.startChat(null).then((c) => {
    setTalk(c);
    return c.id;
  }));
  /** Keeping a chat must never get in the way of using it. */
  const keep = (from: Message['from'], text: string) => {
    line.current = line.current.then(async () => api.noteChat(await chatId(), [{ from, text: text.slice(0, 2000) }])).catch(() => {
      room.current = null;
    });
  };
  const setGoal = (g: Goal) => qc.setQueryData(['goal'], g);

  const build = useMutation({
    mutationFn: (f: GoalDraft) => api.createGoal({ ...f, timezone: timezone() }),
    onSuccess: (g) => {
      setGoal(g);
      put(EMPTY());
      setTouched(false);
      void go('/plan');
    },
  });
  const show = (m: Omit<Message, 'id'>) => setMessages((all) => [...all, { ...m, id: next.current++ }]);
  const add = (m: Omit<Message, 'id'>) => {
    show(m);
    if (!m.failed) keep(m.from, m.text);
  };
  const patch = (id: number, change: Partial<Message>) => setMessages((all) => all.map((m) => (m.id === id ? { ...m, ...change } : m)));
  const setForm = (f: Partial<GoalDraft>) => {
    put((old) => ({ ...old, ...f }));
    setTouched(true);
  };

  /** Saves an accepted preview through the same endpoints the buttons use. Returns how to undo it, where that is possible. */
  async function save(p: Proposal): Promise<(() => Promise<unknown>) | undefined> {
    const goal = qc.getQueryData<Goal | null>(['goal']);
    switch (p.kind) {
      case 'open':
        // On a small screen the chat would cover the page that was asked for.
        if (!matchMedia('(min-width: 80rem)').matches) setChat(false);
        void go(p.to);
        return undefined;
      case 'goal': {
        const before = form;
        setForm({ openDeadline: false, ...p.form });
        setFilled((n) => n + 1);
        void go(goal ? '/plan?new=1' : '/');
        return async () => put(before);
      }
      case 'plan': {
        setGoal(await api.updateGoal(p.goalId, p.change));
        void go('/plan');
        return goal ? async () => setGoal(await api.updateGoal(p.goalId, { dailyMinutes: goal.dailyMinutes, studyDays: goal.studyDays, deadline: goal.deadline })) : undefined;
      }
      case 'replan':
        setGoal(await api.replan(p.goalId, p.change));
        void go('/schedule');
        return undefined;
      case 'topics': {
        setGoal(await api.saveTopics(p.goalId, p.topics));
        void go('/plan');
        return goal ? async () => setGoal(await api.saveTopics(p.goalId, goal.topics.map(({ title, objective, minutes, requires }) => ({ title, objective, minutes, requires })))) : undefined;
      }
      case 'sessions': {
        const mark = async (done: boolean) => {
          for (const id of p.ids) setGoal(await api.setDone(id, done));
        };
        await mark(p.done);
        return () => mark(!p.done);
      }
      case 'approve':
        setGoal(await api.approveGoal(p.goalId));
        void go('/schedule');
        return undefined;
      case 'move': {
        const old = new Map((qc.getQueryData<{ id: string; folder: string }[]>(['documents']) ?? []).map((d) => [d.id, d.folder]));
        const move = async (to: (id: string) => string) => {
          await Promise.all(p.documentIds.map((id) => api.updateDocument(id, { folder: to(id) })));
          await qc.invalidateQueries({ queryKey: ['documents'] });
        };
        await move(() => p.folder);
        void go('/documents');
        return () => move((id) => old.get(id) ?? '');
      }
    }
  }
  /** Says what came out, and offers the next step: scheduling it, or a daily time that fits. */
  const present = (g: Goal, open = false): string => {
    const { fits, finish, dailyMinutesToFit: more, topicsThatFit: some, neededMinutes } = g.feasibility;
    const topics = plural(g.topics.length, 'topic');
    const rows = [{ label: 'Topics', from: null, to: g.topics.map((t) => t.title).join(', '), assumed: false }, { label: 'Learning finishes', from: null, to: shortDay(finish), assumed: false }];
    if (fits) {
      const text = open
        ? `Your plan is ready. It has ${topics} and needs about ${plural(Math.round(neededMinutes / 60), 'hour')} of study. At ${duration(g.dailyMinutes)} a day that takes ${roughly(daysUntil(finish))}, so I set the deadline to ${shortDay(g.deadline)}, with some days to spare.`
        : `Your plan is ready. It has ${topics} and finishes ${shortDay(finish)}.`;
      add({ from: 'assistant', text, proposal: { kind: 'approve', goalId: g.id, title: 'Approve and schedule', rows, note: null }, state: 'open' });
      return `${text} Shall I schedule it?`;
    }
    const options: Proposal[] = [
      ...(more ? [{ kind: 'plan' as const, goalId: g.id, change: { dailyMinutes: more }, title: `Study ${duration(more)} a day`, rows: [{ label: 'Daily time', from: duration(g.dailyMinutes), to: duration(more), assumed: true }], note: null }] : []),
      ...(some ? [{ kind: 'topics' as const, goalId: g.id, topics: firstTopics(g, some), title: `Keep the deadline, learn the first ${plural(some, 'topic')}`, rows: [{ label: 'Topics', from: topics, to: plural(some, 'topic'), assumed: true }], note: null }] : []),
    ];
    const text = `${honest(g)} I suggest moving the deadline.`;
    add({ from: 'assistant', text, options, state: 'open', proposal: { kind: 'plan', goalId: g.id, change: { deadline: finish }, title: `Move the deadline to ${shortDay(finish)}`, rows: [{ label: 'Deadline', from: shortDay(g.deadline), to: shortDay(finish), assumed: true }, { label: 'Daily time', from: null, to: duration(g.dailyMinutes), assumed: false }, { label: 'Topics', from: null, to: `All ${g.topics.length}`, assumed: false }], note: null } });
    const other = [more && `study ${duration(more)} a day`, some && `keep the deadline and learn only the first ${plural(some, 'topic')}`].filter(Boolean).join(', or ');
    return `${text} Shall I move it?${other ? ` You can also ${other}.` : ''}`;
  };
  const accept = async (m: Message, alsoBuild = false) => {
    if (!m.proposal || m.state !== 'open') return '';
    patch(m.id, { state: 'saving' });
    if (alsoBuild && m.proposal.kind === 'goal') {
      setBusy('Building your plan. This can take up to a minute');
      try {
        const g = await build.mutateAsync(m.proposal.form);
        patch(m.id, { state: 'done' });
        // The conversation goes on beside the plan where there is room for both.
        if (!voice && matchMedia('(min-width: 80rem)').matches) setChat(true);
        return present(g, m.proposal.form.openDeadline);
      } catch (e) {
        patch(m.id, { state: 'open' });
        add({ from: 'assistant', text: message(e), failed: true });
        return message(e);
      } finally {
        setBusy(null);
      }
    }
    try {
      const undo = await save(m.proposal);
      patch(m.id, { state: 'done', undo });
      if (m.proposal.kind === 'approve') {
        const text = 'Your plan is on the schedule. Ask me anything about it, or say what to change.';
        add({ from: 'assistant', text });
        return text;
      }
      const g = m.proposal.kind === 'plan' || m.proposal.kind === 'topics' ? qc.getQueryData<Goal | null>(['goal']) : null;
      if (g?.status === 'draft') return present(g);
      return m.proposal.kind === 'open' ? `${m.proposal.title.replace(/^Open/, 'Opening')}.` : 'Done.';
    } catch (e) {
      patch(m.id, { state: 'open' });
      add({ from: 'assistant', text: message(e), failed: true });
      return message(e);
    }
  };
  const choose = (m: Message, proposal: Proposal) => {
    patch(m.id, { proposal, options: undefined });
    return accept({ ...m, proposal });
  };
  const dismiss = (m: Message) => patch(m.id, { state: 'dismissed' });
  const undo = async (m: Message) => {
    try {
      await m.undo?.();
      patch(m.id, { state: 'undone', undo: undefined });
    } catch (e) {
      add({ from: 'assistant', text: message(e), failed: true });
    }
  };

  const send = async (text: string, aloud = false, refs: Thing[] = []): Promise<string> => {
    const open = messages.findLast((m) => m.state === 'open');
    const last = messages.at(-1);
    const waiting = last?.from === 'assistant' ? last.ask : undefined;
    const files = [...(qc.getQueryData<DocumentInfo[]>(['documents', 'attached']) ?? []), ...(qc.getQueryData<DocumentInfo[]>(['documents']) ?? [])].filter((d) => selected.includes(d.id) && d.status === 'ready');
    show({ from: 'you', text, files: files.map((d) => d.name) });
    if (open && agrees(text, open.proposal?.kind === 'open')) {
      keep('you', text);
      return accept(open, open.proposal?.kind === 'goal');
    }
    const some = open?.options?.find((p) => p.kind === 'topics');
    if (open && some && /\b(keep|same) .*(deadline|date)\b|\bfirst \d+ topics?\b|\b(fewer|less) topics\b/i.test(text)) {
      keep('you', text);
      return choose(open, some);
    }
    if (pending && !open && /^(cancel|stop|never ?mind|forget it)[\s.!]*$/i.test(text)) {
      setPending(null);
      keep('you', text);
      add({ from: 'assistant', text: 'Okay, no new goal for now.' });
      return 'Okay, no new goal for now.';
    }
    if (open && refuses(text)) {
      dismiss(open);
      keep('you', text);
      add({ from: 'assistant', text: 'Left as it was.' });
      return 'Okay, I left it as it was.';
    }
    if (!open && messages.findLast((m) => m.from === 'assistant')?.state === 'done' && agrees(text, false)) {
      keep('you', text);
      add({ from: 'assistant', text: 'That is already done.' });
      return 'That is already done.';
    }
    setBusy('Looking into it');
    try {
      const history = messages.filter((m) => !m.failed).slice(-6).map((m) => ({
        from: m.from,
        text: `${m.text}${m.proposal ? ` [Preview, ${m.state}: ${m.proposal.rows.map((r) => `${r.label}: ${r.to}`).join('; ')}]` : ''}`.slice(0, 1200),
      }));
      const preview = open?.proposal?.kind === 'goal' ? open.proposal.form : null;
      const draft = preview ?? pending?.draft ?? (touched ? form : null);
      const asking = preview ? 'preview' as const : pending?.slot;
      // The chat is kept by the server with the answer. Without one, the answer still comes.
      await line.current;
      const id = await chatId().catch(() => {
        room.current = null;
        return undefined;
      });
      const r = await api.assistant({ message: text, ...(id && { chatId: id }), page: withPage ? `${pathname}${search}`.slice(0, 300) : '', ...(refs.length && { refs: refs.map(({ kind, id }) => ({ kind, id })) }), ...(waiting && { resume: waiting }), timezone: timezone(), history, form: draft, ...(asking && { asking }), selected, voice: aloud, style: answerStyle() });
      if (r.answer) void qc.invalidateQueries({ queryKey: ['answers'] });
      // A side question keeps the goal that is being described. Anything new replaces it.
      if (r.asking || r.proposal) setPending(r.asking);
      // A newer preview or question replaces the older preview, so "yes" always means the last one.
      if (r.proposal || r.asking) setMessages((all) => all.map((m) => (m.state === 'open' ? { ...m, state: 'dismissed' } : m)));
      void qc.invalidateQueries({ queryKey: ['chats'] });
      show({ from: 'assistant', text: r.reply, links: r.links, ...(r.asking && { choices: r.asking.choices }), ...(r.ask && { choices: r.ask.choices, ask: r.ask.id }), basis: { sources: r.sources, answer: r.answer, tables: r.tables, chart: r.chart, steps: r.steps, runId: r.runId }, ...(r.proposal && { proposal: r.proposal, state: 'open' as const }) });
      if (r.ask?.choices.length) return `${r.reply} ${r.ask.choices.join(', or ')}?`;
      if (r.asking) return `${r.reply} For example: ${r.asking.choices.join(', ')}.`;
      if (!r.proposal || r.proposal.kind === 'open') return r.reply;
      return `${r.proposal.title}. ${r.proposal.rows.slice(0, 4).map((x) => `${x.label}: ${x.to}`).join('. ')}. ${r.proposal.note ?? ''} Shall I do it?`;
    } catch (e) {
      add({ from: 'assistant', text: message(e), failed: true });
      return message(e);
    } finally {
      void qc.invalidateQueries({ queryKey: ['runs'] });
      setBusy(null);
    }
  };

  return <Context value={{ form, setForm, filled, build, selected, setSelected, messages, busy, send, withPage, setWithPage, accept, choose, dismiss, undo, talk,
    newChat: () => { reset(); setTalk(null); room.current = null; },
    openChat: enter,
    topicChat: async (topicId) => { await enter((await api.startChat(topicId)).id); setChat(true); },
    removeChat: async (id) => {
      await api.deleteChat(id);
      if (talk?.id === id) { reset(); setTalk(null); room.current = null; }
      await qc.invalidateQueries({ queryKey: ['chats'] });
    },
    chat, setChat, full, setFull, stage, setStage, held: voice ? waitingOn(messages)?.id ?? null : null, voice, setVoice }}>{children}</Context>;
}
