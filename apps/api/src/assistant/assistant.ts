import { Body, Controller, HttpCode, Inject, Injectable, Post, Req } from '@nestjs/common';
import { AskAssistant, type AssistantReply } from '@doneloop/shared';
import type { Request } from 'express';
import { DocumentService } from '../documents/documents.ts';
import { AppError, parse } from '../errors.ts';
import { GoalService, isTimezone, todayIn } from '../goals/goals.ts';
import { ReminderService } from '../reminders/reminders.ts';
import { RunService } from '../runs/runs.ts';
import type { Message } from '../sarvam/client.ts';
import { SarvamService } from '../sarvam/sarvam.ts';
import { SessionService } from '../session/session.ts';
import { CheckService } from '../checks/checks.ts';
import { TestService } from '../checks/tests.ts';
import { answerAnything, honest, type Tools } from './agent.ts';
import { LearnerService } from '../learner/learner.ts';
import { records } from './records.ts';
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
  ) {}

  async ask(userId: string, ask: AskAssistant): Promise<AssistantReply> {
    if (!isTimezone(ask.timezone)) throw new AppError(400, 'VALIDATION_FAILED', 'timezone: unknown time zone');
    const known = direct(ask.message);
    if (known) return known;
    const answered = ask.asking && plainAnswer({ goal: await this.goals.current(userId), today: todayIn(ask.timezone) }, ask);
    if (answered) return answered;
    await this.runs.guard(userId);
    const [goal, documents, learner] = await Promise.all([this.goals.current(userId), this.documents.list(userId), this.learner.context(userId)]);
    const state = { goal, documents, today: goal?.today ?? todayIn(ask.timezone) };
    const about = describe(state, ask);
    const history = ask.history.map((h): Message => ({ role: h.from === 'you' ? 'user' : 'assistant', content: h.text }));
    const ready = new Set(documents.filter((d) => d.status === 'ready').map((d) => d.id));
    const picked = ask.selected.filter((id) => ready.has(id));
    return this.runs.run(userId, 'Assistant', async (ctx) => {
      const opts = { onCall: ctx.onCall };
      const understand = async (request: string | null) => {
        const messages: Message[] = [{ role: 'system', content: `${SYSTEM}\n${about}` }, ...history, { role: 'user', content: request ? `${ask.message}\nWorked out from their records, so do exactly this: ${request}` : ask.message }];
        return ctx.step('Understand the request', () => this.sarvam.client.json('intent', Intent, messages, { ...opts, timeoutMs: 25_000, maxTokens: 1500 }), (i) => i.action);
      };
      const prepare = (intent: Intent) => ctx.step('Check it and prepare a preview', async () => propose(intent, state, ask), (r) => r.proposal?.title ?? (r.asking ? `Ask about: ${r.asking.slot}` : 'Reply only'));
      if (ask.asking) {
        // The learner is in the middle of describing a goal. Only something else entirely goes to the reasoning loop.
        const intent = await understand(null).catch(() => null);
        if (intent && intent.action !== 'none') return { ...(await prepare(intent)), runId: ctx.runId };
      }
      const tools: Tools = {
        records: async () => {
          const [checks, tests, asked, reminders] = await Promise.all([this.checks.list(userId), this.tests.list(userId), this.documents.history(userId), this.reminders.get(userId)]);
          return records(goal, checks, tests, documents, asked, reminders);
        },
        documents: async (question) => (ready.size ? this.documents.ask(userId, { question, documentIds: picked }) : null),
        act: async (request) => prepare(await understand(request)),
      };
      const knows = `${outline(state, ask)}\n<learner>\n${learner}\n</learner>`;
      const full = await this.learner.rewrite(ask.message, history, ctx, (q) => honest(q, [ask.message, knows, ...history.map((h) => h.content)].join('\n')));
      const reply = await answerAnything(this.sarvam.client, full ? { ...ask, message: `${ask.message}\nIn full: ${full}` } : ask, history, knows, state.today, tools, ctx.step, opts);
      return { ...reply, steps: full ? [`Read your message as: ${full}`, ...reply.steps] : reply.steps, runId: ctx.runId };
    }, ask.message);
  }
}

@Controller('api/v1/assistant')
export class AssistantController {
  constructor(
    @Inject(AssistantService) private readonly assistant: AssistantService,
    @Inject(SessionService) private readonly sessions: SessionService,
  ) {}
  @Post()
  @HttpCode(200)
  async ask(@Req() req: Request, @Body() body: unknown) {
    return this.assistant.ask((await this.sessions.require(req)).id, parse(AskAssistant, body));
  }
}
