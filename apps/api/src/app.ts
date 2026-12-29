import 'reflect-metadata';
import { existsSync } from 'node:fs';
import { Controller, Get, Inject, Module, type INestApplication } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { sql } from 'drizzle-orm';
import type { NextFunction, Request, Response } from 'express';
import { AssistantController, AssistantService } from './assistant/assistant.ts';
import { ChatController, ChatService } from './assistant/chats.ts';
import { AuthController, AuthService } from './session/auth.ts';
import { TestController, TestService } from './checks/tests.ts';
import { CheckController, CheckService } from './checks/checks.ts';
import { ReviewController, ReviewService } from './checks/review.ts';
import { LearnerController, LearnerService } from './learner/learner.ts';
import { CONFIG, ROOT, type Config } from './config.ts';
import { DB, openDb, type Db } from './db/db.ts';
import { DocumentController, DocumentService } from './documents/documents.ts';
import { correlationId, ErrorFilter } from './errors.ts';
import { ClassService } from './institutes/class.ts';
import { CourseController, CourseService, OpenCourseController } from './institutes/courses.ts';
import { InstituteController, InstituteService, JoinController, SuperController } from './institutes/institutes.ts';
import { StaffAssistant } from './assistant/staff.ts';
import { WaitService } from './assistant/waits.ts';
import { GoalController, GoalService } from './goals/goals.ts';
import { TranslateController, TranslateService } from './language/translate.ts';
import { ReminderController, ReminderService } from './reminders/reminders.ts';
import { RunService } from './runs/runs.ts';
import { PriceController, PriceService } from './runs/prices.ts';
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

/** Blob addresses are used by the microphone worklet and the voice. Charts set inline sizes. */
const CSP = "default-src 'self'; script-src 'self' blob:; worker-src 'self' blob:; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; media-src 'self' data: blob:; font-src 'self' data:; connect-src 'self'; object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'";

export async function createApp(config: Config, fetcher: typeof fetch = fetch): Promise<INestApplication> {
  const { db, close } = await openDb(config);

  @Module({
    controllers: [HealthController, MeController, SarvamController, RunController, PriceController, GoalController, DocumentController, AssistantController, ChatController, CheckController, ReviewController, TestController, AuthController, SpeechController, TranslateController, ReminderController, SampleController, LearnerController, SuperController, InstituteController, CourseController, OpenCourseController, JoinController],
    providers: [{ provide: CONFIG, useValue: config }, { provide: DB, useValue: db }, { provide: FETCH, useValue: fetcher }, SessionService, SarvamService, PriceService, RunService, GoalService, DocumentService, AssistantService, ChatService, CheckService, ReviewService, TestService, AuthService, SpeechService, TranslateService, ReminderService, SampleService, LearnerService, InstituteService, CourseService, ClassService, StaffAssistant, WaitService],
  })
  class AppModule {
    constructor(
      @Inject(DocumentService) private readonly documents: DocumentService,
      @Inject(ReminderService) private readonly reminders: ReminderService,
    ) {}
    async onApplicationShutdown() {
      this.reminders.stop();
      this.documents.stop();
      await this.documents.idle();
      await close();
    }
  }

  const app = await NestFactory.create<NestExpressApplication>(AppModule, { logger: ['error', 'warn'] });
  app.disable('x-powered-by');
  app.set('trust proxy', 1);
  // Room for a drawing. Every field has its own, smaller limit.
  app.useBodyParser('json', { limit: '1mb' });
  app.useBodyParser('raw', { type: 'audio/wav', limit: MAX_AUDIO });
  app.use((req: Request, res: Response, next: NextFunction) => {
    const id = correlationId(req);
    res.setHeader('x-correlation-id', id);
    res.setHeader('x-content-type-options', 'nosniff');
    res.setHeader('referrer-policy', 'same-origin');
    res.setHeader('x-frame-options', 'DENY');
    res.setHeader('content-security-policy', CSP);
    res.setHeader('permissions-policy', 'microphone=(self), camera=(), geolocation=()');
    if (/%00/.test(req.url)) {
      res.status(400).json({ error: { code: 'VALIDATION_FAILED', message: 'That address is not valid.', retryable: false, correlationId: id } });
      return;
    }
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
    app.useStaticAssets(web, {
      // Built files have a hash in their name, so a changed file gets a new address.
      setHeaders: (res: Response, path: string) => void (path.includes('/assets/') && res.setHeader('cache-control', 'public, max-age=31536000, immutable')),
    });
    app.use((req: Request, res: Response, next: NextFunction) => {
      // A missing file must be a 404. Answered with the page, an old tab would run HTML as code and stay blank.
      if (['GET', 'HEAD'].includes(req.method) && !/^\/(api|health|assets)(\/|$)|\.[a-z0-9]+$/i.test(req.path) && req.accepts('html')) res.sendFile(`${web}/index.html`);
      else next();
    });
  }
  await app.get(RunService).closeInterrupted();
  await app.get(DocumentService).resume();
  if (config.NODE_ENV !== 'test') {
    app.get(ReminderService).begin();
    app.get(DocumentService).begin();
  }
  app.enableShutdownHooks();
  return app;
}
