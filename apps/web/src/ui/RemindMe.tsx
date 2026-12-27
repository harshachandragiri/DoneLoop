import type { Goal } from '@doneloop/shared';
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { Link } from 'react-router';
import { api } from '../api.ts';
import { calendar, save } from '../download.ts';
import { Button, Icon, Panel } from './kit.tsx';

const KEY = 'dl-no-reminder';
const refused = (goal: string) => {
  try {
    return localStorage.getItem(KEY) === goal;
  } catch {
    return false;
  }
};

/** Shown to someone who has just begun or has missed days, and has no reminder yet. One "No thanks" lasts for the whole goal. */
export function RemindMe({ goal }: { goal: Goal }) {
  const r = useQuery({ queryKey: ['reminders'], queryFn: api.reminders }).data;
  const [gone, setGone] = useState(() => refused(goal.id));
  const missed = goal.sessions.some((s) => s.day < goal.today && !s.done);
  const fresh = !goal.sessions.some((s) => s.done);
  if (!r || gone || !(missed || fresh) || r.email.on || r.whatsapp.on) return null;
  const can = r.email.connected || r.whatsapp.connected;
  return (
    <Panel aria-labelledby="remind" className="flex flex-wrap items-center justify-between gap-x-6 gap-y-3">
      <div className="min-w-0 flex-[1_1_280px]">
        <h2 id="remind" className="text-lg font-semibold">{missed ? 'Some days were missed. A reminder can help' : 'Want a reminder on study days?'}</h2>
        <p className="mt-0.5 text-[15px] text-mute">{can ? 'One message a day at your time, only when there is something to do.' : 'Put your study days in the calendar you already use.'}</p>
      </div>
      <div className="flex flex-wrap gap-3">
        {can ? <Link to="/settings?tab=reminders" className="inline-flex min-h-11 items-center rounded-xl bg-accent px-4.5 text-[15px] font-semibold text-on-accent">Set up a reminder</Link> : <Button onClick={() => save('doneloop-schedule.ics', 'text/calendar', calendar(goal))}><Icon name="calendar" size={18} />Get the calendar file</Button>}
        <Button kind="secondary" onClick={() => {
          setGone(true);
          try {
            localStorage.setItem(KEY, goal.id);
          } catch {
            // Storage can be blocked. It stays away for this visit.
          }
        }}>No thanks</Button>
      </div>
    </Panel>
  );
}
