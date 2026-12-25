import { z } from 'zod';

export const ErrorBody = z.object({
  error: z.object({
    code: z.string(),
    message: z.string(),
    retryable: z.boolean(),
    correlationId: z.string(),
  }),
});
export type ErrorBody = z.infer<typeof ErrorBody>;

export const Me = z.object({ id: z.string(), displayName: z.string(), createdAt: z.string() });
export type Me = z.infer<typeof Me>;

export const UpdateMe = z.strictObject({ displayName: z.string().trim().min(1).max(60) });
export type UpdateMe = z.infer<typeof UpdateMe>;

export const SarvamStatus = z.object({
  configured: z.boolean(),
  models: z.object({ chat: z.string(), embedding: z.string(), stt: z.string(), tts: z.string() }),
  lastCheck: z
    .object({ ok: z.boolean(), at: z.string(), latencyMs: z.number(), detail: z.string() })
    .nullable(),
});
export type SarvamStatus = z.infer<typeof SarvamStatus>;
