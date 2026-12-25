import type { DemoId } from '@doneloop/shared';
import { useMutation, useQuery } from '@tanstack/react-query';
import { useEffect } from 'react';
import { api } from '../api.ts';
import { timezone } from '../format.ts';
import { Button, ErrorNote, PageHeader } from './kit.tsx';

/** A full reload drops everything cached for the other learner. */
const restart = () => window.location.assign('/');
export function OpenSample({ who = 'asha', label = 'See a sample learner' }: { who?: DemoId; label?: string }) {
  const open = useMutation({ mutationFn: () => api.openSample(timezone(), who), onSuccess: restart });
  return (
    <>
      <Button kind="secondary" busy={open.isPending || open.isSuccess} onClick={() => open.mutate()}>{open.isPending ? 'Opening' : label}</Button>
      {open.error && <div className="mt-3"><ErrorNote error={open.error} /></div>}
    </>
  );
}
let opening = false;
/** The address /sample opens the sample learner straight away, so it can be linked. */
export function SamplePage() {
  const open = useMutation({
    mutationFn: async () => {
      if (!(await api.current())?.sample) await api.openSample(timezone());
    },
    onSuccess: restart,
    onError: () => {
      opening = false;
    },
  });
  const { mutate } = open;
  useEffect(() => {
    if (opening) return;
    opening = true;
    mutate();
  }, [mutate]);
  return (
    <>
      <PageHeader title="Sample learner">Opening three and a half weeks of made-up study, checks and documents.</PageHeader>
      {open.error && <ErrorNote error={open.error} onRetry={() => mutate()} />}
    </>
  );
}
export function SampleBanner() {
  const me = useQuery({ queryKey: ['me'], queryFn: api.me });
  const close = useMutation({ mutationFn: api.closeSample, onSuccess: restart });
  if (!me.data?.sample) return null;
  return (
    <div role="note" className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 rounded-xl border border-warn bg-warn-tint px-4 py-2.5">
      <p><strong>Sample data.</strong> {me.data.displayName} is made up. Try anything. Nothing here is kept.</p>
      <Button kind="secondary" className="print:hidden" busy={close.isPending || close.isSuccess} onClick={() => close.mutate()}>Leave the sample</Button>
      {close.error && <p role="alert" className="w-full text-bad">{close.error.message}</p>}
    </div>
  );
}
