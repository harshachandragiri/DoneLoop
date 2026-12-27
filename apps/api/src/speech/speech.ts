import { Body, Controller, HttpCode, Inject, Injectable, Post, Req } from '@nestjs/common';
import { Say } from '@doneloop/shared';
import type { Request } from 'express';
import { AppError, parse } from '../errors.ts';
import { GoalService } from '../goals/goals.ts';
import { RunService } from '../runs/runs.ts';
import { SarvamService } from '../sarvam/sarvam.ts';
import { ANYONE, SessionService } from '../session/session.ts';

const RATE = 16_000;
export const MAX_AUDIO = 1_000_000;
/** Length in seconds of a 16 kHz mono 16-bit WAV, the only thing our recorder sends. Null for anything else. */
export function wavSeconds(b: Buffer): number | null {
  if (b.length < 44 || b.toString('latin1', 0, 4) !== 'RIFF' || b.toString('latin1', 8, 16) !== 'WAVEfmt ') return null;
  if (b.readUInt16LE(20) !== 1 || b.readUInt16LE(22) !== 1 || b.readUInt32LE(24) !== RATE || b.readUInt16LE(34) !== 16) return null;
  return (b.length - 44) / (RATE * 2);
}

@Injectable()
export class SpeechService {
  constructor(
    @Inject(GoalService) private readonly goals: GoalService,
    @Inject(RunService) private readonly runs: RunService,
    @Inject(SarvamService) private readonly sarvam: SarvamService,
  ) {}

  /** With `note`, the words come back as clean written text instead of exactly as spoken. */
  async listen(userId: string, wav: unknown, note = false) {
    const seconds = Buffer.isBuffer(wav) ? wavSeconds(wav) : null;
    if (seconds === null || seconds < 0.3) throw new AppError(400, 'VALIDATION_FAILED', 'That recording is empty or not in a format we can hear.');
    if (seconds > 30) throw new AppError(400, 'VALIDATION_FAILED', 'Send at most 30 seconds at a time.');
    await this.runs.guard(userId);
    // Topic names are hints, so technical words are heard correctly. The audio is not stored.
    const terms = (await this.goals.current(userId))?.topics.map((t) => t.title) ?? [];
    const { client } = this.sarvam;
    return this.runs.run(userId, note ? 'Dictate a note' : 'Listen', (ctx) => ctx.step(note ? 'Turn speech into clean text' : 'Turn speech into text', () => (note ? client.dictate(wav as Buffer, seconds, terms, { onCall: ctx.onCall }) : client.transcribe(wav as Buffer, seconds, terms, { onCall: ctx.onCall })), () => `${Math.round(seconds)} seconds`));
  }

  async say(userId: string, { text, language }: Say) {
    await this.runs.guard(userId);
    const audio = await this.runs.run(userId, 'Speak', (ctx) => ctx.step('Turn text into speech', () => this.sarvam.client.speak(text, language, { onCall: ctx.onCall, timeoutMs: 20_000 })));
    return { audio, mime: 'audio/mpeg' };
  }
}

@Controller('api/v1/speech')
export class SpeechController {
  constructor(
    @Inject(SpeechService) private readonly speech: SpeechService,
    @Inject(SessionService) private readonly sessions: SessionService,
  ) {}
  @Post('listen')
  @HttpCode(200)
  async listen(@Req() req: Request, @Body() body: unknown) {
    return this.speech.listen((await this.sessions.require(req, ANYONE)).id, body);
  }
  @Post('dictate')
  @HttpCode(200)
  async dictate(@Req() req: Request, @Body() body: unknown) {
    return this.speech.listen((await this.sessions.require(req, ANYONE)).id, body, true);
  }
  @Post('say')
  @HttpCode(200)
  async say(@Req() req: Request, @Body() body: unknown) {
    return this.speech.say((await this.sessions.require(req, ANYONE)).id, parse(Say, body));
  }
}
