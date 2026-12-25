import { Body, Controller, HttpCode, Inject, Injectable, Post, Req } from '@nestjs/common';
import { AskAssistant, type AssistantReply } from '@doneloop/shared';
import type { Request } from 'express';
import { DocumentService } from '../documents/documents.ts';
import { AppError, parse } from '../errors.ts';
import { GoalService, isTimezone, todayIn } from '../goals/goals.ts';
import { RunService } from '../runs/runs.ts';
import type { Message } from '../sarvam/client.ts';
import { SarvamService } from '../sarvam/sarvam.ts';
import { SessionService } from '../session/session.ts';
import { describe, Intent, propose, SYSTEM } from './understand.ts';

/** Understands a request and returns a preview. It never writes: accepting a preview goes through the ordinary endpoints. */
@Injectable()
export class AssistantService {
  constructor(
    @Inject(GoalService) private readonly goals: GoalService,
    @Inject(DocumentService) private readonly documents: DocumentService,
    @Inject(RunService) private readonly runs: RunService,
    @Inject(SarvamService) private readonly sarvam: SarvamService,
  ) {}

  async ask(userId: string, ask: AskAssistant): Promise<AssistantReply> {
    if (!isTimezone(ask.timezone)) throw new AppError(400, 'VALIDATION_FAILED', 'timezone: unknown time zone');
    await this.runs.guard(userId);
    const [goal, documents] = await Promise.all([this.goals.current(userId), this.documents.list(userId)]);
    const state = { goal, documents, today: goal?.today ?? todayIn(ask.timezone) };
    const messages: Message[] = [
      { role: 'system', content: `${SYSTEM}\n${describe(state, ask)}` },
      ...ask.history.map((h): Message => ({ role: h.from === 'you' ? 'user' : 'assistant', content: h.text })),
      { role: 'user', content: ask.message },
    ];
    return this.runs.run(userId, 'Assistant', async (ctx) => {
      const intent = await ctx.step('Understand the request', () => this.sarvam.client.json('intent', Intent, messages, { onCall: ctx.onCall, timeoutMs: 25_000, maxTokens: 1500 }), (i) => i.action);
      return ctx.step('Check it and prepare a preview', async () => propose(intent, state, ask), (r) => r.proposal?.title ?? (r.question ? 'Question for the documents' : 'Reply only'));
    });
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
