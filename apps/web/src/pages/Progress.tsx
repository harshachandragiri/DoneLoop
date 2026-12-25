import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { Link } from 'react-router';
import { api } from '../api.ts';
import { answersMd, calendar, everything, logCsv, save } from '../download.ts';
import { duration, plural, shortDay, WEEKDAYS } from '../format.ts';
import { monday, progress, step, weekday } from '../study.ts';
import { Bars, Legend, Path, Table } from '../ui/Charts.tsx';
import { Button, ErrorNote, Icon, PageHeader, Panel, Skeleton } from '../ui/kit.tsx';
import { Num } from '../ui/SessionRow.tsx';

export function Progress() {
  const q = useQuery({ queryKey: ['goal'], queryFn: api.goal });
  const docs = useQuery({ queryKey: ['documents'], queryFn: api.documents });
  const answers = useQuery({ queryKey: ['answers'], queryFn: api.answers });
  const [week, setWeek] = useState<string | null>(null);
  if (q.isPending) return <Skeleton className="h-96" />;
  if (q.error) return <ErrorNote error={q.error} onRetry={() => void q.refetch()} />;
  const goal = q.data;
  if (!goal?.sessions.length)
    return (
      <>
        <PageHeader title="Progress" />
        <Panel>
          <h2 className="text-xl font-semibold">Nothing to measure yet</h2>
          <p className="mt-1 text-mute">Daily and weekly progress appears here once you approve a plan.</p>
          <Link to={goal ? '/goal' : '/'} className="mt-4 inline-flex min-h-11 items-center rounded-xl bg-accent px-4.5 font-semibold text-on-accent">{goal ? 'Review the plan' : 'Set a goal'}</Link>
        </Panel>
      </>
    );
  const p = progress(goal);
  const shown = week ?? monday(goal.today);
  const at = p.weeks.findIndex((w) => w.day === shown);
  const w = p.weeks[at]!;
  const finished = p.topics.filter((t) => t.planned && t.done >= t.planned).length;
  const facts = [
    ['This week', duration(p.week.done), `of ${duration(p.week.planned)} planned`],
    ['Against the plan', p.lead ? duration(Math.abs(p.lead)) : 'On time', p.lead > 0 ? 'ahead' : p.lead < 0 ? 'behind' : 'nothing is late'],
    ['Study days in a row', String(p.streak), 'days off do not break it'],
    ['Topics studied', `${finished} of ${p.topics.length}`, 'understanding not assessed yet'],
  ];
  const ready = docs.data && answers.data;
  const files: [string, string, boolean, () => void][] = [
    ['Progress report', 'This page as a PDF. Choose "Save as PDF" in the print window.', true, () => print()],
    ['Study log', 'Every session, planned and done, as a CSV for Excel or Sheets.', true, () => save('doneloop-study-log.csv', 'text/csv', logCsv(goal))],
    ['Calendar', 'Your schedule for Google, Apple or Outlook calendar.', true, () => save('doneloop-schedule.ics', 'text/calendar', calendar(goal))],
    ['Questions and answers', 'Your latest 30, with quotes and page numbers.', Boolean(answers.data?.length), () => save('doneloop-answers.md', 'text/markdown', answersMd(answers.data ?? []))],
    ['All my data', 'Goal, sessions, document details and answers as one JSON file.', Boolean(ready), () => save('doneloop-data.json', 'application/json', everything(goal, docs.data ?? [], answers.data ?? []))],
  ];
  return (
    <>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <PageHeader title="Progress">{goal.title}</PageHeader>
        <a href="#downloads" className="inline-flex min-h-11 items-center gap-2 rounded-xl border border-line bg-solid px-4 font-semibold print:hidden"><Icon name="download" size={18} />Download</a>
      </div>
      <Panel aria-label="Summary">
        <dl className="grid grid-cols-2 gap-x-6 gap-y-5 lg:grid-cols-4">
          {facts.map(([k, v, note]) => (
            <div key={k} className="flex min-w-0 flex-col">
              <dt className="text-sm text-mute">{k}</dt>
              <dd className="mt-1"><span className="block text-[30px] leading-tight font-bold">{v}</span><span className="text-sm text-mute">{note}</span></dd>
            </div>
          ))}
        </dl>
      </Panel>
      <Panel aria-labelledby="path">
        <h2 id="path" className="mb-3 text-xl font-semibold">{p.lead < 0 ? `${duration(-p.lead)} behind the plan` : p.lead > 0 ? `${duration(p.lead)} ahead of the plan` : 'On time with the plan'}</h2>
        <Path points={p.total} today={goal.today} />
        <Table points={p.total.filter((d) => weekday(d.day) === 0)} label={(d) => `By ${shortDay(d)}`} />
      </Panel>
      <div className="grid gap-5 lg:grid-cols-2">
        <Panel aria-labelledby="daily">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <h2 id="daily" className="text-xl font-semibold">{`Daily, ${duration(w.done)} of ${duration(w.planned)}`}</h2>
            <span className="flex items-center gap-1 print:hidden">
              <Button kind="secondary" aria-label="Previous week" className="px-3!" disabled={at <= 0} onClick={() => setWeek(step(shown, -7))}><Icon name="left" size={18} /></Button>
              <Button kind="secondary" aria-label="Next week" className="px-3!" disabled={at >= p.weeks.length - 1} onClick={() => setWeek(step(shown, 7))}><Icon name="right" size={18} /></Button>
            </span>
          </div>
          <p className="mb-2 flex flex-wrap justify-between gap-2 text-sm text-mute">{`Week of ${shortDay(shown)}`}<Legend /></p>
          <Bars name="Study by day" points={p.days.slice(at * 7, at * 7 + 7)} label={(d) => WEEKDAYS[weekday(d)]} tip={shortDay} now={goal.today} />
          <Table points={p.days.slice(at * 7, at * 7 + 7)} label={shortDay} />
        </Panel>
        <Panel aria-labelledby="weekly">
          <h2 id="weekly" className="mb-3 flex min-h-11 items-center text-xl font-semibold">Weekly</h2>
          <p className="mb-2 flex flex-wrap justify-between gap-2 text-sm text-mute">{plural(p.weeks.length, 'week')} in this plan<Legend /></p>
          <Bars name="Study by week" points={p.weeks} label={(d) => shortDay(d).split(', ')[1]} tip={(d) => `Week of ${shortDay(d)}`} now={monday(goal.today)} />
          <Table points={p.weeks} label={shortDay} />
        </Panel>
      </div>
      <Panel aria-labelledby="by-topic">
        <h2 id="by-topic" className="text-xl font-semibold">By topic</h2>
        <ol className="mt-2">
          {p.topics.map((t) => (
            <li key={t.id} className="grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-x-4 gap-y-2 border-t border-line py-3 first:border-0 md:grid-cols-[auto_minmax(0,1.2fr)_minmax(0,1fr)_120px]">
              <Num n={t.number} />
              <span className="font-semibold">{t.title}</span>
              <span aria-hidden="true" className="col-span-3 row-start-2 h-3 overflow-hidden rounded-[4px] bg-(--planned) md:col-span-1 md:row-start-auto"><span className="block h-full rounded-r-[4px] bg-(--done)" style={{ width: `${t.planned ? (100 * t.done) / t.planned : 0}%` }} /></span>
              <span className="text-right text-sm text-mute tabular-nums">{`${duration(t.done)} of ${duration(t.planned)}`}</span>
            </li>
          ))}
        </ol>
      </Panel>
      <Panel id="downloads" aria-labelledby="dl" className="print:hidden">
        <h2 id="dl" className="text-xl font-semibold">Download</h2>
        <ul className="mt-2">
          {files.map(([name, about, on, go]) => (
            <li key={name} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 border-t border-line py-3 first:border-0">
              <div className="min-w-0 flex-[1_1_240px]"><h3 className="font-semibold">{name}</h3><p className="text-[15px] text-mute">{about}</p></div>
              <Button kind="secondary" aria-label={`Download: ${name}`} disabled={!on} onClick={go}><Icon name="download" size={18} />Download</Button>
            </li>
          ))}
        </ul>
        <p className="mt-2 text-sm text-mute">Original files are on the <Link to="/documents" className="font-semibold text-accent">Documents</Link> page, on each card.</p>
      </Panel>
    </>
  );
}
