import type { AiLimits, AiPrices, ChatLog, CheckReview, Citation, Gap, InstituteKind, Preferences, Role, Turn } from '@doneloop/shared';
import { sql } from 'drizzle-orm';
import { boolean, check, customType, date, foreignKey, index, doublePrecision, integer, jsonb, pgTable, text, timestamp, unique, uniqueIndex, uuid, vector } from 'drizzle-orm/pg-core';

const id = () => uuid('id').primaryKey().defaultRandom();
const createdAt = () => timestamp('created_at', { withTimezone: true }).notNull().defaultNow();

/** A school, college or training centre. It is the tenant: everything its people share carries its id. */
export const institutes = pgTable(
  'institutes',
  {
    id: id(),
    name: text('name').notNull(),
    kind: text('kind').$type<InstituteKind>().notNull(),
    city: text('city').notNull(),
    /** Made-up data, always labelled as such. */
    sample: boolean('sample').notNull().default(false),
    /** A demo teacher's own throwaway copy. Nobody can join it, and it is in no list. */
    visitor: boolean('visitor').notNull().default(false),
    paused: boolean('paused').notNull().default(false),
    /** What this institute pays on top of the AI cost, in percent. */
    margin: doublePrecision('margin').notNull().default(0),
    /** The most AI cost its people may cause in a calendar month, in rupees. Null is no limit of its own. */
    aiLimit: doublePrecision('ai_limit'),
    /** Lets someone who already has an account join by themselves. */
    joinToken: text('join_token').notNull().unique(),
    createdAt: createdAt(),
  },
  (t) => [uniqueIndex('institutes_name_city').on(sql`lower(${t.name})`, sql`lower(${t.city})`).where(sql`not ${t.visitor}`)],
);

/** The people an institute teaches together. A school calls it a class, a training institute a batch: see WORDS in the shared package. */
export const groups = pgTable(
  'groups',
  {
    id: id(),
    instituteId: uuid('institute_id').notNull().references(() => institutes.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    createdAt: createdAt(),
  },
  (t) => [unique('groups_owner').on(t.instituteId, t.id), uniqueIndex('groups_name').on(t.instituteId, sql`lower(${t.name})`)],
);

export const users = pgTable(
  'users',
  {
    id: id(),
    displayName: text('display_name').notNull(),
    /** A made-up learner. Never sent reminders. */
    sample: boolean('sample').notNull().default(false),
    /** Both are empty for a sample learner. */
    email: text('email').unique(),
    passwordHash: text('password_hash'),
    role: text('role').$type<Role>().notNull().default('learner'),
    /** Empty for someone who learns on their own, and for a super admin. */
    instituteId: uuid('institute_id').references(() => institutes.id),
    /** The one group a student is in. Empty until an admin chooses it. */
    groupId: uuid('group_id'),
    /** Made by the institute, which may then give it a new password. Someone's own account never is. */
    managed: boolean('managed').notNull().default(false),
    mustChangePassword: boolean('must_change_password').notNull().default(false),
    lastActiveAt: timestamp('last_active_at', { withTimezone: true }),
    /** Folder names for documents. Kept here so that an empty folder can exist. */
    folders: text('folders').array().notNull().default([]),
    preferences: jsonb('preferences').$type<Partial<Preferences>>().notNull().default({}),
    createdAt: createdAt(),
  },
  (t) => [
    index('users_institute').on(t.instituteId, t.role),
    // Both ids together, so nobody can be in a group of another institute.
    foreignKey({ name: 'users_group_fk', columns: [t.instituteId, t.groupId], foreignColumns: [groups.instituteId, groups.id] }),
    check('users_group_role', sql`${t.groupId} is null or (${t.instituteId} is not null and ${t.role} = 'learner')`),
    check('users_role', sql`${t.role} in ('learner', 'admin', 'super')`),
    check('users_role_institute', sql`(${t.role} <> 'admin' or ${t.instituteId} is not null) and (${t.role} <> 'super' or ${t.instituteId} is null) and (not ${t.managed} or ${t.instituteId} is not null)`),
  ],
);

/** What admins and super admins did, for each institute. Added to, never changed. */
export const activity = pgTable(
  'activity',
  {
    id: id(),
    instituteId: uuid('institute_id').notNull().references(() => institutes.id, { onDelete: 'cascade' }),
    actorId: uuid('actor_id').references(() => users.id, { onDelete: 'set null' }),
    /** Kept as it was then, so the line still makes sense after the person is gone. */
    actor: text('actor').notNull(),
    action: text('action').notNull(),
    about: text('about').notNull().default(''),
    createdAt: createdAt(),
  },
  (t) => [index('activity_institute').on(t.instituteId, t.createdAt)],
);

/** What a teacher sets for the class. A student who starts one gets an ordinary plan made from it. */
export const courses = pgTable(
  'courses',
  {
    id: id(),
    instituteId: uuid('institute_id').notNull().references(() => institutes.id, { onDelete: 'cascade' }),
    teacherId: uuid('teacher_id').references(() => users.id, { onDelete: 'set null' }),
    /** Empty means that it is for everyone in the institute. */
    groupId: uuid('group_id'),
    title: text('title').notNull(),
    dueOn: date('due_on').notNull(),
    passMark: integer('pass_mark').notNull().default(70),
    status: text('status').$type<'draft' | 'published'>().notNull().default('draft'),
    createdAt: createdAt(),
  },
  (t) => [unique('courses_owner').on(t.instituteId, t.id), foreignKey({ name: 'courses_group_fk', columns: [t.instituteId, t.groupId], foreignColumns: [groups.instituteId, groups.id] })],
);
export const courseTopics = pgTable(
  'course_topics',
  {
    id: id(),
    instituteId: uuid('institute_id').notNull(),
    courseId: uuid('course_id').notNull(),
    position: integer('position').notNull(),
    title: text('title').notNull(),
    objective: text('objective').notNull(),
    minutes: integer('minutes').notNull(),
    requires: integer('requires').array().notNull(),
  },
  (t) => [
    unique('course_topics_owner').on(t.instituteId, t.id),
    unique('course_topics_place').on(t.courseId, t.position),
    foreignKey({ name: 'course_topics_course_fk', columns: [t.instituteId, t.courseId], foreignColumns: [courses.instituteId, courses.id] }).onDelete('cascade'),
  ],
);
/** Written once for the whole class, so the results of two students can be compared. */
export const courseConcepts = pgTable(
  'course_concepts',
  {
    id: id(),
    instituteId: uuid('institute_id').notNull(),
    courseTopicId: uuid('course_topic_id').notNull(),
    position: integer('position').notNull(),
    name: text('name').notNull(),
    idea: text('idea').notNull(),
    requires: uuid('requires').array().notNull(),
  },
  (t) => [
    unique('course_concepts_place').on(t.courseTopicId, t.position),
    foreignKey({ name: 'course_concepts_topic_fk', columns: [t.instituteId, t.courseTopicId], foreignColumns: [courseTopics.instituteId, courseTopics.id] }).onDelete('cascade'),
  ],
);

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
    stepId: uuid('step_id'),
    capability: text('capability').notNull(),
    model: text('model').notNull(),
    attempt: integer('attempt').notNull(),
    status: text('status').notNull(),
    errorClass: text('error_class'),
    inputTokens: integer('input_tokens'),
    outputTokens: integer('output_tokens'),
    latencyMs: integer('latency_ms').notNull(),
    costInr: doublePrecision('cost_inr').notNull().default(0),
    /** Which request this was, such as "syllabus". */
    name: text('name'),
    /** A short fingerprint of the instructions, so results of two versions can be told apart. */
    prompt: text('prompt'),
    /** The start of what was asked and answered. Kept only for requests that cannot give away a check. */
    input: text('input'),
    output: text('output'),
    createdAt: createdAt(),
  },
  (t) => [index('model_calls_user_created').on(t.userId, t.createdAt), index('model_calls_run').on(t.runId)],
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
    /** What started it, such as the question asked. */
    about: text('about'),
    /** A failure the learner added on purpose, to watch the recovery. */
    fault: text('fault').$type<'outage' | 'nonsense' | 'search'>(),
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
    /** The step this one happened inside. */
    parentId: uuid('parent_id'),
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
    passMark: integer('pass_mark').notNull().default(70),
    /** The course this plan was made from, if there was one. */
    courseId: uuid('course_id').references(() => courses.id, { onDelete: 'set null' }),
    status: text('status').$type<'draft' | 'active' | 'archived'>().notNull().default('draft'),
    createdAt: createdAt(),
  },
  (t) => [unique('goals_owner').on(t.userId, t.id), index('goals_course').on(t.courseId), uniqueIndex('goals_one_current').on(t.userId).where(sql`status <> 'archived'`)],
);
export const topics = pgTable(
  'topics',
  {
    id: id(),
    userId: uuid('user_id').notNull(),
    goalId: uuid('goal_id').notNull(),
    courseTopicId: uuid('course_topic_id').references(() => courseTopics.id, { onDelete: 'set null' }),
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
    /** Set for a file that was only attached to a chat. It is removed at this time, unless the learner keeps it. */
    keepUntil: timestamp('keep_until', { withTimezone: true }),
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

export interface KeyedQuestion {
  about: string;
  question: string;
  options: string[];
  correct: number;
  why: string;
  citation: Citation | null;
  /** Missing on questions written before concepts existed. */
  conceptId?: string;
}
/** One attempt at proving a topic: a quiz, then explaining it back. The answer key stays on the server until it is finished. */
export const checks = pgTable(
  'checks',
  {
    id: id(),
    userId: uuid('user_id').notNull(),
    topicId: uuid('topic_id').notNull(),
    status: text('status').$type<'quiz' | 'talk' | 'finished'>().notNull().default('quiz'),
    /** Copied when the check starts, so changing the pass mark never rewrites a result. */
    passMark: integer('pass_mark').notNull(),
    questions: jsonb('questions').$type<KeyedQuestion[]>().notNull(),
    points: jsonb('points').$type<string[]>().notNull(),
    /** The concept behind each point, in the same order. Empty when there are none. */
    conceptIds: jsonb('concept_ids').$type<string[]>().notNull().default([]),
    answers: jsonb('answers').$type<{ choice: number; sure: 1 | 2 | 3 }[]>(),
    turns: jsonb('turns').$type<(Turn & { /** The idea an interview question was about. Never sent to the learner. */ idea?: number })[]>().notNull().default([]),
    /** The student's deliberate mistake. It stays secret until the check is finished. */
    twist: jsonb('twist').$type<{ point: number; wrong: string; right: string }>(),
    /** The real situation asked about last. */
    scene: jsonb('scene').$type<{ situation: string; draw: string | null }>(),
    results: jsonb('results').$type<Omit<CheckReview, 'questions'>>(),
    /** Lets one other person open the review page. Present only while a review is asked for. */
    reviewToken: text('review_token').unique(),
    reviewer: jsonb('reviewer').$type<{ id: string; name: string; on: string; note: string; aiScore: number; before: Omit<CheckReview, 'questions'> }>(),
    gaps: jsonb('gaps').$type<Gap[]>().notNull().default([]),
    quizScore: integer('quiz_score'),
    talkScore: integer('talk_score'),
    score: integer('score'),
    passed: boolean('passed'),
    finishedOn: date('finished_on'),
    createdAt: createdAt(),
  },
  (t) => [
    index('checks_user_topic').on(t.userId, t.topicId),
    uniqueIndex('checks_one_open').on(t.topicId).where(sql`status <> 'finished'`),
    foreignKey({ name: 'checks_topic_fk', columns: [t.userId, t.topicId], foreignColumns: [topics.userId, topics.id] }).onDelete('cascade'),
  ],
);

/** What must be understood in a topic, and what each part rests on. */
export const concepts = pgTable(
  'concepts',
  {
    id: id(),
    userId: uuid('user_id').notNull(),
    topicId: uuid('topic_id').notNull(),
    courseConceptId: uuid('course_concept_id').references(() => courseConcepts.id, { onDelete: 'set null' }),
    position: integer('position').notNull(),
    name: text('name').notNull(),
    idea: text('idea').notNull(),
    requires: uuid('requires').array().notNull(),
  },
  (t) => [
    unique('concepts_owner').on(t.userId, t.id),
    unique('concepts_place').on(t.topicId, t.position),
    foreignKey({ name: 'concepts_topic_fk', columns: [t.userId, t.topicId], foreignColumns: [topics.userId, topics.id] }).onDelete('cascade'),
  ],
);
/** One row each time a concept is tested. Rows are added and never changed, so progress can be compared over time. */
export const evidence = pgTable(
  'evidence',
  {
    id: id(),
    userId: uuid('user_id').notNull(),
    conceptId: uuid('concept_id').notNull(),
    attemptId: uuid('attempt_id').notNull(),
    source: text('source').$type<'quiz' | 'teach' | 'practice' | 'recall'>().notNull(),
    result: text('result').$type<'shown' | 'partly' | 'missing' | 'wrong'>().notNull(),
    /** The learner's own words. */
    quote: text('quote'),
    misconception: text('misconception'),
    day: date('day').notNull(),
    createdAt: createdAt(),
  },
  (t) => [
    index('evidence_concept').on(t.userId, t.conceptId, t.createdAt),
    foreignKey({ name: 'evidence_concept_fk', columns: [t.userId, t.conceptId], foreignColumns: [concepts.userId, concepts.id] }).onDelete('cascade'),
  ],
);

export const tests = pgTable(
  'tests',
  {
    id: id(),
    userId: uuid('user_id').notNull(),
    goalId: uuid('goal_id').notNull(),
    status: text('status').$type<'open' | 'finished'>().notNull().default('open'),
    topicIds: uuid('topic_ids').array().notNull(),
    leftOut: uuid('left_out').array().notNull(),
    recall: boolean('recall').notNull().default(false),
    questions: jsonb('questions').$type<(KeyedQuestion & { topicId: string })[]>().notNull(),
    answers: jsonb('answers').$type<{ choice: number; sure: 1 | 2 | 3 }[]>(),
    score: integer('score'),
    finishedOn: date('finished_on'),
    createdAt: createdAt(),
  },
  (t) => [
    uniqueIndex('tests_one_open').on(t.goalId, t.recall).where(sql`status = 'open'`),
    foreignKey({ name: 'tests_goal_fk', columns: [t.userId, t.goalId], foreignColumns: [goals.userId, goals.id] }).onDelete('cascade'),
  ],
);

/** One chat for each topic, and general ones without a topic. A chat outlives its topic, so the link is not enforced. */
export const chats = pgTable(
  'chats',
  {
    id: id(),
    userId: owner(),
    topicId: uuid('topic_id'),
    title: text('title').notNull(),
    createdAt: createdAt(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    unique('chats_owner').on(t.userId, t.id),
    unique('chats_topic').on(t.userId, t.topicId),
    index('chats_user_updated').on(t.userId, t.updatedAt),
  ],
);
export const chatMessages = pgTable(
  'chat_messages',
  {
    id: id(),
    seq: integer('seq').generatedAlwaysAsIdentity().notNull(),
    userId: uuid('user_id').notNull(),
    chatId: uuid('chat_id').notNull(),
    from: text('from').$type<'you' | 'assistant'>().notNull(),
    text: text('text').notNull(),
    basis: jsonb('basis').$type<ChatLog['messages'][number]['basis']>(),
    /** Names of the documents this was asked about. */
    files: jsonb('files').$type<string[]>(),
    createdAt: createdAt(),
  },
  (t) => [
    index('chat_messages_chat').on(t.chatId, t.seq),
    foreignKey({ name: 'chat_messages_chat_fk', columns: [t.userId, t.chatId], foreignColumns: [chats.userId, chats.id] }).onDelete('cascade'),
  ],
);

/** A question the assistant asked back. The rest of its work waits here until it is answered. */
export const assistantWaits = pgTable('assistant_waits', {
  id: uuid('id').primaryKey(),
  userId: uuid('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
  state: jsonb('state').$type<{ choices: string[]; checkpoint: Record<string, unknown[]>; writes: Record<string, Record<string, unknown[]>> }>().notNull(),
  createdAt: createdAt(),
}, (t) => [index('assistant_waits_user').on(t.userId)]);

export const reminders = pgTable('reminders', {
  userId: uuid('user_id').primaryKey().references(() => users.id, { onDelete: 'cascade' }),
  time: text('time').notNull(),
  timezone: text('timezone').notNull(),
  weekly: boolean('weekly').notNull().default(true),
  /** Lets a link in a message stop reminders without signing in. */
  stopToken: text('stop_token').notNull().unique(),
});
export const contacts = pgTable(
  'contacts',
  {
    id: id(),
    userId: owner(),
    channel: text('channel').$type<'email' | 'whatsapp'>().notNull(),
    address: text('address').notNull(),
    verified: boolean('verified').notNull().default(false),
    on: boolean('on').notNull().default(false),
    codeHash: text('code_hash'),
    codeSentAt: timestamp('code_sent_at', { withTimezone: true }),
    codeTries: integer('code_tries').notNull().default(0),
    codesSent: integer('codes_sent').notNull().default(0),
  },
  (t) => [unique('contacts_user_channel').on(t.userId, t.channel)],
);
/** One row per person, channel and day. The row is claimed before sending, so nothing is sent twice. */
export const deliveries = pgTable(
  'deliveries',
  {
    id: id(),
    userId: owner(),
    channel: text('channel').$type<'email' | 'whatsapp'>().notNull(),
    day: date('day').notNull(),
    status: text('status').$type<'sending' | 'sent' | 'failed'>().notNull().default('sending'),
    error: text('error'),
    createdAt: createdAt(),
  },
  (t) => [unique('deliveries_once').on(t.userId, t.channel, t.day)],
);
/** One row, made when a super admin first changes what AI costs or how much may be spent. */
export const aiPrices = pgTable('ai_prices', {
  id: integer('id').primaryKey(),
  prices: jsonb('prices').$type<AiPrices>().notNull(),
  limits: jsonb('limits').$type<AiLimits>().notNull(),
  changedBy: text('changed_by').notNull(),
  changedAt: timestamp('changed_at', { withTimezone: true }).notNull(),
});
