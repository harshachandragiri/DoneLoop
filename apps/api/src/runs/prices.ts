import { Body, Controller, Get, Inject, Injectable, Put, Req, type OnModuleInit } from '@nestjs/common';
import { AI_PRICES, pageCost, PER_PERSON_INR, SaveAiPrices, type AiLimits, type AiPrices, type AiPriceSettings } from '@doneloop/shared';
import { sql } from 'drizzle-orm';
import type { Request } from 'express';
import { CONFIG, type Config } from '../config.ts';
import { DB, type Db } from '../db/db.ts';
import { aiPrices, modelCalls } from '../db/schema.ts';
import { parse } from '../errors.ts';
import { SessionService, type User } from '../session/session.ts';

/** The start of this calendar month in India, where every institute is. */
export const MONTH = sql`(date_trunc('month', now() at time zone 'Asia/Kolkata') at time zone 'Asia/Kolkata')`;

/** What AI work costs and how much may be spent. Until a super admin saves other figures, the published prices and the limit in the environment count. */
@Injectable()
export class PriceService implements OnModuleInit {
  private saved: typeof aiPrices.$inferSelect | null = null;
  constructor(
    @Inject(DB) private readonly db: Db,
    @Inject(CONFIG) private readonly config: Config,
  ) {}
  async onModuleInit() {
    this.saved = (await this.db.select().from(aiPrices).limit(1))[0] ?? null;
  }

  get prices(): AiPrices {
    return this.saved?.prices ?? AI_PRICES;
  }
  get limits(): AiLimits {
    return this.saved?.limits ?? this.start.limits;
  }
  /** One page of a document, with GST. */
  get page() {
    return pageCost(this.prices);
  }
  private get start() {
    return { prices: AI_PRICES, limits: { total: this.config.SARVAM_BUDGET_INR, perPerson: PER_PERSON_INR } };
  }

  async show(): Promise<AiPriceSettings> {
    const [r] = await this.db.select({ inr: sql<number>`coalesce(sum(${modelCalls.costInr}), 0)::float8` }).from(modelCalls);
    return { prices: this.prices, limits: this.limits, start: this.start, spent: r!.inr, changedBy: this.saved?.changedBy ?? null, changedAt: this.saved?.changedAt.toISOString() ?? null };
  }
  /** Counts from the next AI call. What earlier calls cost was recorded with them and stays. */
  async save(user: User, body: SaveAiPrices): Promise<AiPriceSettings> {
    const row = { ...body, changedBy: user.displayName, changedAt: new Date() };
    const [r] = await this.db.insert(aiPrices).values({ id: 1, ...row }).onConflictDoUpdate({ target: aiPrices.id, set: row }).returning();
    this.saved = r!;
    return this.show();
  }
}

@Controller('api/v1/super/ai-prices')
export class PriceController {
  constructor(
    @Inject(PriceService) private readonly prices: PriceService,
    @Inject(SessionService) private readonly sessions: SessionService,
  ) {}
  @Get()
  async show(@Req() req: Request) {
    await this.sessions.require(req, ['super']);
    return this.prices.show();
  }
  @Put()
  async save(@Req() req: Request, @Body() body: unknown) {
    const user = await this.sessions.require(req, ['super']);
    return this.prices.save(user, parse(SaveAiPrices, body));
  }
}
