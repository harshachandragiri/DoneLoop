import type { Goal } from '@doneloop/shared';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { api } from './api.ts';

/** Ticks at once, then settles on what the server saved. A failure puts the tick back. */
export function useMark() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (v: { ids: string[]; done: boolean }) => {
      let goal: Goal | undefined;
      for (const id of v.ids) goal = await api.setDone(id, v.done);
      return goal;
    },
    onMutate: async (v) => {
      await qc.cancelQueries({ queryKey: ['goal'] });
      const before = qc.getQueryData<Goal | null>(['goal']);
      if (before) qc.setQueryData<Goal>(['goal'], { ...before, sessions: before.sessions.map((s) => (v.ids.includes(s.id) ? { ...s, done: v.done, doneOn: v.done ? before.today : null } : s)) });
    },
    onSuccess: (g) => g && qc.setQueryData(['goal'], g),
    // Some of several may have been saved, so ask the server instead of guessing.
    onError: () => qc.invalidateQueries({ queryKey: ['goal'] }),
  });
}
