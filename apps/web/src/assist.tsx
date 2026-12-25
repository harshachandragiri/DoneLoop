import type { AssistantReply, Goal, GoalDraft, Proposal } from '@doneloop/shared';
import { useMutation, useQueryClient, type UseMutationResult } from '@tanstack/react-query';
import { createContext, useContext, useRef, useState, type ReactNode } from 'react';
import { useLocation, useNavigate } from 'react-router';
import { api } from './api.ts';
import { duration, localDay, plural, shortDay, timezone } from './format.ts';

export interface Message {
  id: number;
  from: 'you' | 'assistant';
  text: string;
  proposal?: Proposal;
  state?: 'open' | 'saving' | 'done' | 'undone' | 'dismissed';
  undo?: () => Promise<unknown>;
  links?: AssistantReply['links'];
  /** What an answer rests on. */
  basis?: Pick<AssistantReply, 'sources' | 'answer' | 'tables' | 'steps' | 'runId'>;
  failed?: boolean;
}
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
  send: (text: string, voice?: boolean) => Promise<string>;
  accept: (m: Message, alsoBuild?: boolean) => Promise<string>;
  dismiss: (m: Message) => void;
  undo: (m: Message) => Promise<void>;
  clear: () => void;
  chat: boolean;
  setChat: (open: boolean) => void;
  /** The docked chat fills the window. */
  full: boolean;
  setFull: (on: boolean) => void;
  /** The chat is part of the page right now, so its handle is not needed. */
  stage: boolean;
  setStage: (on: boolean) => void;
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
const NO = /^(no|nope|cancel|stop|don'?t|nahi|nahin|vaddu|नहीं|नही|இல்லை|వద్దు|లేదు|కాదు|ಬೇಡ|ಇಲ್ಲ|না|ના|ਨਹੀਂ|അല്ല|വേണ്ട|नाही|नको)(?=$|[\s,.!।])/i;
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
const refuses = (text: string) => NO.test(text.trim()) && text.trim().split(/\s+/).length <= 4;
const message = (e: unknown) => (e instanceof Error ? e.message : 'Something went wrong. Try again.');

export function AssistProvider({ children }: { children: ReactNode }) {
  const qc = useQueryClient();
  const go = useNavigate();
  const { pathname } = useLocation();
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
  const next = useRef(1);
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
  const add = (m: Omit<Message, 'id'>) => setMessages((all) => [...all, { ...m, id: next.current++ }]);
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
        setForm(p.form);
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
  const present = (g: Goal): string => {
    const { fits, finish, daysLate, dailyMinutesToFit: more } = g.feasibility;
    const topics = plural(g.topics.length, 'topic');
    const rows = [{ label: 'Topics', from: null, to: g.topics.map((t) => t.title).join(', '), assumed: false }, { label: 'Learning finishes', from: null, to: shortDay(finish), assumed: false }];
    const text = fits ? `Your plan is ready. It has ${topics} and finishes ${shortDay(finish)}.` : `Your plan has ${topics}, but it finishes ${plural(daysLate, 'day')} after your deadline.${more ? ` ${duration(more)} a day would fit.` : ' Give it a later deadline, or remove topics.'}`;
    const proposal: Proposal | undefined = fits
      ? { kind: 'approve', goalId: g.id, title: 'Approve and schedule', rows, note: null }
      : more ? { kind: 'plan', goalId: g.id, change: { dailyMinutes: more }, title: `Study ${duration(more)} a day`, rows: [{ label: 'Daily time', from: duration(g.dailyMinutes), to: duration(more), assumed: true }], note: null } : undefined;
    add({ from: 'assistant', text, ...(proposal && { proposal, state: 'open' as const }) });
    return `${text}${fits ? ' Shall I schedule it?' : more ? ' Shall I change it?' : ''}`;
  };
  const accept = async (m: Message, alsoBuild = false) => {
    if (!m.proposal || m.state !== 'open') return '';
    patch(m.id, { state: 'saving' });
    if (alsoBuild && m.proposal.kind === 'goal') {
      setBusy('Building your plan. This usually takes about 15 seconds');
      try {
        const g = await build.mutateAsync(m.proposal.form);
        patch(m.id, { state: 'done' });
        // The conversation goes on beside the plan where there is room for both.
        if (!voice && matchMedia('(min-width: 80rem)').matches) setChat(true);
        return present(g);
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
      const g = m.proposal.kind === 'plan' ? qc.getQueryData<Goal | null>(['goal']) : null;
      if (g?.status === 'draft') return present(g);
      return m.proposal.kind === 'open' ? `${m.proposal.title.replace(/^Open/, 'Opening')}.` : 'Done.';
    } catch (e) {
      patch(m.id, { state: 'open' });
      add({ from: 'assistant', text: message(e), failed: true });
      return message(e);
    }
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

  const send = async (text: string, aloud = false): Promise<string> => {
    const open = messages.findLast((m) => m.state === 'open');
    add({ from: 'you', text });
    if (open && agrees(text, open.proposal?.kind === 'open')) return accept(open, open.proposal?.kind === 'goal');
    if (open && refuses(text)) {
      dismiss(open);
      add({ from: 'assistant', text: 'Left as it was.' });
      return 'Okay, I left it as it was.';
    }
    if (!open && messages.findLast((m) => m.from === 'assistant')?.state === 'done' && agrees(text, true)) {
      add({ from: 'assistant', text: 'That is already done.' });
      return 'That is already done.';
    }
    setBusy('Looking into it');
    try {
      const history = messages.filter((m) => !m.failed).slice(-6).map((m) => ({
        from: m.from,
        text: `${m.text}${m.proposal ? ` [Preview, ${m.state}: ${m.proposal.rows.map((r) => `${r.label}: ${r.to}`).join('; ')}]` : ''}`.slice(0, 1200),
      }));
      const draft = open?.proposal?.kind === 'goal' ? open.proposal.form : touched ? form : null;
      const r = await api.assistant({ message: text, page: pathname.slice(0, 40), timezone: timezone(), history, form: draft, selected, voice: aloud });
      if (r.answer) void qc.invalidateQueries({ queryKey: ['answers'] });
      // A newer preview replaces the older one, so "yes" always means the last one.
      if (r.proposal) setMessages((all) => all.map((m) => (m.state === 'open' ? { ...m, state: 'dismissed' } : m)));
      add({ from: 'assistant', text: r.reply, links: r.links, basis: { sources: r.sources, answer: r.answer, tables: r.tables, steps: r.steps, runId: r.runId }, ...(r.proposal && { proposal: r.proposal, state: 'open' as const }) });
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

  return <Context value={{ form, setForm, filled, build, selected, setSelected, messages, busy, send, accept, dismiss, undo, clear: () => setMessages([]), chat, setChat, full, setFull, stage, setStage, voice, setVoice }}>{children}</Context>;
}
