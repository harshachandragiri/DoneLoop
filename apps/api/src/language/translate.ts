import { Body, Controller, HttpCode, Inject, Injectable, Post, Req } from '@nestjs/common';
import { LANGUAGES, Translate } from '@doneloop/shared';
import type { Request } from 'express';
import { parse } from '../errors.ts';
import { RunService } from '../runs/runs.ts';
import { SarvamService } from '../sarvam/sarvam.ts';
import { ANYONE, SessionService } from '../session/session.ts';

@Injectable()
export class TranslateService {
  constructor(
    @Inject(RunService) private readonly runs: RunService,
    @Inject(SarvamService) private readonly sarvam: SarvamService,
  ) {}

  /** Each text is translated by itself, so a sentence keeps its own source and an option keeps its place. */
  async translate(userId: string, { texts, language }: Translate): Promise<{ texts: string[] }> {
    await this.runs.guard(userId);
    return this.runs.run(userId, 'Translate', (ctx) =>
      ctx.step(`Translate into ${LANGUAGES[language]}`, async () => ({ texts: await Promise.all(texts.map((t) => this.sarvam.client.translate(t, language, { onCall: ctx.onCall, timeoutMs: 20_000 }))) }), () => `${texts.length} ${texts.length === 1 ? 'text' : 'texts'}`));
  }
}

@Controller('api/v1/translate')
export class TranslateController {
  constructor(
    @Inject(TranslateService) private readonly translator: TranslateService,
    @Inject(SessionService) private readonly sessions: SessionService,
  ) {}
  @Post()
  @HttpCode(200)
  async translate(@Req() req: Request, @Body() body: unknown) {
    return this.translator.translate((await this.sessions.require(req, ANYONE)).id, parse(Translate, body));
  }
}
