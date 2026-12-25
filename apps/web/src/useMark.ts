import type { Goal } from '@doneloop/shared';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { api } from './api.ts';

/** Ticks at once, then settles on what the server saved. A failure puts the tick back. */
export function useMark() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (v: { id: string; done: boolean }) => api.setDone(v.id, v.done),
    onMutate: async (v) => {
      await qc.cancelQueries({ queryKey: ['goal'] });
      const before = qc.getQueryData<Goal | null>(['goal']);
      if (before) qc.setQueryData<Goal>(['goal'], { ...before, sessions: before.sessions.map((s) => (s.id === v.id ? { ...s, done: v.done } : s)) });
      return { before };
    },
    onSuccess: (g) => qc.setQueryData(['goal'], g),
    onError: (_e, _v, ctx) => qc.setQueryData(['goal'], ctx?.before),
  });
}
