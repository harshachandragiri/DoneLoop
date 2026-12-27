import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { z } from 'zod';

export const ROOT = fileURLToPath(new URL('../../../', import.meta.url));

const blank = (v: unknown) => (v === '' ? undefined : v);
const Env = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  API_PORT: z.preprocess(blank, z.coerce.number().int().default(53000)),
  WEB_ORIGIN: z.preprocess(blank, z.url().default('http://localhost:55173')),
  DATABASE_URL: z.preprocess(blank, z.string().optional()),
  /** Where the embedded database is kept, when it is not the usual folder. */
  DATA_DIR: z.preprocess(blank, z.string().optional()),
  SARVAM_API_KEY: z.preprocess(blank, z.string().optional()),
  SARVAM_BASE_URL: z.preprocess(blank, z.url().default('https://api.sarvam.ai')),
  /** Rupees. AI features stop when the calls recorded in this database reach it. */
  SARVAM_BUDGET_INR: z.preprocess(blank, z.coerce.number().positive().default(600)),
  SARVAM_CHAT_MODEL: z.preprocess(blank, z.string().default('sarvam-105b')),
  SARVAM_EMBEDDING_MODEL: z.preprocess(blank, z.string().default('embeddinggemma-2')),
  SARVAM_STT_MODEL: z.preprocess(blank, z.string().default('saaras:v4')),
  SARVAM_DICTATE_MODEL: z.preprocess(blank, z.string().default('dictate-v1')),
  SARVAM_TTS_MODEL: z.preprocess(blank, z.string().default('bulbul:v4-flash')),
  SARVAM_DECISION_MODEL: z.preprocess(blank, z.string().default('sarvam-prism')),
  SARVAM_IMAGE_MODEL: z.preprocess(blank, z.string().default('gemma4')),
  SARVAM_TRANSLATE_MODEL: z.preprocess(blank, z.string().default('mayura:v1')),
  SARVAM_TTS_SPEAKER: z.preprocess(blank, z.string().optional()),
  /** When set, the sample learners also exist as accounts that sign in with this password. */
  DEMO_PASSWORD: z.preprocess(blank, z.string().min(10).optional()),
  /** Reminders. A channel stays off until its values are set. */
  SMTP_URL: z.preprocess(blank, z.string().optional()),
  MAIL_FROM: z.preprocess(blank, z.string().optional()),
  TWILIO_ACCOUNT_SID: z.preprocess(blank, z.string().optional()),
  TWILIO_AUTH_TOKEN: z.preprocess(blank, z.string().optional()),
  TWILIO_WHATSAPP_FROM: z.preprocess(blank, z.string().optional()),
  /** An approved template with {{1}}. Needed to write first, more than 24 hours after the learner's last message. */
  TWILIO_CONTENT_SID: z.preprocess(blank, z.string().optional()),
});
export type Config = z.infer<typeof Env>;
export const CONFIG = Symbol('CONFIG');

export function loadConfig(): Config {
  const file = `${ROOT}.env`;
  if (process.env.NODE_ENV !== 'test' && existsSync(file)) process.loadEnvFile(file);
  // Hosts such as Render choose the port and the public address themselves.
  const { PORT, RENDER_EXTERNAL_URL } = process.env;
  const parsed = Env.safeParse({ ...process.env, API_PORT: process.env.API_PORT || PORT, WEB_ORIGIN: process.env.WEB_ORIGIN || RENDER_EXTERNAL_URL });
  if (!parsed.success) {
    // Names only: a value could be a secret.
    const names = parsed.error.issues.map((i) => i.path.join('.')).join(', ');
    throw new Error(`Invalid configuration: ${names}`);
  }
  if (parsed.data.NODE_ENV === 'production' && !parsed.data.DATABASE_URL) {
    throw new Error('Invalid configuration: DATABASE_URL is required in production');
  }
  return parsed.data;
}
