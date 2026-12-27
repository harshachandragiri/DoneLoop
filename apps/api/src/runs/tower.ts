import { Body, Controller, Delete, Get, HttpCode, Inject, Param, ParseUUIDPipe, Post, Req } from '@nestjs/common';
import { BreakNext } from '@doneloop/shared';
import type { Request } from 'express';
import { parse } from '../errors.ts';
import { ANYONE, SessionService } from '../session/session.ts';
import { RunService } from './runs.ts';

/** Each learner sees only their own runs. */
@Controller('api/v1/runs')
export class RunController {
  constructor(
    @Inject(RunService) private readonly runs: RunService,
    @Inject(SessionService) private readonly sessions: SessionService,
  ) {}
  @Get()
  async list(@Req() req: Request) {
    return { items: await this.runs.list((await this.sessions.require(req, ANYONE)).id) };
  }
  @Get('costs')
  async costs(@Req() req: Request) {
    return { items: await this.runs.costs((await this.sessions.require(req, ANYONE)).id) };
  }
  @Get('live')
  async live(@Req() req: Request) {
    return { run: await this.runs.live((await this.sessions.require(req, ANYONE)).id) };
  }
  @Post('fault')
  @HttpCode(200)
  async arm(@Req() req: Request, @Body() body: unknown) {
    this.runs.break((await this.sessions.require(req, ANYONE)).id, parse(BreakNext, body).fault);
    return {};
  }
  @Delete('fault')
  async disarm(@Req() req: Request) {
    this.runs.disarm((await this.sessions.require(req, ANYONE)).id);
    return {};
  }
  @Get(':id')
  async one(@Req() req: Request, @Param('id', ParseUUIDPipe) id: string) {
    return this.runs.one((await this.sessions.require(req, ANYONE)).id, id);
  }
}
