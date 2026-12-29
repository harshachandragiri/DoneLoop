import { AiPriceSettings, FoundText, Group, GroupList, type SaveAiPrices, type AddStudent, type MovePeople, type SaveGroup } from '@doneloop/shared';
import { type CheckSize, ActivityList, type ChangePassword, ClassReports, Course, CourseList, type EditInstitute, InstituteDetail, InstituteName, InstituteRow, MyInstitute, type NewInstitute, NewLogin, NewLogins, type NewPerson, type NewStudent, OpenCourseList, PersonList, Platform, type SaveCourse, type StartCourse, type SuggestTopics, TopicList, ChatInfo, ChatInfoList, ThingList, ChatLog, type ChatNote, ReviewSheet, type SaveReview, ConceptList, Preferences, Translated, type Translate, LiveRun, RunDetail, RunList, type Fault, Check, CheckList, CurrentUser, TestList, TopicTest, type Login, type Register, type StartTest, type TestAnswers, Lesson, Reminders, ReplanPreview, Spoken, Transcript, type Confirm, type Explain, type QuizAnswers, type Replan, type SaveReminders, type Say, type SendCode, type Talk, AssistantReply, Answer, AnswerList, DocumentInfo, DocumentList, DocumentPage, ErrorBody, FolderList, Goal, MaybeGoal, Me, SarvamStatus, type Ask, type AskAssistant, type NewNote, type UpdateDocument, type CreateGoal, type TopicInput, type UpdateGoal, type UpdateMe, LearningResults, PictureAnswer, RunCosts, type AskPicture } from '@doneloop/shared';
import { z, type ZodType } from 'zod';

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
      // A recording carries its own type.
      headers: body === undefined || body instanceof FormData || body instanceof Blob ? {} : { 'content-type': 'application/json' },
      body: body === undefined || body instanceof FormData || body instanceof Blob ? body : JSON.stringify(body),
    });
  } catch {
    throw new ApiError('Cannot reach DoneLoop. Check your connection and try again.', 'OFFLINE', true);
  }
  const data: unknown = await res.json().catch(() => null);
  if (!res.ok) {
    const e = ErrorBody.safeParse(data);
    // Signed out here or in another tab: back to the front page, which never asks for a session itself.
    // The same when the account was stopped or given a new password meanwhile: the start page explains what to do.
    if (e.success && ['UNAUTHENTICATED', 'PASSWORD_CHANGE', 'PAUSED'].includes(e.data.error.code)) window.location.assign('/');
    if (e.success) throw new ApiError(e.data.error.message, e.data.error.code, e.data.error.retryable, e.data.error.correlationId);
    throw new ApiError('The DoneLoop server is not responding. Try again shortly.', 'UNAVAILABLE', true);
  }
  return schema.parse(data);
}

const Empty = z.object({});
export const api = {
  changePassword: (body: ChangePassword) => call(Me, 'POST', '/auth/password', body),
  aiPrices: () => call(AiPriceSettings, 'GET', '/super/ai-prices'),
  saveAiPrices: (body: SaveAiPrices) => call(AiPriceSettings, 'PUT', '/super/ai-prices', body),
  platform: () => call(Platform, 'GET', '/super/institutes'),
  createInstitute: (body: NewInstitute) => call(InstituteRow, 'POST', '/super/institutes', body),
  instituteDetail: (id: string) => call(InstituteDetail, 'GET', `/super/institutes/${id}`),
  editInstitute: (id: string, body: EditInstitute) => call(InstituteRow, 'PATCH', `/super/institutes/${id}`, body),
  addPerson: (id: string, body: NewPerson) => call(NewLogin, 'POST', `/super/institutes/${id}/people`, body),
  resetPerson: (id: string, person: string) => call(NewLogin, 'POST', `/super/institutes/${id}/people/${person}/password`),
  removePerson: (id: string, person: string) => call(Empty, 'DELETE', `/super/institutes/${id}/people/${person}`),
  myInstitute: () => call(MyInstitute, 'GET', '/institute'),
  students: async () => (await call(PersonList, 'GET', '/institute/people')).items,
  addStudent: (body: AddStudent) => call(NewLogin, 'POST', '/institute/people', body),
  addStudents: (people: NewStudent[], groupId: string | null) => call(NewLogins, 'POST', '/institute/people/list', { people, groupId }),
  resetStudent: (person: string) => call(NewLogin, 'POST', `/institute/people/${person}/password`),
  removeStudent: (person: string) => call(Empty, 'DELETE', `/institute/people/${person}`),
  moveStudents: (body: MovePeople) => call(Empty, 'POST', '/institute/people/move', body),
  groups: async () => (await call(GroupList, 'GET', '/institute/groups')).items,
  addGroup: (body: SaveGroup) => call(Group, 'POST', '/institute/groups', body),
  renameGroup: (id: string, body: SaveGroup) => call(Group, 'PATCH', `/institute/groups/${id}`, body),
  deleteGroup: (id: string) => call(Empty, 'DELETE', `/institute/groups/${id}`),
  newJoinLink: () => call(MyInstitute, 'POST', '/institute/link'),
  activity: async () => (await call(ActivityList, 'GET', '/institute/activity')).items,
  class: async () => (await call(ClassReports, 'GET', '/institute/class')).items,
  courses: async () => (await call(CourseList, 'GET', '/institute/courses')).items,
  suggestTopics: async (body: SuggestTopics) => (await call(TopicList, 'POST', '/institute/courses/suggest', body)).topics,
  createCourse: (body: SaveCourse) => call(Course, 'POST', '/institute/courses', body),
  saveCourse: (id: string, body: SaveCourse) => call(Course, 'PUT', `/institute/courses/${id}`, body),
  deleteCourse: (id: string) => call(Empty, 'DELETE', `/institute/courses/${id}`),
  publishCourse: (id: string) => call(Course, 'POST', `/institute/courses/${id}/publish`),
  openCourses: async () => (await call(OpenCourseList, 'GET', '/courses')).items,
  startCourse: (id: string, body: StartCourse) => call(Goal, 'POST', `/courses/${id}/start`, body),
  invitation: (token: string) => call(InstituteName, 'GET', `/join/${encodeURIComponent(token)}`),
  join: (token: string) => call(Empty, 'POST', `/join/${encodeURIComponent(token)}`),
  leaveInstitute: () => call(Empty, 'DELETE', '/join'),
  preferences: () => call(Preferences, 'GET', '/learner/preferences'),
  savePreferences: (body: Preferences) => call(Preferences, 'PUT', '/learner/preferences', body),
  concepts: async () => (await call(ConceptList, 'GET', '/learner/concepts')).items,
  results: () => call(LearningResults, 'GET', '/learner/results'),
  goal: async () => (await call(MaybeGoal, 'GET', '/goal')).goal,
  createGoal: (body: CreateGoal) => call(Goal, 'POST', '/goals', body),
  updateGoal: (id: string, body: UpdateGoal) => call(Goal, 'PATCH', `/goals/${id}`, body),
  saveTopics: (id: string, topics: TopicInput[]) => call(Goal, 'PUT', `/goals/${id}/topics`, { topics }),
  approveGoal: (id: string) => call(Goal, 'POST', `/goals/${id}/approve`),
  setDone: (id: string, done: boolean) => call(Goal, 'PATCH', `/sessions/${id}`, { done }),
  setPassMark: (id: string, passMark: number) => call(Goal, 'PATCH', `/goals/${id}/pass-mark`, { passMark }),
  previewReplan: (id: string, body: Replan) => call(ReplanPreview, 'POST', `/goals/${id}/replan/preview`, body),
  replan: (id: string, body: Replan) => call(Goal, 'POST', `/goals/${id}/replan`, body),
  checks: async () => (await call(CheckList, 'GET', '/checks')).items,
  startCheck: (topicId: string, size: CheckSize) => call(Check, 'POST', '/checks', { topicId, size }),
  answerQuiz: (id: string, body: QuizAnswers) => call(Check, 'POST', `/checks/${id}/quiz`, body),
  talk: (id: string, body: Talk) => call(Check, 'POST', `/checks/${id}/talk`, body),
  askReview: (id: string, on: boolean) => call(Check, 'POST', `/checks/${id}/review`, { on }),
  review: (token: string) => call(ReviewSheet, 'GET', `/reviews/${encodeURIComponent(token)}`),
  decideReview: (token: string, body: SaveReview) => call(ReviewSheet, 'POST', `/reviews/${encodeURIComponent(token)}`, body),
  explain: (body: Explain) => call(Lesson, 'POST', '/checks/explain', body),
  listen: (wav: Blob) => call(Transcript, 'POST', '/speech/listen', wav),
  dictate: (wav: Blob) => call(Transcript, 'POST', '/speech/dictate', wav),
  translate: (body: Translate) => call(Translated, 'POST', '/translate', body),
  say: (body: Say) => call(Spoken, 'POST', '/speech/say', body),
  reminders: () => call(Reminders, 'GET', '/reminders'),
  saveReminders: (body: SaveReminders) => call(Reminders, 'PUT', '/reminders', body),
  sendCode: (body: SendCode) => call(Reminders, 'POST', '/reminders/code', body),
  confirmCode: (body: Confirm) => call(Reminders, 'POST', '/reminders/confirm', body),
  stopReminders: (token: string) => call(Empty, 'POST', '/reminders/stop', { token }),
  runs: async () => (await call(RunList, 'GET', '/runs')).items,
  costs: async () => (await call(RunCosts, 'GET', '/runs/costs')).items,
  run: (id: string) => call(RunDetail, 'GET', `/runs/${id}`),
  live: async () => (await call(LiveRun, 'GET', '/runs/live')).run,
  breakNext: (fault: Fault) => call(Empty, 'POST', '/runs/fault', { fault }),
  mend: () => call(Empty, 'DELETE', '/runs/fault'),
  current: async () => (await call(CurrentUser, 'GET', '/me/current')).me,
  register: (body: Register) => call(Me, 'POST', '/auth/register', body),
  login: (body: Login) => call(Me, 'POST', '/auth/login', body),
  logout: () => call(Empty, 'POST', '/auth/logout'),
  tests: async () => (await call(TestList, 'GET', '/tests')).items,
  startTest: (body: StartTest) => call(TopicTest, 'POST', '/tests', body),
  finishTest: (id: string, body: TestAnswers) => call(TopicTest, 'POST', `/tests/${id}/answers`, body),
  closeSample: () => call(CurrentUser, 'DELETE', '/sample'),
  documents: async () => (await call(DocumentList, 'GET', '/documents')).items,
  folders: async () => (await call(FolderList, 'GET', '/documents/folders')).items,
  addFolder: (name: string) => call(FolderList, 'POST', '/documents/folders', { name }),
  renameFolder: (from: string, name: string) => call(FolderList, 'PATCH', `/documents/folders/${encodeURIComponent(from)}`, { name }),
  removeFolder: (name: string) => call(FolderList, 'DELETE', `/documents/folders/${encodeURIComponent(name)}`),
  attached: async () => (await call(DocumentList, 'GET', '/documents/attached')).items,
  /** `chatOnly` is for a file that is asked about and not saved. */
  upload: (file: File, language: string, chatOnly = false, folder = '') => {
    const form = new FormData();
    if (chatOnly) form.append('chatOnly', 'yes');
    form.append('language', language);
    if (folder) form.append('folder', folder);
    form.append('file', file);
    return call(DocumentInfo, 'POST', '/documents', form);
  },
  addNote: (body: NewNote) => call(DocumentInfo, 'POST', '/documents/notes', body),
  askPicture: (id: string, body: AskPicture) => call(PictureAnswer, 'POST', `/documents/${id}/look`, body),
  retryDocument: (id: string) => call(Empty, 'POST', `/documents/${id}/retry`),
  deleteDocument: (id: string) => call(Empty, 'DELETE', `/documents/${id}`),
  findText: async (q: string) => (await call(z.object({ items: z.array(FoundText) }), 'GET', `/documents/find?q=${encodeURIComponent(q)}`)).items,
  page: (id: string, page: number) => call(DocumentPage, 'GET', `/documents/${id}/pages/${page}`),
  updateDocument: (id: string, body: UpdateDocument) => call(DocumentInfo, 'PATCH', `/documents/${id}`, body),
  assistant: (body: AskAssistant) => call(AssistantReply, 'POST', '/assistant', body),
  things: async () => (await call(ThingList, 'GET', '/assistant/things')).items,
  chats: async () => (await call(ChatInfoList, 'GET', '/chats')).items,
  startChat: (topicId: string | null) => call(ChatInfo, 'POST', '/chats', { topicId }),
  openChat: (id: string) => call(ChatLog, 'GET', `/chats/${id}`),
  noteChat: (id: string, lines: ChatNote['lines']) => call(Empty, 'POST', `/chats/${id}/notes`, { lines }),
  deleteChat: (id: string) => call(Empty, 'DELETE', `/chats/${id}`),
  answers: async () => (await call(AnswerList, 'GET', '/documents/answers')).items,
  ask: (body: Ask) => call(Answer, 'POST', '/documents/answers', body),
  me: () => call(Me, 'GET', '/me'),
  updateMe: (body: UpdateMe) => call(Me, 'PATCH', '/me', body),
  sarvam: () => call(SarvamStatus, 'GET', '/integrations/sarvam'),
  checkSarvam: () => call(SarvamStatus, 'POST', '/integrations/sarvam/check'),
};
