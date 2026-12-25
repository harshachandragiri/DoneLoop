import { sql } from 'drizzle-orm';
import { boolean, customType, date, foreignKey, index, doublePrecision, integer, jsonb, pgTable, text, timestamp, unique, uniqueIndex, uuid, vector } from 'drizzle-orm/pg-core';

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
    runId: uuid('run_id'),
    capability: text('capability').notNull(),
    model: text('model').notNull(),
    attempt: integer('attempt').notNull(),
    status: text('status').notNull(),
    errorClass: text('error_class'),
    inputTokens: integer('input_tokens'),
    outputTokens: integer('output_tokens'),
    latencyMs: integer('latency_ms').notNull(),
    costInr: doublePrecision('cost_inr').notNull().default(0),
    createdAt: createdAt(),
  },
  (t) => [index('model_calls_user_created').on(t.userId, t.createdAt)],
);

const bytea = customType<{ data: Buffer; driverData: Uint8Array }>({
  dataType: () => 'bytea',
  toDriver: (v) => v,
  fromDriver: (v) => Buffer.from(v),
});
const owner = () => uuid('user_id').notNull().references(() => users.id, { onDelete: 'cascade' });

/** Execution history. The Control Tower reads only this, never simulated activity. */
export const runs = pgTable(
  'runs',
  {
    id: id(),
    userId: owner(),
    kind: text('kind').notNull(),
    status: text('status').$type<'running' | 'succeeded' | 'failed'>().notNull(),
    error: text('error'),
    startedAt: timestamp('started_at', { withTimezone: true }).notNull().defaultNow(),
    finishedAt: timestamp('finished_at', { withTimezone: true }),
  },
  (t) => [index('runs_user_started').on(t.userId, t.startedAt)],
);
export const runSteps = pgTable(
  'run_steps',
  {
    id: id(),
    runId: uuid('run_id').notNull().references(() => runs.id, { onDelete: 'cascade' }),
    seq: integer('seq').notNull(),
    name: text('name').notNull(),
    status: text('status').$type<'running' | 'succeeded' | 'failed'>().notNull(),
    errorClass: text('error_class'),
    detail: text('detail'),
    startedAt: timestamp('started_at', { withTimezone: true }).notNull().defaultNow(),
    finishedAt: timestamp('finished_at', { withTimezone: true }),
  },
  (t) => [unique('run_steps_run_seq').on(t.runId, t.seq)],
);

export const goals = pgTable(
  'goals',
  {
    id: id(),
    userId: owner(),
    title: text('title').notNull(),
    background: text('background').notNull(),
    dailyMinutes: integer('daily_minutes').notNull(),
    studyDays: integer('study_days').array().notNull(),
    deadline: date('deadline').notNull(),
    timezone: text('timezone').notNull(),
    status: text('status').$type<'draft' | 'active' | 'archived'>().notNull().default('draft'),
    createdAt: createdAt(),
  },
  (t) => [unique('goals_owner').on(t.userId, t.id), uniqueIndex('goals_one_current').on(t.userId).where(sql`status <> 'archived'`)],
);
export const topics = pgTable(
  'topics',
  {
    id: id(),
    userId: uuid('user_id').notNull(),
    goalId: uuid('goal_id').notNull(),
    position: integer('position').notNull(),
    title: text('title').notNull(),
    objective: text('objective').notNull(),
    minutes: integer('minutes').notNull(),
    requires: integer('requires').array().notNull(),
  },
  (t) => [
    unique('topics_owner').on(t.userId, t.id),
    index('topics_goal').on(t.goalId, t.position),
    foreignKey({ name: 'topics_goal_fk', columns: [t.userId, t.goalId], foreignColumns: [goals.userId, goals.id] }).onDelete('cascade'),
  ],
);
export const schedules = pgTable(
  'schedules',
  {
    id: id(),
    userId: uuid('user_id').notNull(),
    goalId: uuid('goal_id').notNull(),
    version: integer('version').notNull(),
    status: text('status').$type<'active' | 'superseded'>().notNull(),
    reason: text('reason').notNull(),
    createdAt: createdAt(),
  },
  (t) => [
    unique('schedules_owner').on(t.userId, t.id),
    uniqueIndex('schedules_one_active').on(t.goalId).where(sql`status = 'active'`),
    foreignKey({ name: 'schedules_goal_fk', columns: [t.userId, t.goalId], foreignColumns: [goals.userId, goals.id] }).onDelete('cascade'),
  ],
);
export const studySessions = pgTable(
  'study_sessions',
  {
    id: id(),
    userId: uuid('user_id').notNull(),
    scheduleId: uuid('schedule_id').notNull(),
    topicId: uuid('topic_id').notNull(),
    ordinal: integer('ordinal').notNull(),
    kind: text('kind').$type<'learn' | 'revise'>().notNull(),
    day: date('day').notNull(),
    minutes: integer('minutes').notNull(),
    done: boolean('done').notNull().default(false),
    /** The learner's own date when it was ticked, for honest daily progress. */
    doneOn: date('done_on'),
  },
  (t) => [
    index('study_sessions_day').on(t.userId, t.day),
    foreignKey({ name: 'study_sessions_schedule_fk', columns: [t.userId, t.scheduleId], foreignColumns: [schedules.userId, schedules.id] }).onDelete('cascade'),
    foreignKey({ name: 'study_sessions_topic_fk', columns: [t.userId, t.topicId], foreignColumns: [topics.userId, topics.id] }).onDelete('cascade'),
  ],
);

export const documents = pgTable(
  'documents',
  {
    id: id(),
    userId: owner(),
    name: text('name').notNull(),
    mimeType: text('mime_type').notNull(),
    language: text('language').notNull(),
    sizeBytes: integer('size_bytes').notNull(),
    sha256: text('sha256').notNull(),
    content: bytea('content').notNull(),
    pageCount: integer('page_count'),
    status: text('status').$type<'queued' | 'reading' | 'indexing' | 'ready' | 'failed'>().notNull().default('queued'),
    error: text('error'),
    warning: text('warning'),
    folder: text('folder').notNull().default(''),
    preview: text('preview'),
    createdAt: createdAt(),
  },
  (t) => [unique('documents_owner').on(t.userId, t.id), unique('documents_user_sha').on(t.userId, t.sha256)],
);
export const documentPages = pgTable(
  'document_pages',
  {
    id: id(),
    userId: uuid('user_id').notNull(),
    documentId: uuid('document_id').notNull(),
    page: integer('page').notNull(),
    blocks: jsonb('blocks').$type<{ kind: string; text: string }[]>().notNull(),
  },
  (t) => [
    unique('document_pages_page').on(t.documentId, t.page),
    foreignKey({ name: 'document_pages_document_fk', columns: [t.userId, t.documentId], foreignColumns: [documents.userId, documents.id] }).onDelete('cascade'),
  ],
);
export const chunks = pgTable(
  'chunks',
  {
    id: id(),
    userId: uuid('user_id').notNull(),
    documentId: uuid('document_id').notNull(),
    page: integer('page').notNull(),
    section: text('section').notNull(),
    content: text('content').notNull(),
    embedding: vector('embedding', { dimensions: 768 }).notNull(),
  },
  (t) => [
    index('chunks_user_document').on(t.userId, t.documentId),
    index('chunks_text').using('gin', sql`to_tsvector('simple', ${t.content})`),
    foreignKey({ name: 'chunks_document_fk', columns: [t.userId, t.documentId], foreignColumns: [documents.userId, documents.id] }).onDelete('cascade'),
  ],
);
export const answers = pgTable(
  'answers',
  {
    id: id(),
    userId: owner(),
    question: text('question').notNull(),
    grounding: text('grounding').$type<'grounded' | 'partial' | 'not_found'>().notNull(),
    parts: jsonb('parts').$type<{ text: string; citation: { documentId: string; documentName: string; page: number; quote: string } }[]>().notNull(),
    createdAt: createdAt(),
  },
  (t) => [index('answers_user_created').on(t.userId, t.createdAt)],
);
