import type { Answer, AssistantReply, Goal, GoalDraft, Proposal } from '@doneloop/shared';
import { useMutation, useQueryClient, type UseMutationResult } from '@tanstack/react-query';
import { createContext, useContext, useRef, useState, type ReactNode } from 'react';
import { useLocation, useNavigate } from 'react-router';
import { api } from './api.ts';
import { localDay, timezone } from './format.ts';

export interface Message {
  id: number;
  from: 'you' | 'assistant';
  text: string;
  proposal?: Proposal;
  state?: 'open' | 'saving' | 'done' | 'undone' | 'dismissed';
  undo?: () => Promise<unknown>;
  answer?: Answer;
  links?: AssistantReply['links'];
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
  send: (text: string) => Promise<void>;
  accept: (m: Message, alsoBuild?: boolean) => Promise<void>;
  dismiss: (m: Message) => void;
  undo: (m: Message) => Promise<void>;
  clear: () => void;
  chat: boolean;
  setChat: (open: boolean) => void;
}
const Context = createContext<Assist | null>(null);
export function useAssist(): Assist {
  const c = useContext(Context);
  if (!c) throw new Error('AssistProvider is missing');
  return c;
}

const EMPTY = (): GoalDraft => ({ title: '', background: '', dailyMinutes: 120, studyDays: [1, 2, 3, 4, 5, 6], deadline: localDay(30) });
const YES = /^(yes|yeah|yep|ok|okay|sure|do it|go ahead|apply|accept|haan|han|ha|हाँ|हां|जी|ஆம்|అవును|ಹೌದು|হ্যাঁ)( please)?[.! ]*$/i;
const NO = /^(no|nope|cancel|stop|don'?t|nahi|nahin|नहीं)( thanks)?[.! ]*$/i;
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
  const next = useRef(1);
  const setGoal = (g: Goal) => qc.setQueryData(['goal'], g);

  const build = useMutation({
    mutationFn: (f: GoalDraft) => api.createGoal({ ...f, timezone: timezone() }),
    onSuccess: (g) => {
      setGoal(g);
      put(EMPTY());
      setTouched(false);
      void go('/goal');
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
      case 'goal': {
        const before = form;
        setForm(p.form);
        setFilled((n) => n + 1);
        void go(goal ? '/goal?new=1' : '/');
        return async () => put(before);
      }
      case 'plan': {
        setGoal(await api.updateGoal(p.goalId, p.change));
        void go('/goal');
        return goal ? async () => setGoal(await api.updateGoal(p.goalId, { dailyMinutes: goal.dailyMinutes, studyDays: goal.studyDays, deadline: goal.deadline })) : undefined;
      }
      case 'replan':
        setGoal(await api.replan(p.goalId, p.change));
        void go('/schedule');
        return undefined;
      case 'topics': {
        setGoal(await api.saveTopics(p.goalId, p.topics));
        void go('/goal');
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
  const accept = async (m: Message, alsoBuild = false) => {
    if (!m.proposal || m.state !== 'open') return;
    patch(m.id, { state: 'saving' });
    try {
      const undo = await save(m.proposal);
      patch(m.id, { state: 'done', undo: alsoBuild ? undefined : undo });
      if (alsoBuild && m.proposal.kind === 'goal') build.mutate(m.proposal.form);
    } catch (e) {
      patch(m.id, { state: 'open' });
      add({ from: 'assistant', text: message(e), failed: true });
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

  const send = async (text: string) => {
    const open = messages.findLast((m) => m.state === 'open');
    add({ from: 'you', text });
    if (open && YES.test(text)) return accept(open);
    if (open && NO.test(text)) {
      dismiss(open);
      return add({ from: 'assistant', text: 'Left as it was.' });
    }
    setBusy('Working out what you need');
    try {
      const history = messages.filter((m) => !m.failed).slice(-6).map((m) => ({
        from: m.from,
        text: `${m.text}${m.proposal ? ` [Preview, ${m.state}: ${m.proposal.rows.map((r) => `${r.label}: ${r.to}`).join('; ')}]` : ''}`.slice(0, 1200),
      }));
      const draft = open?.proposal?.kind === 'goal' ? open.proposal.form : touched ? form : null;
      const r = await api.assistant({ message: text, page: pathname.slice(0, 40), timezone: timezone(), history, form: draft, selected });
      if (r.question) {
        setBusy('Checking your documents');
        const answer = await api.ask({ question: r.question, documentIds: selected });
        qc.setQueryData<Answer[]>(['answers'], (old) => old && [...old, answer]);
        add({ from: 'assistant', text: answer.parts.map((p) => p.text).join(' ') || 'Your documents do not answer this.', answer });
      } else {
        // A newer preview replaces the older one, so "yes" always means the last one.
        if (r.proposal) setMessages((all) => all.map((m) => (m.state === 'open' ? { ...m, state: 'dismissed' } : m)));
        add({ from: 'assistant', text: r.reply, links: r.links, ...(r.proposal && { proposal: r.proposal, state: 'open' as const }) });
      }
    } catch (e) {
      add({ from: 'assistant', text: message(e), failed: true });
    } finally {
      setBusy(null);
    }
  };

  return <Context value={{ form, setForm, filled, build, selected, setSelected, messages, busy, send, accept, dismiss, undo, clear: () => setMessages([]), chat, setChat }}>{children}</Context>;
}
