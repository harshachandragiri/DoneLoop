import { useMutation, useQuery } from '@tanstack/react-query';
import { api } from '../api.ts';
import { Button } from './kit.tsx';

/** A full reload drops everything cached for the other learner. */
const restart = () => window.location.assign('/');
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
