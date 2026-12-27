import { WORDS } from '@doneloop/shared';
import { useMutation, useQuery } from '@tanstack/react-query';
import { Link, useParams } from 'react-router';
import { api } from '../api.ts';
import { Button, ErrorNote, PageHeader, Panel, Skeleton } from '../ui/kit.tsx';
import { kindOf } from '../ui/Staff.tsx';

/** Joining is a choice, so what the teacher will see comes before the button. */
export function JoinPage() {
  const { token = '' } = useParams();
  const me = useQuery({ queryKey: ['me'], queryFn: api.me }).data;
  const q = useQuery({ queryKey: ['invitation', token], queryFn: () => api.invitation(token), retry: false });
  const join = useMutation({ mutationFn: () => api.join(token), onSuccess: () => window.location.assign('/') });
  if (q.isPending || !me) return <Skeleton className="h-64" />;
  if (q.error) return <><PageHeader title="Join an institute" /><ErrorNote error={q.error} /></>;
  const i = q.data;
  const w = WORDS[i.kind];
  const courses = w.course.many.toLowerCase();
  return (
    <>
      <PageHeader title={`Join ${i.name}`}>{kindOf(i)}</PageHeader>
      <Panel className="max-w-[760px]">
        {me.institute ? (
          <><p className="text-lg">{me.institute.id === i.id ? `You are already in ${i.name}.` : `You are already in ${me.institute.name}. You can be in one institute at a time.`}</p><Link to={me.institute.id === i.id ? '/' : '/settings'} className="mt-3 inline-flex min-h-11 items-center font-semibold text-accent">{me.institute.id === i.id ? 'Go to Home' : 'Open Settings to leave it'}</Link></>
        ) : (
          <>
            <h2 className="text-xl font-semibold">{`What your ${w.teacher.one.toLowerCase()} will see`}</h2>
            <ul className="mt-2 list-disc pl-5"><li>Your name, email and when you last used DoneLoop</li><li>{`For their ${courses}: your scores, study time, and the ideas you are weak on`}</li></ul>
            <h2 className="mt-5 text-xl font-semibold">What stays private</h2>
            <ul className="mt-2 list-disc pl-5"><li>Your chats, notes and documents</li><li>What you write or say in a check</li><li>{`Any plan that is not from their ${courses}`}</li></ul>
            <p className="mt-4 text-mute">You can leave at any time in Settings. Your work stays with you.</p>
            {join.error && <div className="mt-3"><ErrorNote error={join.error} /></div>}
            <div className="mt-4 flex flex-wrap gap-3"><Button busy={join.isPending || join.isSuccess} onClick={() => join.mutate()}>Agree and join</Button><Link to="/" className="inline-flex min-h-11 items-center rounded-xl border border-line bg-well px-4.5 font-semibold">Not now</Link></div>
          </>
        )}
      </Panel>
    </>
  );
}
