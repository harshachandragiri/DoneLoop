import type { OpenCourse } from '@doneloop/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { useNavigate } from 'react-router';
import { api } from '../api.ts';
import { duration, plural, shortDay, timezone } from '../format.ts';
import { DailyTime, Days } from '../pages/Goal.tsx';
import { Button, ErrorNote, Panel } from './kit.tsx';
import { useWords } from './Staff.tsx';

function Offer({ c, hasPlan }: { c: OpenCourse; hasPlan: boolean }) {
  const qc = useQueryClient();
  const go = useNavigate();
  const w = useWords();
  const one = w.course.one.toLowerCase();
  const [open, setOpen] = useState(false);
  const [dailyMinutes, setDaily] = useState(60);
  const [studyDays, setDays] = useState([1, 2, 3, 4, 5, 6]);
  const start = useMutation({
    mutationFn: () => api.startCourse(c.id, { dailyMinutes, studyDays, timezone: timezone(), replace: hasPlan }),
    onSuccess: (g) => { qc.clear(); qc.setQueryData(['goal'], g); void go('/schedule'); },
  });
  return (
    <Panel aria-label={c.title}>
      <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-3">
        <div className="min-w-0 flex-[1_1_280px]"><p className="text-sm text-mute">{`${w.course.one} from ${c.teacher ?? 'your institute'}`}</p><h2 className="text-xl font-semibold">{c.title}</h2><p className="mt-0.5 text-mute">{`${plural(c.topics.length, 'topic')}, ${duration(c.topics.reduce((n, t) => n + t.minutes, 0))} in all, due ${shortDay(c.dueOn)}`}</p></div>
        {!open && <Button onClick={() => setOpen(true)}>{`Start this ${one}`}</Button>}
      </div>
      {open && (
        <form className="mt-4 grid gap-4 border-t border-line pt-4 md:grid-cols-2" onSubmit={(e) => { e.preventDefault(); start.mutate(); }}>
          <DailyTime id={`time-${c.id}`} value={dailyMinutes} onChange={setDaily} />
          <Days value={studyDays} onChange={setDays} />
          {hasPlan && <p role="note" className="rounded-xl bg-warn-tint p-4 md:col-span-2"><strong>You already have a plan.</strong>{` Starting this ${one} replaces it, because there is one plan at a time.`}</p>}
          {start.error && <div className="md:col-span-2"><ErrorNote error={start.error} /></div>}
          <div className="flex flex-wrap gap-3 md:col-span-2"><Button type="submit" busy={start.isPending} disabled={!studyDays.length}>{hasPlan ? 'Replace my plan and start' : 'Start'}</Button><Button kind="secondary" onClick={() => setOpen(false)}>Cancel</Button></div>
        </form>
      )}
    </Panel>
  );
}
/** Courses of the student's institute that their present plan was not made from. */
export function CourseOffers({ hasPlan }: { hasPlan: boolean }) {
  const me = useQuery({ queryKey: ['me'], queryFn: api.me }).data;
  const list = useQuery({ queryKey: ['open-courses'], queryFn: api.openCourses, enabled: Boolean(me?.institute) }).data ?? [];
  // Someone who is in the middle of a course is not asked to leave it for another one.
  if (list.some((c) => c.current)) return null;
  return list.map((c) => <Offer key={c.id} c={c} hasPlan={hasPlan} />);
}
