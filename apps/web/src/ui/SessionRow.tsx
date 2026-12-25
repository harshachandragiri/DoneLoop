import type { Session } from '@doneloop/shared';
import { duration, shortDay } from '../format.ts';

export function SessionRow({ session, title, showDay = false, busy, onChange }: { session: Session; title: string; showDay?: boolean; busy: boolean; onChange: (done: boolean) => void }) {
  return (
    <li className="border-t border-line first:border-0">
      <label className="flex min-h-14 cursor-pointer items-center gap-3 py-2">
        <input type="checkbox" className="tick size-5.5 shrink-0" checked={session.done} disabled={busy} onChange={(e) => onChange(e.target.checked)} />
        <span className="min-w-0 flex-1">
          <span className={`block font-semibold ${session.done ? 'text-mute line-through' : ''}`}>{title}</span>
          <span className="text-sm text-mute">{session.kind === 'learn' ? 'Learn and practise' : 'Quick revision'}{showDay && `, ${shortDay(session.day)}`}</span>
        </span>
        <span className="text-sm whitespace-nowrap text-mute">{duration(session.minutes)}</span>
      </label>
    </li>
  );
}
