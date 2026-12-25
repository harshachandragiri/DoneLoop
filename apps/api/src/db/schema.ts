import { index, integer, pgTable, text, timestamp, uuid } from 'drizzle-orm/pg-core';

const id = () => uuid('id').primaryKey().defaultRandom();
const createdAt = () => timestamp('created_at', { withTimezone: true }).notNull().defaultNow();

export const users = pgTable('users', {
  id: id(),
  displayName: text('display_name').notNull(),
  createdAt: createdAt(),
});

export const authSessions = pgTable('auth_sessions', {
  id: id(),
  userId: uuid('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
  tokenHash: text('token_hash').notNull().unique(),
  expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
  createdAt: createdAt(),
});

/** One row per attempt at a provider call. Numbers and versions only, never prompt text. */
export const modelCalls = pgTable(
  'model_calls',
  {
    id: id(),
    userId: uuid('user_id').references(() => users.id, { onDelete: 'cascade' }),
    capability: text('capability').notNull(),
    model: text('model').notNull(),
    attempt: integer('attempt').notNull(),
    status: text('status').notNull(),
    errorClass: text('error_class'),
    inputTokens: integer('input_tokens'),
    outputTokens: integer('output_tokens'),
    latencyMs: integer('latency_ms').notNull(),
    createdAt: createdAt(),
  },
  (t) => [index('model_calls_user_created').on(t.userId, t.createdAt)],
);
