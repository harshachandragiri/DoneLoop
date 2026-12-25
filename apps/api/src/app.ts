import 'reflect-metadata';
import { existsSync } from 'node:fs';
import { Controller, Get, Inject, Module, type INestApplication } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { sql } from 'drizzle-orm';
import type { NextFunction, Request, Response } from 'express';
import { AssistantController, AssistantService } from './assistant/assistant.ts';
import { AuthController, AuthService } from './session/auth.ts';
import { TestController, TestService } from './checks/tests.ts';
import { CheckController, CheckService } from './checks/checks.ts';
import { CONFIG, ROOT, type Config } from './config.ts';
import { DB, openDb, type Db } from './db/db.ts';
import { DocumentController, DocumentService } from './documents/documents.ts';
import { correlationId, ErrorFilter } from './errors.ts';
import { GoalController, GoalService } from './goals/goals.ts';
import { TranslateController, TranslateService } from './language/translate.ts';
import { ReminderController, ReminderService } from './reminders/reminders.ts';
import { RunService } from './runs/runs.ts';
import { RunController } from './runs/tower.ts';
import { SampleController, SampleService } from './sample/sample.ts';
import { FETCH, SarvamController, SarvamService } from './sarvam/sarvam.ts';
import { MeController, SessionService } from './session/session.ts';
import { MAX_AUDIO, SpeechController, SpeechService } from './speech/speech.ts';

@Controller('health')
class HealthController {
  constructor(@Inject(DB) private readonly db: Db) {}
  @Get('live')
  live() {
    return { status: 'ok' };
  }
  @Get('ready')
  async ready() {
    await this.db.execute(sql`select 1`);
    return { status: 'ok' };
  }
}

export async function createApp(config: Config, fetcher: typeof fetch = fetch): Promise<INestApplication> {
  const { db, close } = await openDb(config);

  @Module({
    controllers: [HealthController, MeController, SarvamController, RunController, GoalController, DocumentController, AssistantController, CheckController, TestController, AuthController, SpeechController, TranslateController, ReminderController, SampleController],
    providers: [{ provide: CONFIG, useValue: config }, { provide: DB, useValue: db }, { provide: FETCH, useValue: fetcher }, SessionService, SarvamService, RunService, GoalService, DocumentService, AssistantService, CheckService, TestService, AuthService, SpeechService, TranslateService, ReminderService, SampleService],
  })
  class AppModule {
    constructor(
      @Inject(DocumentService) private readonly documents: DocumentService,
      @Inject(ReminderService) private readonly reminders: ReminderService,
    ) {}
    async onApplicationShutdown() {
      this.reminders.stop();
      await this.documents.idle();
      await close();
    }
  }

  const app = await NestFactory.create<NestExpressApplication>(AppModule, { logger: ['error', 'warn'] });
  app.disable('x-powered-by');
  app.set('trust proxy', 1);
  app.useBodyParser('raw', { type: 'audio/wav', limit: MAX_AUDIO });
  app.use((req: Request, res: Response, next: NextFunction) => {
    const id = correlationId(req);
    res.setHeader('x-correlation-id', id);
    res.setHeader('x-content-type-options', 'nosniff');
    res.setHeader('referrer-policy', 'same-origin');
    res.setHeader('x-frame-options', 'DENY');
    const origin = req.header('origin');
    // State changes must come from our own page. Browsers always send Origin on these.
    if (!['GET', 'HEAD', 'OPTIONS'].includes(req.method) && origin !== config.WEB_ORIGIN) {
      res.status(403).json({ error: { code: 'ORIGIN_REJECTED', message: 'This request did not come from DoneLoop.', retryable: false, correlationId: id } });
      return;
    }
    next();
  });
  app.useGlobalFilters(new ErrorFilter());
  const web = `${ROOT}apps/web/dist`;
  if (existsSync(web)) {
    app.useStaticAssets(web);
    app.use((req: Request, res: Response, next: NextFunction) => {
      if (req.method === 'GET' && !/^\/(api|health)(\/|$)/.test(req.path) && req.accepts('html')) res.sendFile(`${web}/index.html`);
      else next();
    });
  }
  await app.get(RunService).closeInterrupted();
  await app.get(DocumentService).resume();
  if (config.NODE_ENV !== 'test') app.get(ReminderService).begin();
  app.enableShutdownHooks();
  return app;
}
