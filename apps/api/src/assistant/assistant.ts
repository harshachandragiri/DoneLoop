import { Body, Controller, Get, HttpCode, Inject, Injectable, Post, Req } from '@nestjs/common';
import { AskAssistant, slugOf, type AssistantReply, type DocumentInfo, type Goal, type Thing } from '@doneloop/shared';
import type { Request } from 'express';
import { DocumentService } from '../documents/documents.ts';
import { AppError, parse } from '../errors.ts';
import { GoalService, isTimezone, todayIn } from '../goals/goals.ts';
import { ReminderService } from '../reminders/reminders.ts';
import { RunService } from '../runs/runs.ts';
import type { Message } from '../sarvam/client.ts';
import { SarvamService } from '../sarvam/sarvam.ts';
import { ANYONE, SessionService } from '../session/session.ts';
import { CheckService } from '../checks/checks.ts';
import { TestService } from '../checks/tests.ts';
import { ANSWERED, answerAnything, honest, ONE_QUESTION, type Scene, type Tools } from './agent.ts';
import { LEARNING } from './learning.ts';
import { link, type Named } from './names.ts';
import { WaitService } from './waits.ts';
import { LearnerService } from '../learner/learner.ts';
import { ChatService, repeats } from './chats.ts';
import { records } from './records.ts';
import { pick, StaffAssistant } from './staff.ts';
import { describe, direct, Intent, outline, plainAnswer, propose, SYSTEM } from './understand.ts';

/** Answers questions and prepares changes. It never writes: accepting a preview goes through the ordinary endpoints. */
@Injectable()
export class AssistantService {
  constructor(
    @Inject(GoalService) private readonly goals: GoalService,
    @Inject(DocumentService) private readonly documents: DocumentService,
    @Inject(CheckService) private readonly checks: CheckService,
    @Inject(TestService) private readonly tests: TestService,
    @Inject(ReminderService) private readonly reminders: ReminderService,
    @Inject(RunService) private readonly runs: RunService,
    @Inject(SarvamService) private readonly sarvam: SarvamService,
    @Inject(LearnerService) private readonly learner: LearnerService,
    @Inject(ChatService) private readonly chats: ChatService,
    @Inject(WaitService) private readonly waits: WaitService,
  ) {}

  /** What a question can name or point at with "@". */
  async things(userId: string): Promise<Named[]> {
    const [goal, documents] = await Promise.all([this.goals.current(userId), this.documents.list(userId)]);
    return thingsOf(goal, documents);
  }

  /** Answers, and keeps the turn when it belongs to a chat. */
  async ask(userId: string, ask: AskAssistant, place = ''): Promise<AssistantReply> {
    // Checked first, so nothing is paid for when the chat is not theirs.
    const chat = ask.chatId ? await this.chats.one(userId, ask.chatId) : null;
    const files = await this.documents.chosen(userId, ask);
    const reply = (await this.open(userId, ask.message)) ?? (await this.reply(userId, ask, chat, place, files));
    if (chat) await this.chats.turn(userId, chat.id, ask.message, reply, files.map((f) => f.name));
    return reply;
  }

  /** The chat never answers a question from a quiz that is still open. */
  private async open(userId: string, message: string): Promise<AssistantReply | null> {
    const [checks, tests] = await Promise.all([this.checks.list(userId), this.tests.list(userId)]);
    const check = checks.find((c) => c.status !== 'finished' && c.questions.some((q) => repeats(message, q.question)));
    const test = tests.find((t) => t.status === 'open' && t.questions.some((q) => repeats(message, q.question)));
    if (!check && !test) return null;
    return { runId: null, reply: 'That question is in a quiz you have open, so I will not answer it here. Finish the quiz, and you will see every answer with the reason.', proposal: null, links: [check ? { to: `/prove?topic=${check.topicId}`, label: 'Your check' } : { to: `/practice-test?id=${test!.id}`, label: 'Your practice test' }], asking: null, sources: [], answer: null, steps: [], tables: [] };
  }

  private async reply(userId: string, ask: AskAssistant, chat: { id: string; topicId: string | null } | null, place: string, files: DocumentInfo[]): Promise<AssistantReply> {
    if (!isTimezone(ask.timezone)) throw new AppError(400, 'VALIDATION_FAILED', 'timezone: unknown time zone');
    const known = direct(ask.message);
    if (known) return known;
    const answered = ask.asking && plainAnswer({ goal: await this.goals.current(userId), today: todayIn(ask.timezone) }, ask);
    if (answered) return answered;
    await this.runs.guard(userId);
    const [goal, saved, learner, earlier] = await Promise.all([this.goals.current(userId), this.documents.list(userId), this.learner.context(userId), this.chats.earlier(userId, chat?.id ?? null)]);
    const documents = [...files.filter((f) => f.keepUntil), ...saved];
    const topic = goal?.topics.find((t) => t.id === chat?.topicId);
    const state = { goal, documents, today: goal?.today ?? todayIn(ask.timezone) };
    const about = describe(state, ask);
    const history = ask.history.map((h): Message => ({ role: h.from === 'you' ? 'user' : 'assistant', content: h.text }));
    const things = thingsOf(goal, documents);
    const scene: Scene = { things, page: seen(ask.page, things, goal), refs: pick(ask.refs, things) };
    return this.runs.run(userId, 'Assistant', async (ctx) => {
      const wait = ask.resume ? await this.waits.take(userId, ask.resume) : null;
      const opts = { onCall: ctx.onCall };
      const understand = async (request: string | null) => {
        const messages: Message[] = [{ role: 'system', content: `${SYSTEM}\n${about}` }, ...history, { role: 'user', content: request ? `${ask.message}\nWorked out from their records, so do exactly this: ${request}` : ask.message }];
        return ctx.step('Understand the request', () => this.sarvam.client.json('intent', Intent, messages, { ...opts, prompt: SYSTEM, timeoutMs: 25_000, maxTokens: 1500 }), (i) => i.action);
      };
      const prepare = (intent: Intent) => ctx.step('Check it and prepare a preview', async () => propose(intent, state, ask), (r) => r.proposal?.title ?? (r.asking ? `Ask about: ${r.asking.slot}` : 'Reply only'));
      if (ask.asking) {
        // The learner is in the middle of describing a goal. Only something else entirely goes to the reasoning loop.
        const intent = await understand(null).catch(() => null);
        if (intent && intent.action !== 'none') return { ...(await prepare(intent)), runId: ctx.runId };
      }
      const tools: Tools = {
        records: async () => {
          const [checks, tests, asked, reminders, ideas] = await Promise.all([this.checks.list(userId), this.tests.list(userId), this.documents.history(userId), this.reminders.get(userId), this.learner.standing(userId)]);
          return records(goal, checks, tests, saved, asked, reminders, ideas);
        },
        // Only what they chose is searched, so a long list of documents never mixes into an answer.
        documents: async (question) => (files.length ? this.documents.ask(userId, { question, documentIds: files.map((f) => f.id) }, ask.voice ? undefined : ask.style?.answer) : null),
        act: async (request) => prepare(await understand(request)),
      };
      const knows = `${outline(state, ask)}${place}\n<learner>\n${learner}\n</learner>${topic ? `\nThis chat is about topic ${topic.position + 1}, ${topic.title.replace(/[<>]/g, ' ')}. A message without a subject is about it.` : ''}${earlier ? `\n<earlier_chats>\n${earlier}\n</earlier_chats>` : ''}`;
      // Their answer to a question that they asked to be asked. Written out as a request, it would no longer be an answer.
      const answering = ONE_QUESTION.test(ask.history.at(-2)?.text ?? '') && !/\?\s*$/.test(ask.message);
      const full = wait || answering ? null : await this.learner.rewrite(ask.message, history, ctx, (q) => honest(q, [ask.message, knows, ...history.map((h) => h.content)].join('\n')), files.map((f) => f.name));
      try {
        const { reply, waiting } = await answerAnything({ client: this.sarvam.client, ask: answering ? { ...ask, message: `${ask.message}\n<meaning>${ANSWERED} Say first whether it is right, then why in one or two sentences, and correct what is wrong. Use finish.</meaning>` } : full ? { ...ask, message: `${ask.message}\n<meaning>${full}</meaning>` } : ask, history, state: knows, today: state.today, tools, step: ctx.step, opts, desk: LEARNING, scene, files: files.map((f) => f.name) }, wait ? { id: ask.resume!, saver: wait.saver } : undefined);
        if (waiting) await this.waits.keep(userId, waiting.id, waiting.saver, waiting.choices);
        return { ...reply, steps: full ? [`Read your message as: ${full}`, ...reply.steps] : reply.steps, runId: ctx.runId };
      } catch (e) {
        // The question is still open when the answer to it could not be worked out.
        await wait?.back();
        throw e;
      }
    }, ask.message);
  }
}

const thingsOf = (goal: Goal | null, documents: { id: string; name: string; folder: string }[]): Named[] => [
  ...(goal?.topics ?? []).map((t, i): Named => ({ kind: 'topic', id: t.id, name: t.title, note: `Topic ${i + 1}`, field: 'topic', value: t.title })),
  ...documents.map((d): Named => ({ kind: 'document', id: d.id, name: d.name, note: d.folder, field: 'name', value: d.name })),
];
/** An address can hold letters of any script, or be broken. */
const decode = (s: string | undefined) => {
  try {
    return s && decodeURIComponent(s);
  } catch {
    return undefined;
  }
};
const PAGES: Record<string, string> = { '/': 'Home, with what to do today', '/schedule': 'their schedule', '/progress': 'their progress, with their topics as test tubes', '/documents': 'their documents', '/plan': 'their plan', '/prove': 'the page to prove topics', '/practice-test': 'a practice test' };
/** What a learner has open. A topic is in the address by its name or its id. */
function seen(page: string, things: Named[], goal: Goal | null): Scene['page'] {
  const url = new URL(page, 'http://page');
  const said = decode(/^\/prove\/([^/]+)/.exec(url.pathname)?.[1]) ?? url.searchParams.get('topic');
  const topic = said ? things.find((t) => t.kind === 'topic' && (t.id === said || (goal && slugOf(goal, t.id) === said))) : undefined;
  const text = PAGES[`/${url.pathname.split('/')[1]}`] ?? '';
  return { text: topic && goal ? `${text}, on the topic "${topic.name.replace(/[<>\n]/g, ' ')}"` : text, links: topic ? [link(topic, 'page')] : [] };
}

@Controller('api/v1/assistant')
export class AssistantController {
  constructor(
    @Inject(AssistantService) private readonly assistant: AssistantService,
    @Inject(StaffAssistant) private readonly staff: StaffAssistant,
    @Inject(SessionService) private readonly sessions: SessionService,
  ) {}
  /** What can be picked with "@". */
  @Get('things')
  async things(@Req() req: Request): Promise<{ items: Thing[] }> {
    const user = await this.sessions.require(req, ANYONE);
    const all = user.role === 'learner' ? await this.assistant.things(user.id) : await this.staff.things(user);
    return { items: all.map(({ kind, id, name, note }) => ({ kind, id, name, note })) };
  }
  @Post()
  @HttpCode(200)
  async ask(@Req() req: Request, @Body() body: unknown) {
    const user = await this.sessions.require(req, ANYONE);
    const ask = parse(AskAssistant, body);
    return user.role === 'learner' ? this.assistant.ask(user.id, ask, user.institute ? `\nThey are a student of ${user.institute.name.replace(/[<>\n]/g, ' ')} in ${user.institute.city.replace(/[<>\n]/g, ' ')}.` : '') : this.staff.ask(user, ask);
  }
}
