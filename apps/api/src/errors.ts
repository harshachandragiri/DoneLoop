import { randomUUID } from 'node:crypto';
import { Catch, HttpException, type ArgumentsHost, type ExceptionFilter } from '@nestjs/common';
import type { ErrorBody } from '@doneloop/shared';
import type { Request, Response } from 'express';
import type { ZodType } from 'zod';
import { SarvamError } from './sarvam/client.ts';

export class AppError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    readonly retryable = false,
  ) {
    super(message);
  }
}

const DEEPEST = 20;
/** PostgreSQL cannot store a null character or half an emoji. Nothing we accept is nested deeply, so that is refused before it can exhaust the stack. */
const unusable = (v: unknown, depth = 0): boolean => (typeof v === 'string' ? v.includes('\0') || !v.isWellFormed() : v !== null && typeof v === 'object' && (depth > DEEPEST || Object.values(v).some((x) => unusable(x, depth + 1))));
export function parse<T>(schema: ZodType<T>, value: unknown): T {
  if (unusable(value)) throw new AppError(400, 'VALIDATION_FAILED', 'That text has a character that cannot be saved. Type it again.');
  const r = schema.safeParse(value);
  if (r.success) return r.data;
  const issue = r.error.issues[0];
  throw new AppError(400, 'VALIDATION_FAILED', `${issue?.path.join('.') || 'Request'}: ${issue?.message ?? 'invalid'}`);
}

const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
export function correlationId(req: Request): string {
  const given = req.header('x-correlation-id');
  return given && UUID.test(given) ? given : randomUUID();
}

@Catch()
export class ErrorFilter implements ExceptionFilter {
  catch(err: unknown, host: ArgumentsHost) {
    const res = host.switchToHttp().getResponse<Response>();
    const id = String(res.getHeader('x-correlation-id') ?? randomUUID());
    let body: ErrorBody['error'] = { code: 'INTERNAL', message: 'Something went wrong on our side.', retryable: true, correlationId: id };
    let status = 500;
    if (err instanceof AppError) {
      status = err.status;
      body = { code: err.code, message: err.message, retryable: err.retryable, correlationId: id };
    } else if (err instanceof SarvamError) {
      const retryable = err.errorClass !== 'permission' && err.errorClass !== 'permanent';
      status = 503;
      body = { code: 'PROVIDER_UNAVAILABLE', message: retryable ? 'The AI service did not give a usable answer. Try again in a moment.' : `The AI service refused the request. ${err.message}.`, retryable, correlationId: id };
    } else if (err instanceof HttpException) {
      status = err.getStatus();
      body = { code: status === 404 ? 'NOT_FOUND' : 'REQUEST_REJECTED', message: err.message, retryable: false, correlationId: id };
    }
    if (status >= 500) {
      const e = err as Error;
      console.error(JSON.stringify({ level: 'error', correlationId: id, code: body.code, name: e?.name, cause: (e?.cause as { code?: string } | undefined)?.code, // Database errors put the learner's own values in the message, so only the code locations are kept.
        stack: e?.stack?.split('\n').filter((l) => /^\s+at /.test(l)).slice(0, 4) }));
    }
    res.status(status).json({ error: body });
  }
}
