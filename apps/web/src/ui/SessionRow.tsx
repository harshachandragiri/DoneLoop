import { duration, shortDay } from '../format.ts';
import type { Study } from '../study.ts';

export const Num = ({ n }: { n: number }) => <span aria-hidden="true" className="num">{n}</span>;

export function SessionRow({ study, showDay = false, inTopic = false, busy, onChange }: { study: Study; showDay?: boolean; /** Under its topic's name, the day matters more than the title. */ inTopic?: boolean; busy: boolean; onChange: (done: boolean) => void }) {
  return (
    <li className="border-t border-line first:border-0">
      <label className="flex min-h-14 cursor-pointer items-center gap-3 py-2">
        <input type="checkbox" className="tick size-5.5 shrink-0" checked={study.done} disabled={busy} onChange={(e) => onChange(e.target.checked)} />
        {!inTopic && <Num n={study.number} />}
        <span className="min-w-0 flex-1">
          <span className={`block font-semibold ${study.done ? 'text-mute line-through' : ''}`}>{inTopic ? shortDay(study.day) : study.title}</span>
          <span className="text-sm text-mute">{study.kind === 'learn' ? 'Learn and practise' : 'Quick revision'}{showDay && `, ${shortDay(study.day)}`}</span>
        </span>
        <span className="text-sm whitespace-nowrap text-mute">{duration(study.minutes)}</span>
      </label>
    </li>
  );
}
