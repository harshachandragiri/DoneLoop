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

export const Role = z.enum(['learner', 'admin', 'super']);
export type Role = z.infer<typeof Role>;
export const INSTITUTE_KINDS = { school: 'School', college: 'College', engineering_college: 'Engineering college', university: 'University', training_institute: 'Training institute', coaching_centre: 'Coaching centre', other: 'Other' } as const;
export type InstituteKind = keyof typeof INSTITUTE_KINDS;
/** What each kind of institute calls things: the group people learn in, the person learning, the person teaching, and what is taught. */
interface Word { one: string; many: string }
export interface Words { group: Word; learner: Word; teacher: Word; course: Word; /** An example of a group's name. */ example: string }
const w = (one: string, many = `${one}s`): Word => ({ one, many });
export const WORDS: Record<InstituteKind, Words> = {
  school: { group: w('Class', 'Classes'), learner: w('Student'), teacher: w('Teacher'), course: w('Subject'), example: 'Class 10 A' },
  college: { group: w('Section'), learner: w('Student'), teacher: w('Lecturer'), course: w('Course'), example: 'B.Com, year 2' },
  engineering_college: { group: w('Section'), learner: w('Student'), teacher: w('Lecturer'), course: w('Course'), example: 'CSE, semester 3' },
  university: { group: w('Cohort'), learner: w('Student'), teacher: w('Lecturer'), course: w('Course'), example: 'MSc Physics 2027' },
  training_institute: { group: w('Batch', 'Batches'), learner: w('Learner'), teacher: w('Trainer'), course: w('Program'), example: 'Weekend batch, January' },
  coaching_centre: { group: w('Batch', 'Batches'), learner: w('Student'), teacher: w('Tutor'), course: w('Course'), example: 'Bank exams, morning' },
  other: { group: w('Group'), learner: w('Learner'), teacher: w('Instructor'), course: w('Course'), example: 'Group A' },
};
export const InstituteKind = z.enum(Object.keys(INSTITUTE_KINDS) as [InstituteKind, ...InstituteKind[]]);
export const InstituteName = z.object({ id: z.string(), name: z.string(), kind: InstituteKind, city: z.string(), paused: z.boolean(), /** Made-up data. */ sample: z.boolean() });
export type InstituteName = z.infer<typeof InstituteName>;

export const Me = z.object({
  id: z.string(), displayName: z.string(), createdAt: z.string(),
  /** A made-up learner, opened to look around. */
  sample: z.boolean(),
  /** Null for a sample learner, and for work made before accounts were needed. */
  email: z.string().nullable(),
  role: Role,
  /** Null for someone who learns on their own, and for a super admin. */
  institute: InstituteName.nullable(),
  /** The institute made this account. */
  managed: z.boolean(),
  mustChangePassword: z.boolean(),
});
export type Me = z.infer<typeof Me>;

export const UpdateMe = z.strictObject({ displayName: z.string().trim().min(1).max(60) });
export type UpdateMe = z.infer<typeof UpdateMe>;

/** Null when this browser has no session yet. Reading it never creates one. */
export const CurrentUser = z.object({ me: Me.nullable() });
const Email = z.string().trim().toLowerCase().max(200).pipe(z.email('Enter a complete email address'));
export const Register = z.strictObject({ email: Email, password: z.string().min(10, 'Use at least 10 characters').max(200), displayName: UpdateMe.shape.displayName });
export type Register = z.input<typeof Register>;
export const Login = z.strictObject({ email: Email, password: z.string().min(1).max(200) });
export type Login = z.input<typeof Login>;
export const ChangePassword = z.strictObject({ current: Login.shape.password, next: Register.shape.password });
export type ChangePassword = z.infer<typeof ChangePassword>;
export const DEMOS = {
  asha: { name: 'Asha', about: 'Three and a half weeks in. Half the plan studied, three topics proven, one check failed.' },
  ravi: { name: 'Ravi', about: 'First week. Missed most days, and is falling behind.' },
  meera: { name: 'Meera', about: 'Two and a half weeks in. Has not missed a day. Three topics proven, one check to retry.' },
} as const;
export type DemoId = keyof typeof DEMOS;
/** These open made-up work, so they are never counted as people. */
export const DEMO_EMAILS = [...Object.keys(DEMOS), 'teacher'].map((who) => `${who}@example.com`);

export const SarvamStatus = z.object({
  configured: z.boolean(),
  models: z.object({ chat: z.string(), embedding: z.string(), stt: z.string(), tts: z.string(), decisions: z.string(), translate: z.string() }),
  lastCheck: z
    .object({ ok: z.boolean(), at: z.string(), latencyMs: z.number(), detail: z.string() })
    .nullable(),
});
export type SarvamStatus = z.infer<typeof SarvamStatus>;

const Day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use a date like 2026-12-30').refine((d) => {
  const t = new Date(`${d}T00:00:00Z`);
  return !Number.isNaN(t.getTime()) && t.toISOString().startsWith(d);
}, 'That date does not exist');
const DailyMinutes = z.number().int().min(60, 'At least 1 hour').max(480, 'At most 8 hours').multipleOf(30);
const StudyDays = z.array(z.number().int().min(0).max(6)).min(1, 'Choose at least one day').max(7).refine((d) => new Set(d).size === d.length, 'Days must be different');

export const CreateGoal = z.strictObject({
  title: z.string().trim().min(8, 'Say a little more about your goal').max(160),
  background: z.string().trim().max(600),
  dailyMinutes: DailyMinutes,
  studyDays: StudyDays,
  deadline: Day,
  /** No date in mind: the plan sets one, once the topics and their hours are known. */
  openDeadline: z.boolean().optional(),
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
  /** How many topics, from the first, can be learned by the deadline. */
  topicsThatFit: z.number(),
});
export type Feasibility = z.infer<typeof Feasibility>;

export const Topic = TopicInput.extend({
  id: z.string(),
  position: z.number(),
  /** The best finished check. Null means understanding was never assessed. */
  best: z.number().nullable(),
  /** Done means a check was passed, not that study blocks were ticked. */
  passed: z.boolean(),
});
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
  /** What a topic check needs, chosen by the learner. */
  passMark: z.number(),
  planVersion: z.number().nullable(),
  /** Why the current version of the plan exists. */
  planReason: z.string().nullable(),
  /** Days missed in earlier versions of the plan. Changing the plan does not erase them. */
  missedDays: z.array(Day),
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
  /** An uploaded photo or picture, not a PDF. */
  picture: z.boolean(),
  /** The first words of the document, for its card. */
  preview: z.string().nullable(),
  /** Only attached to a chat: not in Documents, never used for lessons or quizzes, and removed at this time. */
  keepUntil: z.string().nullable(),
  createdAt: z.string(),
});
export type DocumentInfo = z.infer<typeof DocumentInfo>;
/** A folder inside another is written as a path, "SQL / Joins". The spaces matter, so "Unit 1/2" stays one name. */
export const FOLDER_SEP = ' / ';
export const FOLDER_DEPTH = 4;
export const FOLDER_NAME = 40;
export const folderParts = (path: string): string[] => path.split(/\s+\/\s+/).map((p) => p.trim()).filter(Boolean);
export const folderPath = (...parts: string[]): string => parts.filter(Boolean).join(FOLDER_SEP);
/** Its own path and those of the folders around it, outermost first. */
export const folderTrail = (path: string): string[] => folderParts(path).map((_, i, all) => folderPath(...all.slice(0, i + 1)));
export const inFolder = (path: string, folder: string): boolean => !folder || path === folder || path.startsWith(folder + FOLDER_SEP);
/** Any text made into a path that is allowed. Deeper levels are left out. */
export const fitFolder = (path: string): string => folderPath(...folderParts(path).slice(0, FOLDER_DEPTH).map((p) => p.slice(0, FOLDER_NAME).trim()));
export const Folder = z.string().trim().max(200, 'Use a shorter folder name')
  .refine((p) => folderParts(p).every((n) => n.length <= FOLDER_NAME), 'Use a shorter folder name')
  .refine((p) => folderParts(p).length <= FOLDER_DEPTH, `Folders can go ${FOLDER_DEPTH} levels deep`)
  .transform((p) => folderPath(...folderParts(p)));
export const UpdateDocument = z.strictObject({ name: z.string().trim().min(1).max(160).optional(), folder: Folder.optional(), /** Keeps a file that was only attached to a chat. */ keep: z.literal(true).optional() });
export type UpdateDocument = z.infer<typeof UpdateDocument>;
export const NewFolder = z.strictObject({ name: Folder.refine((n) => n.length > 0, 'Give the folder a name') });
/** Text the learner spoke or typed, kept as a document. */
export const NewNote = z.strictObject({ name: z.string().trim().min(1, 'Give the note a name').max(160), text: z.string().trim().min(20, 'Say or write a little more first').max(20_000, 'Keep a note under 20,000 characters'), folder: Folder, language: z.string() });
export type NewNote = z.infer<typeof NewNote>;
export const FolderList = z.object({ items: z.array(z.string()) });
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
/** A question about what a picture shows, not only the words in it. The browser sends a smaller copy. */
export const AskPicture = z.strictObject({ question: z.string().trim().min(3).max(300), image: z.string().max(900_000, 'That picture is too large').regex(/^data:image\/jpeg;base64,[A-Za-z0-9+/]+=*$/, 'The picture could not be read') });
export type AskPicture = z.infer<typeof AskPicture>;
export const PictureAnswer = z.object({ text: z.string() });
/** Words found inside a document, with a little of the text around them. */
export const FoundText = z.object({ documentId: z.string(), documentName: z.string(), page: z.number(), before: z.string(), hit: z.string(), after: z.string() });
export type FoundText = z.infer<typeof FoundText>;
export const DocumentPage = z.object({ documentId: z.string(), documentName: z.string(), page: z.number(), pageCount: z.number(), blocks: z.array(z.object({ kind: z.string(), text: z.string() })) });
export type DocumentPage = z.infer<typeof DocumentPage>;

export const LANGUAGES = {
  'en-IN': 'English', 'hi-IN': 'Hindi', 'te-IN': 'Telugu', 'ta-IN': 'Tamil', 'kn-IN': 'Kannada', 'ml-IN': 'Malayalam',
  'mr-IN': 'Marathi', 'bn-IN': 'Bengali', 'gu-IN': 'Gujarati', 'pa-IN': 'Punjabi', 'od-IN': 'Odia',
} as const;
export const Language = z.enum(Object.keys(LANGUAGES) as [keyof typeof LANGUAGES, ...(keyof typeof LANGUAGES)[]]);
export type Language = z.infer<typeof Language>;
/** Short texts, each translated by itself and returned in the same order. */
export const Translate = z.strictObject({ texts: z.array(z.string().trim().min(1).max(1000)).min(1).max(12), language: Language });
export type Translate = z.infer<typeof Translate>;
export const Translated = z.object({ texts: z.array(z.string()) });

export const PassMark = z.strictObject({ passMark: z.number().int().min(50, 'At least 50%').max(100).multipleOf(5) });
/** A change to a plan that is already running. `extra` adds study time to topics that need it. */
export const Replan = z.strictObject({
  version: z.number().int(),
  dailyMinutes: DailyMinutes.optional(),
  studyDays: StudyDays.optional(),
  deadline: Day.optional(),
  extra: z.array(z.strictObject({ topicId: z.uuid(), minutes: z.number().int().min(30).max(300).multipleOf(30) })).max(5).optional(),
});
export type Replan = z.infer<typeof Replan>;
export const ReplanPreview = z.object({
  fits: z.boolean(),
  finish: Day,
  finishNow: Day,
  daysLate: z.number(),
  /** Days between finishing and the deadline. */
  spareDays: z.number(),
  dailyMinutesToFit: z.number().nullable(),
  leftMinutes: z.number(),
  /** Study time dropped because the topic is already proven. */
  freedMinutes: z.number(),
  missedMinutes: z.number(),
  nextDays: z.array(z.object({ day: Day, items: z.array(z.object({ topicId: z.string(), kind: z.enum(['learn', 'revise']), minutes: z.number() })) })),
});
export type ReplanPreview = z.infer<typeof ReplanPreview>;

/* Topic checks. The browser never receives an answer key before the check is finished. */
export const SURE = { 1: 'Guessing', 2: 'Fairly sure', 3: 'Certain' } as const;
export const QuizAnswers = z.strictObject({ answers: z.array(z.strictObject({ choice: z.number().int().min(0).max(3), sure: z.union([z.literal(1), z.literal(2), z.literal(3)]) })).min(1).max(30) });
export type QuizAnswers = z.infer<typeof QuizAnswers>;
/** A drawing for the last question. The picture is a JPEG, and the words and arrows are read from the board itself. */
export const Drawing = z.strictObject({
  image: z.string().max(900_000, 'That drawing is too large').regex(/^data:image\/jpeg;base64,[A-Za-z0-9+/]+=*$/, 'The drawing could not be read').nullable(),
  labels: z.array(z.string().trim().min(1).max(120)).max(60),
  arrows: z.array(z.strictObject({ from: z.string().max(120), to: z.string().max(120), label: z.string().max(120) })).max(60),
  shapes: z.number().int().min(0).max(5000),
});
export type Drawing = z.infer<typeof Drawing>;
export const Talk = z.strictObject({ text: z.string().trim().min(2, 'Say or write an answer first').max(6000), spoken: z.boolean(), drawing: Drawing.optional(), /** Go to the last question after this answer. */ wrap: z.boolean().optional() });
/** The first explanation needs this many letters. Later answers can be short, such as "I don't know". */
export const FIRST_ANSWER = 20;
/** Answers given before the learner may ask for the last question. */
export const WRAP_FROM = 3;
export type Talk = z.infer<typeof Talk>;
export const Turn = z.object({ from: z.enum(['you', 'student']), text: z.string(), spoken: z.boolean() });
export type Turn = z.infer<typeof Turn>;
export const Gap = z.object({ kind: z.enum(['sure_wrong', 'wrong', 'missing', 'unclear', 'guess']), about: z.string(), detail: z.string() });
export type Gap = z.infer<typeof Gap>;
export const CheckQuestion = z.object({ about: z.string(), question: z.string(), options: z.array(z.string()) });
const Covered = z.enum(['yes', 'partly', 'no']);
export type Covered = z.infer<typeof Covered>;
/** What the check asks for now. `reply` never says whether the student is right. */
export const Asks = z.enum(['explain', 'reply', 'more', 'apply']);
export const CheckReview = z.object({
  questions: z.array(CheckQuestion.extend({ correct: z.number(), choice: z.number(), sure: z.number(), why: z.string(), citation: Citation.nullable() })),
  points: z.array(z.object({ point: z.string(), covered: z.enum(['yes', 'partly', 'no']), quote: z.string().nullable(), /** How likely a second model finds it that the idea was explained, 0 to 1. Missing when it was not asked. */ sure: z.number().min(0).max(1).nullish() })),
  feedback: z.string(),
  /** The deliberate mistake of the AI student, and whether the learner put it right. Missing in checks from before it existed. */
  corrected: z.object({ wrong: z.string(), right: z.string(), covered: Covered, quote: z.string().nullable() }).nullish(),
  /** Using the topic in one real situation. */
  applied: z.object({ situation: z.string(), covered: Covered, quote: z.string().nullable(), /** The drawing earned this mark. */ byDrawing: z.boolean() }).nullish(),
  /** What the AI read in the drawing. */
  drawing: z.object({ labels: z.array(z.string()), arrows: z.array(z.object({ from: z.string(), to: z.string(), label: z.string() })), seen: z.string().nullable() }).nullish(),
});
/** A person who looked at the marks. Their decision is final. */
export const HumanReview = z.object({ state: z.enum(['waiting', 'done']), /** The page to send to that person, while waiting. */ path: z.string().nullable(), by: z.string().nullable(), on: Day.nullable(), note: z.string().nullable(), /** The score the AI marks gave. */ aiScore: z.number().nullable(), changed: z.number() });
export type HumanReview = z.infer<typeof HumanReview>;
export const AskReview = z.strictObject({ on: z.boolean() });
export type CheckReview = z.infer<typeof CheckReview>;
export const Check = z.object({
  id: z.string(),
  topicId: z.string(),
  status: z.enum(['quiz', 'talk', 'finished']),
  passMark: z.number(),
  questions: z.array(CheckQuestion),
  turns: z.array(Turn),
  quizScore: z.number().nullable(),
  talkScore: z.number().nullable(),
  score: z.number().nullable(),
  passed: z.boolean().nullable(),
  gaps: z.array(Gap),
  review: CheckReview.nullable(),
  asks: Asks,
  /** What to draw, when the last question suits a drawing. */
  draw: z.string().nullable(),
  human: HumanReview.nullable(),
  /** Questions came from the learner's own documents. */
  fromDocuments: z.boolean(),
  createdAt: z.string(),
  finishedOn: Day.nullable(),
});
export type Check = z.infer<typeof Check>;
export const CheckList = z.object({ items: z.array(Check) });
/** What the reviewing person sees. The quiz is marked by its key, so only the explaining half is theirs to judge. */
export const ReviewSheet = z.object({
  learner: z.string(), topic: z.string(), objective: z.string(), passMark: z.number(), quizScore: z.number(), score: z.number(), done: z.boolean(), mine: z.boolean(),
  turns: z.array(Turn), review: CheckReview,
});
export type ReviewSheet = z.infer<typeof ReviewSheet>;
export const SaveReview = z.strictObject({ points: z.array(Covered).max(10), corrected: Covered.nullable(), applied: Covered.nullable(), note: z.string().trim().max(600) });
export type SaveReview = z.infer<typeof SaveReview>;
/** What the learner wants every plan, lesson and answer to take into account. */
export const Preferences = z.strictObject({
  about: z.string().trim().max(400),
  purpose: z.string().trim().max(200),
  style: z.enum(['direct', 'examples', 'ask_first']),
  /** Documents that lessons and quizzes read first. */
  references: z.array(z.uuid()).max(10, 'Choose at most 10 documents'),
});
export type Preferences = z.infer<typeof Preferences>;
export const ConceptState = z.enum(['strong', 'weak']);
export type ConceptState = z.infer<typeof ConceptState>;
export const ConceptInfo = z.object({
  id: z.string(),
  topicId: z.string(),
  name: z.string(),
  idea: z.string(),
  requires: z.array(z.string()),
  state: ConceptState,
  /** A wrong answer they were certain about. */
  misconception: z.string().nullable(),
  /** The earlier weak concept to begin with, when this one rests on it. */
  startsAt: z.string().nullable(),
});
export type ConceptInfo = z.infer<typeof ConceptInfo>;
export const ConceptList = z.object({ items: z.array(ConceptInfo) });
/** What changed between attempts, worked out from finished checks only. */
export const LearningResults = z.object({
  topics: z.array(z.object({
    topicId: z.string(), checks: z.number(), first: z.number().nullable(), latest: z.number().nullable(),
    /** `days` counts from the last check before it. */
    recall: z.array(z.object({ score: z.number(), on: Day, days: z.number().nullable() })),
  })),
  /** Something wrong that they were certain about in more than one attempt. */
  repeated: z.array(z.object({ conceptId: z.string(), topicId: z.string(), name: z.string(), believed: z.string(), times: z.number(), state: ConceptState })),
});
export type LearningResults = z.infer<typeof LearningResults>;
/** Practice across one or several topics. It never marks a topic as done: that needs a check. */
export const StartTest = z.strictObject({ topicIds: z.array(z.uuid()).min(1, 'Choose at least one topic').max(5, 'Choose at most five topics'), perTopic: z.union([z.literal(3), z.literal(5)]), /** Three quick questions on one topic, days after studying it. */ recall: z.boolean().optional() }).refine((t) => !t.recall || (t.topicIds.length === 1 && t.perTopic === 3), 'A recall check has three questions on one topic');
export type StartTest = z.infer<typeof StartTest>;
export const TestAnswers = z.strictObject({ answers: QuizAnswers.shape.answers.max(25) });
export type TestAnswers = z.infer<typeof TestAnswers>;
export const TopicTest = z.object({
  id: z.string(),
  status: z.enum(['open', 'finished']),
  topicIds: z.array(z.string()),
  /** Topics the AI could not write trustworthy questions for. */
  leftOut: z.array(z.string()),
  recall: z.boolean(),
  questions: z.array(CheckQuestion.extend({ topicId: z.string() })),
  score: z.number().nullable(),
  review: z.array(CheckReview.shape.questions.element.extend({ topicId: z.string() })).nullable(),
  createdAt: z.string(),
  finishedOn: Day.nullable(),
});
export type TopicTest = z.infer<typeof TopicTest>;
export const TestList = z.object({ items: z.array(TopicTest) });
/** How many questions a check may have. An interview always follows. */
export const CHECK_SIZES = [10, 20, 30] as const;
export type CheckSize = (typeof CHECK_SIZES)[number];
export const StartCheck = z.strictObject({ topicId: z.uuid(), size: z.union([z.literal(10), z.literal(20), z.literal(30)]).default(20) });
export const Explain = z.strictObject({ topicId: z.uuid(), about: z.string().trim().max(300).nullable(), language: Language });
export type Explain = z.infer<typeof Explain>;
/** Figures for one chart. The model gives the numbers and code draws them. */
export const Figure = z.object({ kind: z.enum(['bar', 'line', 'pie']), title: z.string(), unit: z.string(), labels: z.array(z.string()), series: z.array(z.object({ name: z.string(), values: z.array(z.number()) })) });
export type Figure = z.infer<typeof Figure>;
export const Lesson = z.object({
  text: z.string(),
  /** Example figures for the lesson, when a chart helps. */
  chart: Figure.nullable(),
  /** Passages in the learner's documents worth reading, with exact pages. */
  read: z.array(Citation),
});
export type Lesson = z.infer<typeof Lesson>;

export const Transcript = z.object({ text: z.string(), language: z.string().nullable() });
export const Say = z.strictObject({ text: z.string().trim().min(1).max(1500), language: Explain.shape.language });
export type Say = z.infer<typeof Say>;
export const Spoken = z.object({ audio: z.string(), mime: z.string() });

export const Channel = z.enum(['email', 'whatsapp']);
export type Channel = z.infer<typeof Channel>;
const Contact = z.object({ address: z.string().nullable(), verified: z.boolean(), on: z.boolean(), /** The server has the credentials to send on this channel. */ connected: z.boolean() });
export const Reminders = z.object({
  time: z.string(),
  weekly: z.boolean(),
  email: Contact,
  whatsapp: Contact,
  /** What today's message would say. Null when there is nothing to remind about. */
  preview: z.string().nullable(),
  sent: z.array(z.object({ day: Day, channel: Channel, status: z.enum(['sending', 'sent', 'failed']), error: z.string().nullable() })),
});
export type Reminders = z.infer<typeof Reminders>;
export const SaveReminders = z.strictObject({
  time: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Use a time like 19:30'),
  timezone: z.string().max(60),
  weekly: z.boolean(),
  email: z.boolean(),
  whatsapp: z.boolean(),
});
export type SaveReminders = z.infer<typeof SaveReminders>;
export const Phone = z.string().trim().transform((s) => s.replace(/[\s()-]/g, '')).pipe(z.string().regex(/^\+[1-9]\d{7,14}$/, 'Start with + and the country code, such as +91'));
export const SendCode = z.discriminatedUnion('channel', [
  z.strictObject({ channel: z.literal('email'), address: z.email('Enter a complete email address').max(200) }),
  z.strictObject({ channel: z.literal('whatsapp'), address: Phone }),
]);
export type SendCode = z.input<typeof SendCode>;
export const Confirm = z.strictObject({ channel: Channel, code: z.string().regex(/^\d{6}$/, 'The code has 6 digits') });
export type Confirm = z.infer<typeof Confirm>;

/** Search links are built here. A model would invent addresses that do not exist. */
export function resources(topic: string, about?: string) {
  const q = encodeURIComponent(about ? `${topic}: ${about}` : topic);
  return [
    { label: 'Videos on YouTube', to: `https://www.youtube.com/results?search_query=${q}` },
    { label: 'Free courses on NPTEL and SWAYAM', to: `https://www.google.com/search?q=${q}+${encodeURIComponent('(site:nptel.ac.in OR site:swayam.gov.in)')}` },
    { label: 'Articles on the web', to: `https://www.google.com/search?q=${q}` },
  ];
}

/** What the goal form holds. The assistant can fill it, and so can the learner. */
export const GoalDraft = CreateGoal.omit({ timezone: true });
export type GoalDraft = z.infer<typeof GoalDraft>;

/** What the assistant asks before it plans, in this order. Anything already said is skipped. */
export const Slot = z.enum(['level', 'time', 'deadline']);
export type Slot = z.infer<typeof Slot>;

/** Something a question can point at with "@": a student, a course, a group, an institute, a topic or a document. */
export const Thing = z.object({ kind: z.enum(['student', 'admin', 'course', 'group', 'institute', 'topic', 'document']), id: z.string(), name: z.string(), /** Tells two with the same name apart. */ note: z.string() });
export type Thing = z.infer<typeof Thing>;
export const ThingList = z.object({ items: z.array(Thing) });

/** How far the assistant thinks, and how it words the answer. Both are chosen in the chat. */
export const AskStyle = z.strictObject({ think: z.enum(['quick', 'normal', 'deep']), answer: z.enum(['short', 'normal', 'detailed', 'simple']) });
export type AskStyle = z.infer<typeof AskStyle>;
export const AskAssistant = z.strictObject({
  message: z.string().trim().min(1).max(600),
  /** The open page with its filters, such as "/students?group=...". The server looks up what they stand for. */
  page: z.string().max(300),
  /** What was picked with "@". */
  refs: z.array(z.strictObject({ kind: Thing.shape.kind, id: z.string().max(60) })).max(5).optional(),
  /** The question of the assistant that this answers. */
  resume: z.uuid().optional(),
  timezone: z.string().max(60),
  history: z.array(z.strictObject({ from: z.enum(['you', 'assistant']), text: z.string().max(1200) })).max(8),
  /** The goal form as it stands, so "make it 3 hours" changes the right thing. */
  form: GoalDraft.partial().nullable(),
  /** What the assistant asked last, or that a goal preview is open, so a short answer such as "in 30 days" lands in the right place. */
  asking: z.enum([...Slot.options, 'preview']).optional(),
  selected: z.array(z.uuid()).max(50),
  /** The kept chat this belongs to. */
  chatId: z.uuid().optional(),
  /** The reply will be read aloud, so it should be short. */
  voice: z.boolean().optional(),
  style: AskStyle.optional(),
});
export type AskAssistant = z.infer<typeof AskAssistant>;

export const PreviewRow = z.object({ label: z.string(), from: z.string().nullable(), to: z.string(), assumed: z.boolean() });
export type PreviewRow = z.infer<typeof PreviewRow>;
const shown = { title: z.string(), rows: z.array(PreviewRow), note: z.string().nullable() };
/** Nothing here has happened yet. The learner accepts it, and the ordinary endpoints then check and save it. */
export const Proposal = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('goal'), form: GoalDraft, ...shown }),
  z.object({ kind: z.literal('plan'), goalId: z.string(), change: UpdateGoal, ...shown }),
  z.object({ kind: z.literal('open'), to: z.string(), ...shown }),
  z.object({ kind: z.literal('replan'), goalId: z.string(), change: Replan, ...shown }),
  z.object({ kind: z.literal('topics'), goalId: z.string(), topics: z.array(TopicInput), ...shown }),
  z.object({ kind: z.literal('sessions'), ids: z.array(z.string()), done: z.boolean(), ...shown }),
  z.object({ kind: z.literal('approve'), goalId: z.string(), ...shown }),
  z.object({ kind: z.literal('move'), documentIds: z.array(z.string()), folder: z.string(), ...shown }),
]);
export type Proposal = z.infer<typeof Proposal>;
/* Control Tower. Everything here was recorded while a run was happening. */
export const FAULTS = {
  outage: { name: 'Sarvam is down for a moment', shows: 'The call is made again after a short wait.' },
  nonsense: { name: 'The AI replies with garbage', shows: 'The reply fails its check, and the AI is asked again.' },
  search: { name: 'Search by meaning stops working', shows: 'Search by words takes over.' },
} as const;
export type Fault = keyof typeof FAULTS;
export const BreakNext = z.strictObject({ fault: z.enum(['outage', 'nonsense', 'search']) });
const RunStatus = z.enum(['running', 'succeeded', 'failed']);
export const RunInfo = z.object({
  id: z.string(),
  kind: z.string(),
  /** What started it, such as the question asked. */
  about: z.string().nullable(),
  status: RunStatus,
  error: z.string().nullable(),
  fault: z.enum(['outage', 'nonsense', 'search']).nullable(),
  startedAt: z.string(),
  ms: z.number().nullable(),
  calls: z.number(),
  /** AI calls or steps that failed on the way. */
  problems: z.number(),
  costInr: z.number(),
});
export type RunInfo = z.infer<typeof RunInfo>;
export const RunList = z.object({ items: z.array(RunInfo) });
export const RunStep = z.object({
  id: z.string(),
  parentId: z.string().nullable(),
  name: z.string(),
  status: RunStatus,
  detail: z.string().nullable(),
  errorClass: z.string().nullable(),
  /** Milliseconds after the run started. */
  from: z.number(),
  to: z.number().nullable(),
  calls: z.array(z.object({ capability: z.string(), model: z.string(), ok: z.boolean(), errorClass: z.string().nullable(), ms: z.number(), tokens: z.number(), costInr: z.number(),
    /** What was asked and answered, cut short. Null when it could give away a check, or was not kept. */
    prompt: z.string().nullable(), input: z.string().nullable(), output: z.string().nullable(), hidden: z.boolean() })),
});
export type RunStep = z.infer<typeof RunStep>;
export const RunDetail = RunInfo.extend({ steps: z.array(RunStep) });
export type RunDetail = z.infer<typeof RunDetail>;
/** What one piece of work of each kind has cost this learner, on average. */
export const RunCosts = z.object({ items: z.array(z.object({ kind: z.string(), runs: z.number(), averageInr: z.number() })) });
export type RunCosts = z.infer<typeof RunCosts>;
export const LiveRun = z.object({ run: RunDetail.nullable() });

export const AssistantReply = z.object({
  /** Opens the recorded steps in the Control Tower. Null when no AI was needed. */
  runId: z.string().nullable(),
  reply: z.string(),
  proposal: Proposal.nullable(),
  links: z.array(z.object({ to: z.string(), label: z.string() })),
  /** A question about a goal that is still being described, with what is known so far. */
  asking: z.object({ slot: Slot, draft: GoalDraft.partial(), choices: z.array(z.string()) }).nullable(),
  /** Where the reply came from, as recorded by code. Empty when it is not an answer. */
  sources: z.array(z.enum(['records', 'documents', 'help', 'general'])),
  /** What the documents say, with checked quotes. */
  answer: Answer.nullable(),
  /** What the assistant looked at, in order. */
  steps: z.array(z.string()),
  /** The figures behind an answer from the learner's records, worked out by code. */
  tables: z.array(z.object({ title: z.string(), columns: z.array(z.string()), rows: z.array(z.array(z.string())) })),
  /** Drawn by code from the same rows. */
  chart: Figure.nullish(),
  /** The assistant needs an answer before it can go on. `reply` is the question. */
  ask: z.object({ id: z.string(), choices: z.array(z.string()) }).nullish(),
});
export type AssistantReply = z.infer<typeof AssistantReply>;
export const ChatInfo = z.object({ id: z.string(), /** Null for a general chat. */ topicId: z.string().nullable(), title: z.string(), updatedAt: z.string() });
export type ChatInfo = z.infer<typeof ChatInfo>;
export const ChatInfoList = z.object({ items: z.array(ChatInfo) });
export const ChatLog = ChatInfo.extend({
  messages: z.array(z.object({ from: z.enum(['you', 'assistant']), text: z.string(), basis: AssistantReply.pick({ links: true, sources: true, answer: true, tables: true, chart: true, ask: true, steps: true, runId: true }).nullable(), /** Names of the documents this was asked about. */ files: z.array(z.string()), at: z.string() })),
});
export type ChatLog = z.infer<typeof ChatLog>;
export const StartChat = z.strictObject({ topicId: z.uuid().nullable() });
export const ChatNote = z.strictObject({ lines: z.array(z.strictObject({ from: z.enum(['you', 'assistant']), text: z.string().trim().min(1).max(2000) })).min(1).max(2) });
export type ChatNote = z.infer<typeof ChatNote>;

/* Institutes. A super admin runs all of them, and an admin runs one. */
const PlaceName = z.string().trim().min(2, 'Use at least 2 characters').max(100);
export const NewInstitute = z.strictObject({ name: PlaceName, kind: InstituteKind, city: PlaceName });
export type NewInstitute = z.infer<typeof NewInstitute>;
export const EditInstitute = NewInstitute.partial().extend({
  paused: z.boolean().optional(),
  /** Percent on top of the AI cost. */
  margin: z.number('Enter a number').min(0, 'This cannot be below 0').max(1000, 'That is too high').optional(),
  /** Rupees of AI cost in a calendar month. Null is no limit of its own. */
  aiLimit: z.number('Enter a number').min(1, 'A limit has to be at least ₹1').max(1_000_000, 'That is too high').nullable().optional(),
});
export type EditInstitute = z.infer<typeof EditInstitute>;
/** Null means in no group yet, or, for a course, for everyone. */
const GroupId = z.uuid().nullable();
export const NewStudent = z.strictObject({ name: UpdateMe.shape.displayName, email: Email });
export const AddStudent = NewStudent.extend({ groupId: GroupId.default(null) });
export type AddStudent = z.input<typeof AddStudent>;
export const SaveGroup = z.strictObject({ name: z.string().trim().min(1).max(60) });
export type SaveGroup = z.infer<typeof SaveGroup>;
export const Group = z.object({ id: z.string(), name: z.string(), learners: z.number(), courses: z.number() });
export type Group = z.infer<typeof Group>;
export const GroupList = z.object({ items: z.array(Group) });
export const MovePeople = z.strictObject({ people: z.array(z.uuid()).min(1).max(200), groupId: GroupId });
export type MovePeople = z.infer<typeof MovePeople>;
export type NewStudent = z.input<typeof NewStudent>;
export const NewPerson = NewStudent.extend({ role: z.enum(['learner', 'admin']) });
export type NewPerson = z.input<typeof NewPerson>;
export const NewStudents = z.strictObject({ people: z.array(NewStudent).min(1).max(60), groupId: GroupId.default(null) });
export type NewStudents = z.input<typeof NewStudents>;

export const Person = z.object({ id: z.string(), name: z.string(), email: z.string().nullable(), role: Role, groupId: z.string().nullable(), managed: z.boolean(), createdAt: z.string(), /** Null until they first use DoneLoop. */ lastActiveAt: z.string().nullable() });
export type Person = z.infer<typeof Person>;
export const PersonList = z.object({ items: z.array(Person) });
/** The password is shown once and kept only as a hash. */
export const NewLogin = z.object({ person: Person, password: z.string() });
export type NewLogin = z.infer<typeof NewLogin>;
export const NewLogins = z.object({ added: z.array(NewLogin), refused: z.array(z.object({ email: z.string(), why: z.string() })) });
export type NewLogins = z.infer<typeof NewLogins>;
export const Activity = z.object({ at: z.string(), who: z.string(), action: z.string(), about: z.string() });
export type Activity = z.infer<typeof Activity>;
export const ActivityList = z.object({ items: z.array(Activity) });

export const InstituteRow = InstituteName.extend({ createdAt: z.string(), admins: z.number(), students: z.number(), /** People who used it in the last 7 days. */ active: z.number(), lastActiveAt: z.string().nullable(), courses: z.number(), costInr: z.number(), /** AI cost in this calendar month. */ monthInr: z.number(), margin: z.number(), aiLimit: z.number().nullable() });
/** What an institute pays for AI work that cost this much. */
export const charged = (inr: number, margin: number) => inr * (1 + margin / 100);
export type InstituteRow = z.infer<typeof InstituteRow>;
export const Platform = z.object({ institutes: z.array(InstituteRow), /** People who learn on their own. */ individuals: z.number(), individualsActive: z.number(), costInr: z.number() });
export type Platform = z.infer<typeof Platform>;
export const InstituteDetail = z.object({ institute: InstituteRow, people: z.array(Person), activity: z.array(Activity) });
export type InstituteDetail = z.infer<typeof InstituteDetail>;
export const MyInstitute = z.object({ institute: InstituteName, joinToken: z.string() });
export type MyInstitute = z.infer<typeof MyInstitute>;

export const SaveCourse = z.strictObject({ groupId: GroupId.default(null), title: z.string().trim().min(3).max(120), dueOn: Day, passMark: z.int().min(50).max(95), topics: z.array(TopicInput).min(1).max(20) });
export type SaveCourse = z.input<typeof SaveCourse>;
export const SuggestTopics = z.strictObject({ title: SaveCourse.shape.title, /** Who it is for. */ level: z.string().trim().max(300), syllabus: z.string().trim().max(12_000), documentId: z.uuid().nullable() });
export type SuggestTopics = z.infer<typeof SuggestTopics>;
export const TopicList = z.object({ topics: z.array(TopicInput) });
export const Course = z.object({ id: z.string(), groupId: z.string().nullable(), title: z.string(), dueOn: z.string(), passMark: z.number(), status: z.enum(['draft', 'published']), teacher: z.string().nullable(), topics: z.array(TopicInput), started: z.number() });
export type Course = z.infer<typeof Course>;
export const CourseList = z.object({ items: z.array(Course) });
/** What a student sees of a course. */
export const OpenCourse = z.object({ id: z.string(), title: z.string(), dueOn: z.string(), teacher: z.string().nullable(), topics: z.array(z.object({ title: z.string(), minutes: z.number() })), /** Their present plan was made from it. */ current: z.boolean() });
export type OpenCourse = z.infer<typeof OpenCourse>;
export const OpenCourseList = z.object({ items: z.array(OpenCourse) });
export const StartCourse = z.strictObject({ dailyMinutes: DailyMinutes, studyDays: StudyDays, timezone: CreateGoal.shape.timezone, /** The present plan makes room. Its history is kept. */ replace: z.boolean() });
export type StartCourse = z.infer<typeof StartCourse>;

export const StudentStatus = z.enum(['not started', 'needs help', 'behind', 'on track', 'finished']);
export type StudentStatus = z.infer<typeof StudentStatus>;
export const ClassStudent = z.object({
  id: z.string(), name: z.string(), status: StudentStatus, /** 1 is best: most topics proven, then the higher average. Null without a finished check. */ place: z.number().nullable(),
  proven: z.number(), topics: z.number(), checks: z.number(), average: z.number().nullable(), studiedMinutes: z.number(), /** Planned up to today, done or not. */ plannedMinutes: z.number(), behindMinutes: z.number(), lastActiveAt: z.string().nullable(), weak: z.array(z.string()),
});
export type ClassStudent = z.infer<typeof ClassStudent>;
export const ClassReport = z.object({
  courseId: z.string(), groupId: z.string().nullable(), title: z.string(), dueOn: z.string(), passMark: z.number(),
  students: z.array(ClassStudent),
  topics: z.array(z.object({ title: z.string(), checked: z.number(), passed: z.number(), average: z.number().nullable() })),
  /** Weakest first. */
  ideas: z.array(z.object({ topic: z.string(), name: z.string(), idea: z.string(), tested: z.number(), weak: z.number(), /** Wrong answers students were certain of, without names. */ believed: z.array(z.string()) })),
});
export type ClassReport = z.infer<typeof ClassReport>;
export const ClassReports = z.object({ items: z.array(ClassReport) });

const slug = (s: string) => s.toLowerCase().normalize('NFKD').replace(/[^\p{L}\p{M}\p{N}]+/gu, '-').replace(/^-|-$/g, '').slice(0, 60);
/** The readable part of a topic's address, such as "sql-joins". Two topics that would share one get their number. */
export function slugOf(goal: Goal, id: string): string {
  const used = new Set<string>();
  for (const [i, t] of goal.topics.entries()) {
    const own = slug(t.title);
    let name = own && !used.has(own) ? own : `${own || 'topic'}-${i + 1}`;
    while (used.has(name)) name += `-${i + 1}`;
    if (t.id === id) return name;
    used.add(name);
  }
  return 'topic';
}

/* What AI work costs. The screen and the server use the same sums, so an example on the screen is what will be recorded. */
const rupees = z.number('Enter a number').min(0, 'A price cannot be below 0').max(100_000, 'That is too high');
const limit = (most: number) => z.number('Enter a number').min(1, 'A limit has to be at least ₹1').max(most, 'That is too high');
/** Rupees before GST. */
export const AiPrices = z.strictObject({
  /** For a million tokens. */
  chatIn: rupees, chatOut: rupees, decide: rupees, embedding: rupees,
  page: rupees,
  /** For a minute. */
  listen: rupees, dictate: rupees,
  /** For a thousand characters. */
  speak: rupees, translate: rupees,
  gst: z.number('Enter a number').min(0, 'GST cannot be below 0').max(100, 'GST cannot be above 100'),
});
export type AiPrices = z.infer<typeof AiPrices>;
export const AiLimits = z.strictObject({ /** For everyone together, ever. */ total: limit(1_000_000), /** For one person in 24 hours. */ perPerson: limit(100_000) });
export type AiLimits = z.infer<typeof AiLimits>;
export const SaveAiPrices = z.strictObject({ prices: AiPrices, limits: AiLimits });
export type SaveAiPrices = z.infer<typeof SaveAiPrices>;
export const AiPriceSettings = z.object({ prices: AiPrices, limits: AiLimits, /** What counts until someone saves other figures. */ start: SaveAiPrices, spent: z.number(), changedBy: z.string().nullable(), changedAt: z.string().nullable() });
export type AiPriceSettings = z.infer<typeof AiPriceSettings>;
/** The prices Sarvam published, checked 2026-12-25. */
export const AI_PRICES: AiPrices = { chatIn: 10, chatOut: 25, decide: 4, embedding: 2, page: 0.5, listen: 0.49, dictate: 0.5, speak: 2, translate: 2, gst: 18 };
export const PER_PERSON_INR = 50;
const taxed = (p: AiPrices, inr: number) => inr * (1 + p.gst / 100);
export const tokenCost = (p: AiPrices, kind: 'chat' | 'look' | 'decide' | 'embedding', input = 0, output = 0) => taxed(p, (kind === 'chat' || kind === 'look' ? input * p.chatIn + output * p.chatOut : input * p[kind]) / 1e6);
export const pageCost = (p: AiPrices, pages = 1) => taxed(p, pages * p.page);
export const soundCost = (p: AiPrices, kind: 'listen' | 'dictate', seconds: number) => taxed(p, (seconds / 60) * p[kind]);
export const textCost = (p: AiPrices, kind: 'speak' | 'translate', characters: number) => taxed(p, (characters / 1000) * p[kind]);
