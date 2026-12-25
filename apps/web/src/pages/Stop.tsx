import { useMutation } from '@tanstack/react-query';
import { useSearchParams } from 'react-router';
import { api } from '../api.ts';
import { Button, ErrorNote, PageHeader, Panel } from '../ui/kit.tsx';

/** Needs a click, because mail scanners open every link in a message. */
export function Stop() {
  const [params] = useSearchParams();
  const stop = useMutation({ mutationFn: () => api.stopReminders(params.get('t') ?? '') });
  return (
    <>
      <PageHeader title="Stop reminders" />
      <Panel>
        {stop.isSuccess ? <p role="status" className="font-semibold text-ok">Reminders are off. You can turn them on again in Settings.</p> : (
          <>
            <p className="mb-4">This turns off email and WhatsApp reminders. Your plan stays as it is.</p>
            <Button busy={stop.isPending} onClick={() => stop.mutate()}>Stop my reminders</Button>
          </>
        )}
        {stop.error && <div className="mt-4"><ErrorNote error={stop.error} /></div>}
      </Panel>
    </>
  );
}
