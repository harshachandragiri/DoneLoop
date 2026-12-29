import { Controller, Get, HttpCode, Inject, Injectable, Post, Req } from '@nestjs/common';
import type { SarvamStatus } from '@doneloop/shared';
import type { Request } from 'express';
import { CONFIG, type Config } from '../config.ts';
import { DB, type Db } from '../db/db.ts';
import { modelCalls } from '../db/schema.ts';
import { AppError } from '../errors.ts';
import { PriceService } from '../runs/prices.ts';
import { RunService } from '../runs/runs.ts';
import { ANYONE, SessionService } from '../session/session.ts';
import { SarvamClient, SarvamError, type CallRecord } from './client.ts';

/** Replaceable so tests never spend credits. */
export const FETCH = Symbol('FETCH');

@Injectable()
export class SarvamService {
  readonly client: SarvamClient;
  private lastCheck: SarvamStatus['lastCheck'] = null;
  private lastCheckAt = 0;

  constructor(
    @Inject(CONFIG) private readonly config: Config,
    @Inject(DB) private readonly db: Db,
    @Inject(FETCH) fetcher: typeof fetch,
    @Inject(RunService) runs: RunService,
    @Inject(PriceService) prices: PriceService,
  ) {
    this.client = new SarvamClient(config, async (url, init) => runs.sabotage(String(url)) ?? fetcher(url, init), undefined, () => prices.prices);
  }

  recorder(userId: string | null) {
    return async (r: CallRecord) => {
      await this.db.insert(modelCalls).values({ userId, ...r });
    };
  }

  status(): SarvamStatus {
    const c = this.config;
    return {
      configured: this.client.configured,
      models: { chat: c.SARVAM_CHAT_MODEL, embedding: c.SARVAM_EMBEDDING_MODEL, stt: c.SARVAM_STT_MODEL, tts: c.SARVAM_TTS_MODEL, decisions: c.SARVAM_DECISION_MODEL, translate: c.SARVAM_TRANSLATE_MODEL },
      lastCheck: this.lastCheck,
    };
  }

  /** A real, small call. Limited to one every 5 seconds because it spends credits. */
  async check(userId: string): Promise<SarvamStatus> {
    if (Date.now() - this.lastCheckAt < 5000) throw new AppError(429, 'RATE_LIMITED', 'Wait a few seconds before testing again.', true);
    this.lastCheckAt = Date.now();
    const started = performance.now();
    let ok = true;
    let detail = 'Sarvam answered.';
    try {
      await this.client.chat([{ role: 'user', content: 'Reply with the single word: ready' }], { maxTokens: 64, timeoutMs: 20_000, onCall: this.recorder(userId) });
    } catch (e) {
      if (!(e instanceof SarvamError)) throw e;
      ok = false;
      detail = e.message;
    }
    this.lastCheck = { ok, detail, at: new Date().toISOString(), latencyMs: Math.round(performance.now() - started) };
    return this.status();
  }
}

@Controller('api/v1/integrations/sarvam')
export class SarvamController {
  constructor(
    @Inject(SarvamService) private readonly sarvam: SarvamService,
    @Inject(SessionService) private readonly sessions: SessionService,
  ) {}

  @Get()
  async status(@Req() req: Request) {
    await this.sessions.require(req, ANYONE);
    return this.sarvam.status();
  }

  @Post('check')
  @HttpCode(200)
  async check(@Req() req: Request) {
    return this.sarvam.check((await this.sessions.require(req, ANYONE)).id);
  }
}
