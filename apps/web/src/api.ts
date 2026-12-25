import { ErrorBody, Me, SarvamStatus, type UpdateMe } from '@doneloop/shared';
import type { ZodType } from 'zod';

export class ApiError extends Error {
  constructor(
    message: string,
    readonly code: string,
    readonly retryable: boolean,
    readonly correlationId?: string,
  ) {
    super(message);
  }
}

async function call<T>(schema: ZodType<T>, method: string, path: string, body?: unknown): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`/api/v1${path}`, {
      method,
      headers: body === undefined ? {} : { 'content-type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch {
    throw new ApiError('Cannot reach DoneLoop. Check your connection and try again.', 'OFFLINE', true);
  }
  const data: unknown = await res.json().catch(() => null);
  if (!res.ok) {
    const e = ErrorBody.safeParse(data);
    if (e.success) throw new ApiError(e.data.error.message, e.data.error.code, e.data.error.retryable, e.data.error.correlationId);
    throw new ApiError('The DoneLoop server is not responding. Try again shortly.', 'UNAVAILABLE', true);
  }
  return schema.parse(data);
}

export const api = {
  me: () => call(Me, 'GET', '/me'),
  updateMe: (body: UpdateMe) => call(Me, 'PATCH', '/me', body),
  sarvam: () => call(SarvamStatus, 'GET', '/integrations/sarvam'),
  checkSarvam: () => call(SarvamStatus, 'POST', '/integrations/sarvam/check'),
};
