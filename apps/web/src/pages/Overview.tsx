import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router';
import { api } from '../api.ts';
import { ErrorNote, PageHeader, Panel } from '../ui/kit.tsx';

const EMPTY_VESSELS = 14;

export function Overview() {
  const me = useQuery({ queryKey: ['me'], queryFn: api.me });
  return (
    <>
      <PageHeader title="Finished isn't the same as understood">DoneLoop shows what you have proven you understand, topic by topic.</PageHeader>
      {me.error && <ErrorNote error={me.error} onRetry={() => void me.refetch()} />}
      <Panel aria-labelledby="empty">
        <div aria-hidden="true" className="flex h-40 items-end gap-1.5 sm:h-52 sm:gap-2">
          {Array.from({ length: EMPTY_VESSELS }, (_, i) => (
            <span key={i} className="h-full min-w-0 flex-1 rounded-t rounded-b-2xl border-[1.5px] border-t-[3px] border-dashed border-line bg-well" />
          ))}
        </div>
        <h2 id="empty" className="mt-5 text-xl font-semibold">Your topics will fill these vessels</h2>
        <p className="mt-1 max-w-[62ch] text-mute">Each one fills only when you prove you understand the topic, by quiz or by teaching it back. Goal setup is the next thing being built.</p>
        <Link to="/settings" className="mt-4 inline-flex min-h-11 items-center rounded-xl bg-accent px-4.5 font-semibold text-on-accent">Check the AI connection</Link>
      </Panel>
    </>
  );
}
