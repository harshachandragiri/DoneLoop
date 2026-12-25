import { AssistantReply, Answer, AnswerList, DocumentInfo, DocumentList, DocumentPage, ErrorBody, Goal, MaybeGoal, Me, SarvamStatus, type Ask, type AskAssistant, type UpdateDocument, type CreateGoal, type TopicInput, type UpdateGoal, type UpdateMe } from '@doneloop/shared';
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
      headers: body === undefined || body instanceof FormData ? {} : { 'content-type': 'application/json' },
      body: body === undefined || body instanceof FormData ? body : JSON.stringify(body),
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

const Empty = z.object({});
export const api = {
  goal: async () => (await call(MaybeGoal, 'GET', '/goal')).goal,
  createGoal: (body: CreateGoal) => call(Goal, 'POST', '/goals', body),
  updateGoal: (id: string, body: UpdateGoal) => call(Goal, 'PATCH', `/goals/${id}`, body),
  saveTopics: (id: string, topics: TopicInput[]) => call(Goal, 'PUT', `/goals/${id}/topics`, { topics }),
  approveGoal: (id: string) => call(Goal, 'POST', `/goals/${id}/approve`),
  setDone: (id: string, done: boolean) => call(Goal, 'PATCH', `/sessions/${id}`, { done }),
  documents: async () => (await call(DocumentList, 'GET', '/documents')).items,
  upload: (file: File, language: string) => {
    const form = new FormData();
    form.append('language', language);
    form.append('file', file);
    return call(DocumentInfo, 'POST', '/documents', form);
  },
  retryDocument: (id: string) => call(Empty, 'POST', `/documents/${id}/retry`),
  deleteDocument: (id: string) => call(Empty, 'DELETE', `/documents/${id}`),
  page: (id: string, page: number) => call(DocumentPage, 'GET', `/documents/${id}/pages/${page}`),
  updateDocument: (id: string, body: UpdateDocument) => call(DocumentInfo, 'PATCH', `/documents/${id}`, body),
  assistant: (body: AskAssistant) => call(AssistantReply, 'POST', '/assistant', body),
  answers: async () => (await call(AnswerList, 'GET', '/documents/answers')).items,
  ask: (body: Ask) => call(Answer, 'POST', '/documents/answers', body),
  me: () => call(Me, 'GET', '/me'),
  updateMe: (body: UpdateMe) => call(Me, 'PATCH', '/me', body),
  sarvam: () => call(SarvamStatus, 'GET', '/integrations/sarvam'),
  checkSarvam: () => call(SarvamStatus, 'POST', '/integrations/sarvam/check'),
};
