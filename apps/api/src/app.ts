import 'reflect-metadata';
import { existsSync } from 'node:fs';
import { Controller, Get, Inject, Module, type INestApplication } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { sql } from 'drizzle-orm';
import type { NextFunction, Request, Response } from 'express';
import { AssistantController, AssistantService } from './assistant/assistant.ts';
import { CONFIG, ROOT, type Config } from './config.ts';
import { DB, openDb, type Db } from './db/db.ts';
import { DocumentController, DocumentService } from './documents/documents.ts';
import { correlationId, ErrorFilter } from './errors.ts';
import { GoalController, GoalService } from './goals/goals.ts';
import { RunService } from './runs/runs.ts';
import { FETCH, SarvamController, SarvamService } from './sarvam/sarvam.ts';
import { MeController, SessionService } from './session/session.ts';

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
    controllers: [HealthController, MeController, SarvamController, GoalController, DocumentController, AssistantController],
    providers: [{ provide: CONFIG, useValue: config }, { provide: DB, useValue: db }, { provide: FETCH, useValue: fetcher }, SessionService, SarvamService, RunService, GoalService, DocumentService, AssistantService],
  })
  class AppModule {
    constructor(@Inject(DocumentService) private readonly documents: DocumentService) {}
    async onApplicationShutdown() {
      await this.documents.idle();
      await close();
    }
  }

  const app = await NestFactory.create<NestExpressApplication>(AppModule, { logger: ['error', 'warn'] });
  app.disable('x-powered-by');
  app.set('trust proxy', 1);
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
  app.enableShutdownHooks();
  return app;
}
