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

const Day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use a date like 2026-12-30');
const DailyMinutes = z.number().int().min(60, 'At least 1 hour').max(480, 'At most 8 hours').multipleOf(30);
const StudyDays = z.array(z.number().int().min(0).max(6)).min(1, 'Choose at least one day').max(7).refine((d) => new Set(d).size === d.length, 'Days must be different');

export const CreateGoal = z.strictObject({
  title: z.string().trim().min(8, 'Say a little more about your goal').max(160),
  background: z.string().trim().max(600),
  dailyMinutes: DailyMinutes,
  studyDays: StudyDays,
  deadline: Day,
  timezone: z.string().max(60),
});
export type CreateGoal = z.infer<typeof CreateGoal>;
export const UpdateGoal = z.strictObject({ dailyMinutes: DailyMinutes.optional(), studyDays: StudyDays.optional(), deadline: Day.optional() });
export type UpdateGoal = z.infer<typeof UpdateGoal>;

export const TopicInput = z.strictObject({
  title: z.string().trim().min(2).max(80),
  objective: z.string().trim().min(2).max(300),
  minutes: z.number().int().min(30).max(1200).multipleOf(30),
  /** Positions of earlier topics in the same list. */
  requires: z.array(z.number().int().min(0)).max(10),
});
export type TopicInput = z.infer<typeof TopicInput>;
export const UpdateTopics = z.strictObject({ topics: z.array(TopicInput).min(1).max(30) });

export const Feasibility = z.object({
  fits: z.boolean(),
  neededMinutes: z.number(),
  finish: Day,
  daysLate: z.number(),
  /** Smallest daily time that meets the deadline, or null if even 8 hours is not enough. */
  dailyMinutesToFit: z.number().nullable(),
});
export type Feasibility = z.infer<typeof Feasibility>;

export const Topic = TopicInput.extend({ id: z.string(), position: z.number() });
export type Topic = z.infer<typeof Topic>;
export const Session = z.object({
  id: z.string(),
  topicId: z.string(),
  kind: z.enum(['learn', 'revise']),
  day: Day,
  minutes: z.number(),
  done: z.boolean(),
  doneOn: Day.nullable(),
});
export type Session = z.infer<typeof Session>;
export const Goal = z.object({
  id: z.string(),
  title: z.string(),
  background: z.string(),
  dailyMinutes: z.number(),
  studyDays: z.array(z.number()),
  deadline: Day,
  today: Day,
  status: z.enum(['draft', 'active']),
  topics: z.array(Topic),
  feasibility: Feasibility,
  sessions: z.array(Session),
  completion: z.number(),
});
export type Goal = z.infer<typeof Goal>;
export const MaybeGoal = z.object({ goal: Goal.nullable() });

export const DocumentInfo = z.object({
  id: z.string(),
  name: z.string(),
  sizeBytes: z.number(),
  pageCount: z.number().nullable(),
  status: z.enum(['queued', 'reading', 'indexing', 'ready', 'failed']),
  error: z.string().nullable(),
  warning: z.string().nullable(),
  folder: z.string(),
  /** The first words of the document, for its card. */
  preview: z.string().nullable(),
  createdAt: z.string(),
});
export type DocumentInfo = z.infer<typeof DocumentInfo>;
const Folder = z.string().trim().max(40, 'Use a shorter folder name');
export const UpdateDocument = z.strictObject({ name: z.string().trim().min(1).max(160).optional(), folder: Folder.optional() });
export type UpdateDocument = z.infer<typeof UpdateDocument>;
export const DocumentList = z.object({ items: z.array(DocumentInfo) });

export const Ask = z.strictObject({ question: z.string().trim().min(3).max(600), documentIds: z.array(z.uuid()).max(50) });
export type Ask = z.infer<typeof Ask>;
export const Citation = z.object({ documentId: z.string(), documentName: z.string(), page: z.number(), quote: z.string() });
export type Citation = z.infer<typeof Citation>;
export const Answer = z.object({
  id: z.string(),
  question: z.string(),
  grounding: z.enum(['grounded', 'partial', 'not_found']),
  parts: z.array(z.object({ text: z.string(), citation: Citation })),
  createdAt: z.string(),
});
export type Answer = z.infer<typeof Answer>;
export const AnswerList = z.object({ items: z.array(Answer) });
export const DocumentPage = z.object({ documentId: z.string(), documentName: z.string(), page: z.number(), pageCount: z.number(), blocks: z.array(z.object({ kind: z.string(), text: z.string() })) });
export type DocumentPage = z.infer<typeof DocumentPage>;

export const LANGUAGES = {
  'en-IN': 'English', 'hi-IN': 'Hindi', 'te-IN': 'Telugu', 'ta-IN': 'Tamil', 'kn-IN': 'Kannada', 'ml-IN': 'Malayalam',
  'mr-IN': 'Marathi', 'bn-IN': 'Bengali', 'gu-IN': 'Gujarati', 'pa-IN': 'Punjabi',
} as const;

/** What the goal form holds. The assistant can fill it, and so can the learner. */
export const GoalDraft = CreateGoal.omit({ timezone: true });
export type GoalDraft = z.infer<typeof GoalDraft>;

export const AskAssistant = z.strictObject({
  message: z.string().trim().min(1).max(600),
  page: z.string().max(40),
  timezone: z.string().max(60),
  history: z.array(z.strictObject({ from: z.enum(['you', 'assistant']), text: z.string().max(1200) })).max(8),
  /** The goal form as it stands, so "make it 3 hours" changes the right thing. */
  form: GoalDraft.partial().nullable(),
  selected: z.array(z.uuid()).max(50),
});
export type AskAssistant = z.infer<typeof AskAssistant>;

export const PreviewRow = z.object({ label: z.string(), from: z.string().nullable(), to: z.string(), assumed: z.boolean() });
export type PreviewRow = z.infer<typeof PreviewRow>;
const shown = { title: z.string(), rows: z.array(PreviewRow), note: z.string().nullable() };
/** Nothing here has happened yet. The learner accepts it, and the ordinary endpoints then check and save it. */
export const Proposal = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('goal'), form: GoalDraft, ...shown }),
  z.object({ kind: z.literal('plan'), goalId: z.string(), change: UpdateGoal, ...shown }),
  z.object({ kind: z.literal('topics'), goalId: z.string(), topics: z.array(TopicInput), ...shown }),
  z.object({ kind: z.literal('sessions'), ids: z.array(z.string()), done: z.boolean(), ...shown }),
  z.object({ kind: z.literal('approve'), goalId: z.string(), ...shown }),
  z.object({ kind: z.literal('move'), documentIds: z.array(z.string()), folder: z.string(), ...shown }),
]);
export type Proposal = z.infer<typeof Proposal>;
export const AssistantReply = z.object({
  reply: z.string(),
  proposal: Proposal.nullable(),
  /** A question to answer from the learner's documents. */
  question: z.string().nullable(),
  links: z.array(z.object({ to: z.string(), label: z.string() })),
});
export type AssistantReply = z.infer<typeof AssistantReply>;
