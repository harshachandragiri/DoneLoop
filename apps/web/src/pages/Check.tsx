import { type Check, type Explain, type Gap, type Goal, type Language, LANGUAGES, type QuizAnswers, resources, SURE, type Topic } from '@doneloop/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { ExcalidrawImperativeAPI } from '@excalidraw/excalidraw/types';
import { lazy, Suspense, useEffect, useRef, useState, type ReactNode } from 'react';
import { Link, Navigate, useNavigate, useParams, useSearchParams } from 'react-router';
import { Concepts } from '../ui/Learning.tsx';
import { api } from '../api.ts';
import { useAssist } from '../assist.tsx';
import { duration, plural, shortDay } from '../format.ts';
import { speak } from '../speech.ts';
import { progress, slugOf } from '../study.ts';
import { Button, ErrorNote, Icon, PageHeader, Panel, Pill, Skeleton } from '../ui/kit.tsx';
import { ReadIn, useTranslated } from '../ui/ReadIn.tsx';
import { ReplanPreview } from '../ui/Replan.tsx';
import { Figure } from '../ui/Figure.tsx';
import { Num } from '../ui/SessionRow.tsx';
import { HumanReview, Teaching } from '../ui/Talked.tsx';
import { Mic, ReadAloud } from '../ui/Voice.tsx';

// The board is large, so it loads only for someone who wants to draw.
const Board = lazy(() => {
  Object.assign(window, { EXCALIDRAW_ASSET_PATH: '/board/' });
  return import('../ui/Board.tsx');
});

const FIELD = 'w-full rounded-xl border border-line bg-well px-4 text-ink';
const KIND: Record<Gap['kind'], [string, 'bad' | 'warn' | 'accent']> = { sure_wrong: ['Certain, but wrong', 'bad'], wrong: ['Wrong', 'warn'], missing: ['Not explained', 'warn'], unclear: ['Unclear', 'accent'], guess: ['Lucky guess', 'accent'] };

export function PassMark({ goal }: { goal: Goal }) {
  const qc = useQueryClient();
  const [value, setValue] = useState(goal.passMark);
  const save = useMutation({ mutationFn: (n: number) => api.setPassMark(goal.id, n), onSuccess: (g) => qc.setQueryData(['goal'], g), onError: () => setValue(goal.passMark) });
  const commit = () => value !== goal.passMark && save.mutate(value);
  return (
    <div>
      <label className="font-medium">
        <span className="flex justify-between gap-3">Your pass mark<strong>{value}%</strong></span>
        <input type="range" className="mt-2 block h-11 w-full cursor-pointer accent-(--accent)" min={50} max={100} step={5} value={value} aria-valuetext={`${value}%`} onChange={(e) => setValue(Number(e.target.value))} onPointerUp={commit} onKeyUp={commit} onBlur={commit} />
      </label>
      <p className="text-sm text-mute">A topic is done only when a check reaches this. A new mark counts from the next check.</p>
      {save.error && <ErrorNote error={save.error} />}
    </div>
  );
}

type T = ReturnType<typeof progress>['topics'][number];
export const standing = (t: T): { label: string; tone: 'ok' | 'warn' | 'accent' } | null =>
  t.passed ? { label: `Proven, ${t.best}%`, tone: 'ok' } : t.best !== null ? { label: `Not yet, ${t.best}%`, tone: 'warn' } : t.planned && t.done >= t.planned ? { label: 'Ready to prove', tone: 'accent' } : null;

function Topics({ goal }: { goal: Goal }) {
  const topics = progress(goal).topics;
  return (
    <>
      <PageHeader title="Prove it">A topic is done when you can answer questions about it and explain it in your own words.</PageHeader>
      <div className="grid items-start gap-5 xl:grid-cols-[minmax(0,2fr)_minmax(280px,1fr)]">
        <Panel aria-labelledby="pick">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 id="pick" className="text-xl font-semibold">{`${topics.filter((t) => t.passed).length} of ${plural(topics.length, 'topic')} proven`}</h2>
            <Link to="/practice-test" className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-accent px-4.5 font-semibold text-on-accent">Practice test</Link>
          </div>
          <ol className="mt-2">
            {topics.map((t) => {
              const s = standing(t);
              return (
                <li key={t.id} className="flex flex-wrap items-center gap-x-4 gap-y-2 border-t border-line py-3 first:border-0">
                  <Num n={t.number} />
                  <div className="min-w-0 flex-[1_1_200px]">
                    <h3 className="font-semibold">{t.title}</h3>
                    <p className="text-sm text-mute">{t.planned ? `${duration(t.done)} of ${duration(t.planned)} studied` : 'No study time left in the plan'}</p>
                  </div>
                  {s && <Pill tone={s.tone}>{s.label}</Pill>}
                  <Link to={`/prove/${slugOf(goal, t.id)}`} aria-label={`${t.passed ? 'See' : 'Check'} ${t.title}`} className="ml-auto inline-flex min-h-11 items-center rounded-xl border border-line bg-well px-4 font-semibold">{t.passed ? 'See' : 'Check'}</Link>
                </li>
              );
            })}
          </ol>
        </Panel>
        <Panel aria-label="Pass mark">
          <PassMark key={goal.passMark} goal={goal} />
          <h2 className="mt-5 font-semibold">How a check works</h2>
          <ol className="mt-1 list-decimal pl-5 text-[15px] text-mute">
            <li className="py-1">Up to five questions. For each, you say how sure you are.</li>
            <li className="py-1">You explain the topic to an AI student, by voice or typing. It may get something wrong, so put it right.</li>
            <li className="py-1">You use the topic in one real situation. You can draw if it helps.</li>
            <li className="py-1">You see what you proved and what to prepare. The quiz and the explaining count half each.</li>
          </ol>
          <p className="mt-3 text-[15px] text-mute">Already know a topic? Prove it now and free its study time.</p>
        </Panel>
      </div>
    </>
  );
}

export function Quiz<T>({ check, submit, onSaved, label = 'Finish the quiz' }: { check: { questions: (Check['questions'][number] & { topic?: string })[] }; submit: (answers: QuizAnswers['answers']) => Promise<T>; onSaved: (c: T) => void; label?: string }) {
  const [at, setAt] = useState(0);
  const [given, setGiven] = useState<Partial<QuizAnswers['answers'][number]>[]>(() => check.questions.map(() => ({})));
  const send = useMutation({ mutationFn: () => submit(given as QuizAnswers['answers']), onSuccess: onSaved });
  const heading = useRef<HTMLHeadingElement>(null);
  const first = useRef(true);
  useEffect(() => {
    if (first.current) first.current = false;
    else heading.current?.focus();
  }, [at]);
  const q = check.questions[at]!;
  const a = given[at]!;
  const [language, setLanguage] = useState<Language | null>(null);
  const shown = useTranslated([q.question, ...q.options], language);
  const set = (v: Partial<QuizAnswers['answers'][number]>) => setGiven((all) => all.map((x, i) => (i === at ? { ...x, ...v } : x)));
  const last = at === check.questions.length - 1;
  const ready = a.choice !== undefined && a.sure !== undefined;
  return (
    <Panel aria-label="Quiz" className="max-w-[860px]">
      <div className="flex items-center gap-3">
        <p className="text-sm text-mute">{`Question ${at + 1} of ${check.questions.length}${q.topic ? `, ${q.topic}` : ''}`}</p>
        <span aria-hidden="true" className="flex flex-1 gap-1">{check.questions.map((_, i) => <span key={i} className={`h-1.5 flex-1 rounded-full ${i <= at ? 'bg-accent' : 'bg-(--planned)'}`} />)}</span>
      </div>
      <h2 ref={heading} tabIndex={-1} className="mt-4 text-[21px] leading-snug font-semibold outline-none">{shown.texts[0]}</h2>
      <div className="mt-2"><ReadIn language={language} onChange={setLanguage} status={shown.status} /></div>
      <fieldset className="m-0 mt-4 flex flex-col gap-2.5 border-0 p-0">
        <legend className="sr-only">Choose one answer</legend>
        {q.options.map((o, i) => (
          <label key={`${at}-${i}`} className="flex min-h-13 cursor-pointer items-center gap-3 rounded-xl border border-line bg-well px-4 py-3 has-checked:border-accent has-checked:bg-tint has-focus-visible:outline-3 has-focus-visible:outline-accent">
            <input type="radio" name={`q${at}`} className="size-5 shrink-0 accent-(--accent)" checked={a.choice === i} onChange={() => set({ choice: i })} />
            <span>{shown.texts[i + 1] ?? o}</span>
          </label>
        ))}
      </fieldset>
      <fieldset className="m-0 mt-5 border-0 p-0">
        <legend className="mb-2 font-semibold">How sure are you?</legend>
        <div className="grid grid-cols-3 gap-2">
          {([1, 2, 3] as const).map((n) => (
            <label key={n} className="flex min-h-12 cursor-pointer items-center justify-center rounded-xl border border-line bg-well px-2 text-center font-semibold text-mute has-checked:border-accent has-checked:bg-tint has-checked:text-ink has-focus-visible:outline-3 has-focus-visible:outline-accent">
              <input type="radio" name={`s${at}`} className="sr-only" checked={a.sure === n} onChange={() => set({ sure: n })} />
              {SURE[n]}
            </label>
          ))}
        </div>
        <p className="mt-2 text-sm text-mute">Be honest. A lucky guess counts half, and being certain but wrong is the most useful thing to find.</p>
      </fieldset>
      {send.error && <div className="mt-4"><ErrorNote error={send.error} /></div>}
      <div className="mt-5 flex gap-3">
        {at > 0 && <Button kind="secondary" onClick={() => setAt(at - 1)}>Back</Button>}
        <Button disabled={!ready} busy={send.isPending} onClick={() => (last ? send.mutate() : setAt(at + 1))}>{last ? label : 'Next question'}</Button>
      </div>
    </Panel>
  );
}

function TalkBack({ check, topic, onSaved }: { check: Check; topic: Topic; onSaved: (c: Check) => void }) {
  const [text, setText] = useState('');
  const [spoken, setSpoken] = useState(false);
  const again = check.asks !== 'explain';
  const [drawing, setDrawing] = useState(false);
  const board = useRef<ExcalidrawImperativeAPI | null>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const before = useRef(check.asks);
  useEffect(() => {
    if (before.current !== check.asks) heading.current?.focus();
    before.current = check.asks;
  }, [check.asks]);
  const send = useMutation({
    mutationFn: async () => {
      const drawn = drawing && board.current ? await (await import('../ui/Board.tsx')).snapshot(board.current) : undefined;
      return api.talk(check.id, { text: text.trim(), spoken, ...(drawn && { drawing: drawn }) });
    },
    onSuccess: (c) => {
      onSaved(c);
      setText('');
      setSpoken(false);
      // Someone who spoke hears the question. Someone who typed reads it.
      const back = c.turns.at(-1);
      if (spoken && c.status === 'talk' && back?.from === 'student') speak(back.text).catch(() => {});
    },
  });
  return (
    <Panel aria-label="Explain it back" className="max-w-[860px]">
      <p className="text-sm text-mute">Quiz finished. You see the answers at the end.</p>
      <h2 ref={heading} tabIndex={-1} className="mt-1 text-[21px] leading-snug font-semibold outline-none">{check.asks === 'apply' ? 'Now use it in a real situation' : again ? 'Your student answers back' : `Explain ${topic.title} to a student who has never heard of it`}</h2>
      {!again && <p className="mt-1 text-mute">Say what it is, why it matters, and one real example. A minute or two is enough. Your ideas count, not your grammar, accent or language.</p>}
      {check.asks === 'reply' && <p className="mt-1 text-mute">Students can misunderstand. If something is wrong, put it right and say why.</p>}
      {check.asks === 'apply' && <p className="mt-1 text-mute">Say what you would do, and why.</p>}
      {again && (
        <ol className="mt-4 flex flex-col gap-3">
          {check.turns.map((t, i) => (
            <li key={i} className={`max-w-[92%] rounded-2xl px-4 py-3 ${t.from === 'you' ? 'self-end bg-tint' : 'border border-line bg-well'}`}>
              <span className="block text-sm text-mute">{t.from === 'you' ? 'You' : 'AI student'}</span>
              <span className="block break-words whitespace-pre-wrap">{t.text}</span>
              {t.from === 'student' && <ReadAloud text={t.text} className="mt-1 flex" />}
            </li>
          ))}
        </ol>
      )}
      <div className="mt-4"><Mic disabled={send.isPending} onText={(t) => { setSpoken(true); setText((old) => `${old.trim()} ${t}`.trim()); }} /></div>
      <label className="mt-4 flex flex-col gap-1.5 font-medium">
        {again ? 'Your answer' : 'Your explanation'}
        <textarea className={`${FIELD} min-h-36 py-3 font-normal`} maxLength={6000} value={text} placeholder="Speak, or type here. You can correct the words before you send them." onChange={(e) => setText(e.target.value)} />
      </label>
      {check.asks === 'apply' && (
        <section aria-label="Drawing" className="mt-4">
          {drawing ? <Suspense fallback={<Skeleton className="h-[460px]" />}><Board onReady={(b) => { board.current = b; }} /></Suspense> : <Button kind="secondary" disabled={send.isPending} onClick={() => setDrawing(true)}>Add a drawing</Button>}
          <p className="mt-2 text-sm text-mute">{`Optional. ${check.draw ? `You could draw: ${check.draw.replace(/\.$/, '')}. ` : ''}A drawing can raise your mark and never lowers it.`}{drawing && <button type="button" className="ml-2 min-h-9 font-semibold text-accent" onClick={() => { setDrawing(false); board.current = null; }}>Remove the drawing</button>}</p>
        </section>
      )}
      {send.error && <div className="mt-3"><ErrorNote error={send.error} /></div>}
      <div className="mt-4 flex flex-wrap items-center gap-3">
        <Button busy={send.isPending} disabled={text.trim().length < 20} onClick={() => send.mutate()}>{check.asks === 'apply' ? 'Send and see my result' : 'Send'}</Button>
        <span role="status" className="text-sm text-mute">{send.isPending ? (check.asks === 'apply' ? 'Looking for each idea in your words' : 'Your student is thinking') : ''}</span>
      </div>
    </Panel>
  );
}

const saved = (): Explain['language'] => {
  try {
    const l = localStorage.getItem('dl-language');
    return l && l in LANGUAGES ? (l as Explain['language']) : 'en-IN';
  } catch {
    return 'en-IN';
  }
};
/** After a check that was not passed: the weak idea, where it really starts, and up to three things to do about it. */
function NextStep({ goal, topic, first, busy, onLearn }: { goal: Goal; topic: Topic; first: string; busy: boolean; onLearn: (about: string) => void }) {
  const qc = useQueryClient();
  const go = useNavigate();
  const all = useQuery({ queryKey: ['concepts'], queryFn: api.concepts }).data ?? [];
  const weak = all.find((c) => c.topicId === topic.id && c.state === 'weak');
  const from = all.find((c) => c.id === weak?.startsAt);
  const back = from && from.topicId !== topic.id ? goal.topics.find((t) => t.id === from.topicId) : undefined;
  const about = (from && !back ? from : weak)?.name ?? first;
  const practise = useMutation({
    mutationFn: () => api.startTest({ topicIds: [topic.id], perTopic: 3 }),
    onSuccess: async (t) => {
      await qc.invalidateQueries({ queryKey: ['tests'] });
      void go(`/practice-test?id=${t.id}`);
    },
  });
  return (
    <section aria-labelledby="next-step" className="mb-6 rounded-xl border border-accent p-4 sm:p-5">
      <h2 id="next-step" className="text-xl font-semibold">What to do next</h2>
      <p className="mt-1">{back ? <>{`${weak!.name} rests on `}<strong>{from!.name}</strong>{` from ${back.title}, and that is weak too. Start there.`}</> : <>Start with <strong>{about}</strong>.</>}</p>
      <div className="mt-3 flex flex-wrap gap-3">
        {back && <Link to={`/prove/${slugOf(goal, back.id)}`} className="inline-flex min-h-11 items-center rounded-xl bg-accent px-4.5 text-[15px] font-semibold text-on-accent">{`Go back to ${back.title}`}</Link>}
        <Button kind={back ? 'secondary' : 'primary'} busy={busy} disabled={practise.isPending} onClick={() => onLearn(about)}>{busy ? 'Writing' : 'Learn it now'}</Button>
        <Button kind="secondary" busy={practise.isPending} onClick={() => practise.mutate()}>{practise.isPending ? 'Writing your questions' : 'Practise with 3 questions'}</Button>
      </div>
      {practise.error && <div className="mt-3"><ErrorNote error={practise.error} /></div>}
    </section>
  );
}

/** What to prepare, then the learner decides how. */
function Prepare({ goal, topic, gaps, onStart, starting, label }: { goal: Goal; topic: Topic; gaps: Gap[]; onStart: () => void; starting: boolean; label: string }) {
  const [language, setLanguage] = useState(saved);
  const [about, setAbout] = useState<string | null>(gaps[0]?.about ?? null);
  const [extra, setExtra] = useState<number | null>(null);
  const [added, setAdded] = useState(false);
  const lesson = useMutation({ mutationFn: (need: string | null) => api.explain({ topicId: topic.id, about: need?.slice(0, 300) ?? null, language }) });
  const before = topic.requires.map((r) => goal.topics[r]!).filter((t) => !t.passed);
  const ask = (need: string | null) => {
    setAbout(need);
    lesson.mutate(need);
  };
  return (
    <Panel aria-labelledby="prepare">
      {gaps.length > 0 && !topic.passed && <NextStep goal={goal} topic={topic} first={gaps[0]!.about} busy={lesson.isPending} onLearn={ask} />}
      <h2 id="prepare" className="text-xl font-semibold">{gaps.length ? 'Prepare these first' : 'What you need for this topic'}</h2>
      {gaps.length ? (
        <ul className="mt-2">
          {gaps.map((g, i) => (
            <li key={i} className="flex flex-wrap items-start gap-x-4 gap-y-2 border-t border-line py-3 first:border-0">
              <div className="min-w-0 flex-[1_1_260px]">
                <p className="flex flex-wrap items-center gap-2 font-semibold">{g.about}<Pill tone={KIND[g.kind][1]}>{KIND[g.kind][0]}</Pill></p>
                <p className="mt-0.5 text-[15px] text-mute">{g.detail}</p>
              </div>
              <Button kind="secondary" aria-label={`Explain ${g.about}`} disabled={lesson.isPending} onClick={() => ask(g.about)}>Explain</Button>
            </li>
          ))}
        </ul>
      ) : (
        <ul className="mt-2 list-disc pl-5">
          <li className="py-1">{topic.objective}</li>
          {before.map((t) => <li key={t.id} className="py-1">Builds on <Link className="font-semibold text-accent" to={`/prove/${slugOf(goal, t.id)}`}>{t.title}</Link>, which is not proven yet</li>)}
        </ul>
      )}

      <h3 className="mt-6 text-lg font-semibold">How do you want to continue?</h3>
      <div className="mt-3 grid gap-5 lg:grid-cols-3">
        <section aria-label="Help from AI" className="flex flex-col items-start gap-3 rounded-xl border border-line bg-well p-4">
          <h4 className="font-semibold">Let the AI explain it</h4>
          <label className="flex w-full flex-col gap-1 text-[15px]">
            Language
            <select className={`${FIELD} h-11 bg-solid`} value={language} onChange={(e) => {
              const l = e.target.value as Explain['language'];
              setLanguage(l);
              try {
                localStorage.setItem('dl-language', l);
              } catch {
                // Storage can be blocked. The choice still holds for this visit.
              }
            }}>
              {Object.entries(LANGUAGES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
            </select>
          </label>
          <Button className="mt-auto" busy={lesson.isPending} onClick={() => ask(gaps.length ? about : null)}>{lesson.isPending ? 'Writing' : 'Explain it to me'}</Button>
        </section>
        <section aria-label="Resources" className="rounded-xl border border-line bg-well p-4">
          <h4 className="font-semibold">Find resources</h4>
          <ul className="mt-1">
            {resources(topic.title, gaps.length ? about ?? undefined : undefined).map((r) => <li key={r.to}><a href={r.to} target="_blank" rel="noreferrer" className="inline-flex min-h-11 items-center font-semibold text-accent">{r.label}</a></li>)}
            <li><Link to="/documents" className="inline-flex min-h-11 items-center font-semibold text-accent">Ask my documents</Link></li>
          </ul>
          <p className="text-sm text-mute">These open a search, so you choose what to trust.</p>
        </section>
        <section aria-label="Practice time" className="flex flex-col items-start gap-3 rounded-xl border border-line bg-well p-4">
          <h4 className="font-semibold">Add practice to my plan</h4>
          {added ? <p role="status" className="text-ok">Added. <Link to="/schedule" className="font-semibold underline">See the schedule</Link></p> : topic.passed ? <p className="text-[15px] text-mute">This topic is already proven.</p> : (
            <>
              <p className="text-[15px] text-mute">DoneLoop moves the rest of your plan to make room.</p>
              <div className="mt-auto flex flex-wrap gap-2">{[30, 60, 120].map((m) => <Button key={m} kind="secondary" aria-pressed={extra === m} className={extra === m ? 'border-accent!' : ''} onClick={() => setExtra(m)}>{duration(m)}</Button>)}</div>
            </>
          )}
        </section>
      </div>
      {extra && !added && <div className="mt-5 rounded-xl border border-accent p-4"><ReplanPreview goal={goal} change={{ extra: [{ topicId: topic.id, minutes: extra }] }} accept={`Add ${duration(extra)}`} onDone={() => setAdded(true)} onCancel={() => setExtra(null)} /></div>}
      {lesson.error && <div className="mt-5"><ErrorNote error={lesson.error} /></div>}
      {lesson.data && (
        <article className="mt-5 rounded-xl border border-line p-4 sm:p-5">
          <div className="flex flex-wrap items-center justify-between gap-x-4"><h4 className="text-lg font-semibold">{about ?? topic.title}</h4><ReadAloud key={lesson.data.text} text={lesson.data.text} language={language} /></div>
          <p className="mt-1 max-w-[68ch] whitespace-pre-line">{lesson.data.text}</p>
          {lesson.data.chart && <Figure data={lesson.data.chart} />}
          <p className="mt-3 text-sm text-mute">Written by AI. It can be wrong, so check anything important.</p>
          {lesson.data.read.length > 0 && (
            <>
              <h5 className="mt-4 font-semibold">Closest pages in your documents</h5>
              <ul>{lesson.data.read.map((r, i) => <li key={i} className="py-1.5 text-[15px]"><span className="font-medium">{`${r.documentName}, page ${r.page}`}</span><span className="line-clamp-2 text-mute">{r.quote}</span></li>)}</ul>
            </>
          )}
        </article>
      )}
      <div className="mt-6 border-t border-line pt-5"><Button busy={starting} onClick={onStart}>{starting ? 'Writing your questions' : label}</Button></div>
    </Panel>
  );
}

/** Never 0% or 100%: the model is an opinion, not a proof. */
function Second({ sure }: { sure: number }) {
  const n = Math.min(99, Math.max(1, Math.round(sure * 100)));
  return (
    <div className="mt-2 flex items-center gap-3 text-sm text-mute">
      <span aria-hidden="true" className="h-1.5 w-24 shrink-0 overflow-hidden rounded-full bg-(--planned)"><span className="block h-full rounded-full bg-accent" style={{ width: `${n}%` }} /></span>
      {`Second opinion: ${n}% sure you explained this`}
    </div>
  );
}

function Result({ check, goal, topic, next }: { check: Check; goal: Goal; topic: Topic; next: ReactNode }) {
  const [free, setFree] = useState(false);
  const r = check.review!;
  const left = goal.sessions.filter((s) => s.topicId === topic.id && s.kind === 'learn' && !s.done).reduce((n, s) => n + s.minutes, 0);
  return (
    <>
      <Panel aria-label="Result">
        <div className="grid items-center gap-x-10 gap-y-5 md:grid-cols-[auto_minmax(0,1fr)]">
          <p className="text-[72px] leading-[0.85] font-bold tracking-[-0.03em]">{check.score}%</p>
          <div>
            <h2 className="text-xl font-semibold">{check.passed ? `${topic.title} is proven` : 'Not yet. You now know exactly what to prepare'}</h2>
            <div aria-hidden="true" className="relative mt-4 mb-8 h-3 rounded-full bg-(--planned)">
              <span className={`absolute inset-y-0 left-0 rounded-full ${check.passed ? 'bg-(--proven)' : 'bg-warn'}`} style={{ width: `${check.score}%` }} />
              <span className="absolute -inset-y-1.5 w-0.5 bg-ink" style={{ left: `${check.passMark}%` }} />
              <span className="absolute top-full mt-1.5 -translate-x-1/2 text-[13px] whitespace-nowrap text-mute" style={{ left: `min(${check.passMark}%, calc(100% - 3rem))` }}>{`Pass mark ${check.passMark}%`}</span>
            </div>
            <p className="text-mute">{`Quiz ${check.quizScore}%, explaining ${check.talkScore}%. ${check.finishedOn ? shortDay(check.finishedOn) : ''}`}</p>
          </div>
        </div>
        <p className="mt-4 max-w-[70ch] border-t border-line pt-4">{r.feedback}</p>
        {check.passed && left > 0 && !free && <div className="mt-4 flex flex-wrap items-center gap-3"><Button onClick={() => setFree(true)}>{`Free up ${duration(left)} in my plan`}</Button><span className="text-sm text-mute">You proved it early, so its study time can go.</span></div>}
        {check.passed && left > 0 && free && <div className="mt-4 rounded-xl border border-accent p-4"><ReplanPreview goal={goal} change={{}} accept="Update my plan" onDone={() => setFree(false)} onCancel={() => setFree(false)} /></div>}
      </Panel>
      {next}
      <Teaching review={r} />
      <div className="grid items-start gap-5 xl:grid-cols-2">
        <Panel aria-labelledby="points">
          <h2 id="points" className="text-xl font-semibold">{`Explaining: ${r.points.filter((p) => p.covered === 'yes').length} of ${plural(r.points.length, 'idea')} shown`}</h2>
          <ul className="mt-2">
            {r.points.map((p, i) => (
              <li key={i} className="border-t border-line py-3 first:border-0">
                <p className="flex flex-wrap items-start justify-between gap-2 font-semibold"><span className="min-w-0 flex-1">{p.point}</span><Pill tone={p.covered === 'yes' ? 'ok' : p.covered === 'partly' ? 'accent' : 'warn'}>{{ yes: 'Shown', partly: 'Partly', no: 'Missing' }[p.covered]}</Pill></p>
                {p.quote && <p className="mt-1 text-[15px] text-mute">{`You said: “${p.quote}”`}</p>}
                {typeof p.sure === 'number' && <Second sure={p.sure} />}
              </li>
            ))}
          </ul>
          <details className="mt-2"><summary className="min-h-11 cursor-pointer py-2 font-semibold text-accent">Read the whole conversation</summary><ul>{check.turns.map((t, i) => <li key={i} className="border-t border-line py-2 text-[15px]"><span className="text-mute">{t.from === 'you' ? `You${t.spoken ? ', spoken' : ''}` : 'AI student'}</span><br />{t.text}</li>)}</ul></details>
        </Panel>
        <Panel aria-labelledby="answers">
          <h2 id="answers" className="text-xl font-semibold">{`Quiz: ${r.questions.filter((q) => q.choice === q.correct).length} of ${r.questions.length} right`}</h2>
          <ol className="mt-2">
            {r.questions.map((q, i) => {
              const right = q.choice === q.correct;
              return (
                <li key={i} className="border-t border-line py-3 first:border-0">
                  <p className="flex flex-wrap items-start justify-between gap-2 font-semibold"><span className="min-w-0 flex-1">{q.question}</span><Pill tone={right ? 'ok' : q.sure === 3 ? 'bad' : 'warn'}>{`${right ? 'Right' : 'Wrong'}, ${SURE[q.sure as 1 | 2 | 3].toLowerCase()}`}</Pill></p>
                  {!right && <p className="mt-1 text-[15px] text-mute">{`You chose: ${q.options[q.choice]}`}</p>}
                  <p className="mt-1 text-[15px]">{`${right ? 'Your answer' : 'Right answer'}: ${q.options[q.correct]}`}</p>
                  <p className="mt-1 text-[15px] text-mute">{q.why}</p>
                  {q.citation && <p className="mt-1 text-sm text-mute">{`“${q.citation.quote}” ${q.citation.documentName}, page ${q.citation.page}`}</p>}
                </li>
              );
            })}
          </ol>
        </Panel>
      </div>
    </>
  );
}

function TopicChat({ topicId }: { topicId: string }) {
  const { topicChat, busy } = useAssist();
  const open = useMutation({ mutationFn: topicChat });
  return (
    <>
      <Button kind="secondary" className="mt-3" busy={open.isPending} disabled={Boolean(busy)} onClick={() => open.mutate(topicId)}><Icon name="chat" size={18} />Ask about this topic</Button>
      {open.error && <div className="mt-3"><ErrorNote error={open.error} /></div>}
    </>
  );
}

function CheckTopic({ goal, topic }: { goal: Goal; topic: Topic }) {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ['checks'], queryFn: api.checks });
  const [unsure, setUnsure] = useState(false);
  const at = useParams().step;
  const me = useQuery({ queryKey: ['me'], queryFn: api.me }).data;
  const keep = (c: Check) => {
    qc.setQueryData<Check[]>(['checks'], (old) => [...(old ?? []).filter((x) => x.id !== c.id), c]);
    if (c.status === 'finished') for (const key of ['goal', 'concepts', 'results']) void qc.invalidateQueries({ queryKey: [key] });
    window.scrollTo(0, 0);
  };
  const start = useMutation({ mutationFn: () => api.startCheck(topic.id), onSuccess: keep });
  if (q.isPending) return <Skeleton className="h-96" />;
  if (q.error) return <ErrorNote error={q.error} onRetry={() => void q.refetch()} />;
  const mine = q.data.filter((c) => c.topicId === topic.id);
  const open = mine.find((c) => c.status !== 'finished');
  const last = mine.filter((c) => c.status === 'finished').at(-1);
  const go = () => start.mutate();
  // The address follows the check, so a refresh or a shared bookmark opens the same step.
  const step = open ? (open.status === 'quiz' ? 'quiz' : 'explain') : last ? 'result' : undefined;
  const here = `/prove/${slugOf(goal, topic.id)}`;
  if (step !== at) return <Navigate to={step ? `${here}/${step}` : here} replace />;
  return (
    <>
      <div>
        <Link to="/prove" className="inline-flex min-h-11 items-center gap-1 font-semibold text-accent"><Icon name="left" size={18} />All topics</Link>
        <PageHeader title={topic.title}>{topic.objective}</PageHeader>
        <TopicChat topicId={topic.id} />
      </div>
      {start.error && <ErrorNote error={start.error} onRetry={go} />}
      {start.isPending && <p role="status" className="text-mute">Writing new questions, then solving them again to check the answers. This can take up to a minute.</p>}
      {open?.status === 'quiz' && <Quiz key={open.id} check={open} submit={(answers) => api.answerQuiz(open.id, { answers })} onSaved={keep} />}
      {open?.status === 'talk' && <TalkBack key={open.id} check={open} topic={topic} onSaved={keep} />}
      {!open && last && (
        <Result key={last.id} check={last} goal={goal} topic={topic} next={last.passed && !last.gaps.length ? <Button kind="secondary" className="self-start" busy={start.isPending} onClick={go}>Try new questions</Button> : <Prepare key={`p${last.id}`} goal={goal} topic={topic} gaps={last.gaps} onStart={go} starting={start.isPending} label="Try again with new questions" />} />
      )}
      {!open && last && <Concepts goal={goal} topic={topic} />}
      {!open && last && <HumanReview key={`h${last.id}`} check={last} onSaved={keep} sample={Boolean(me?.sample)} />}
      {!open && !last && (
        <Panel aria-labelledby="ready" className="max-w-[860px]">
          <h2 id="ready" className="text-xl font-semibold">How ready do you feel?</h2>
          <p className="mt-1 text-mute">{`Up to five questions, then you explain it back. About 10 minutes. You need ${goal.passMark}% to pass.`}</p>
          <div className="mt-4 flex flex-wrap gap-3">
            <Button busy={start.isPending} onClick={go}>{start.isPending ? 'Writing your questions' : "I'm ready"}</Button>
            <Button kind="secondary" aria-expanded={unsure} disabled={start.isPending} onClick={() => setUnsure(true)}>I'm not sure yet</Button>
          </div>
        </Panel>
      )}
      {!open && !last && unsure && <Prepare goal={goal} topic={topic} gaps={[]} onStart={go} starting={start.isPending} label="I'm ready now" />}
    </>
  );
}

export function CheckPage() {
  const goal = useQuery({ queryKey: ['goal'], queryFn: api.goal });
  const [params] = useSearchParams();
  const name = useParams().topic;
  if (goal.isPending) return <Skeleton className="h-96" />;
  if (goal.error) return <ErrorNote error={goal.error} onRetry={() => void goal.refetch()} />;
  const g = goal.data;
  if (g?.status !== 'active')
    return (
      <>
        <PageHeader title="Prove it" />
        <Panel>
          <h2 className="text-xl font-semibold">Nothing to prove yet</h2>
          <p className="mt-1 text-mute">Once you approve a plan, you can check each topic here.</p>
          <Link to={g ? '/plan' : '/'} className="mt-4 inline-flex min-h-11 items-center rounded-xl bg-accent px-4.5 font-semibold text-on-accent">{g ? 'Review the plan' : 'Set a goal'}</Link>
        </Panel>
      </>
    );
  const old = g.topics.find((t) => t.id === params.get('topic'));
  if (old) return <Navigate to={`/prove/${slugOf(g, old.id)}`} replace />;
  const topic = g.topics.find((t) => slugOf(g, t.id) === name);
  if (name && !topic) return <Navigate to="/prove" replace />;
  return topic ? <CheckTopic key={topic.id} goal={g} topic={topic} /> : <Topics goal={g} />;
}

/** Studied but not proven: the next thing to do is a check. */
export function ReadyToProve({ goal }: { goal: Goal }) {
  const ready = progress(goal).topics.filter((t) => !t.passed && t.planned && t.done >= t.planned);
  if (!ready.length) return null;
  return (
    <Panel aria-labelledby="to-prove" className="border-accent!">
      <h2 id="to-prove" className="text-xl font-semibold">Studied. Now prove it</h2>
      <ul className="mt-1">
        {ready.map((t) => (
          <li key={t.id} className="flex flex-wrap items-center gap-3 border-t border-line py-2.5 first:border-0">
            <Num n={t.number} />
            <span className="min-w-0 flex-1"><span className="block font-semibold">{t.title}</span><span className="text-sm text-mute">{t.best === null ? 'Not checked yet' : `Last best ${t.best}%, you need ${goal.passMark}%`}</span></span>
            <Link to={`/prove/${slugOf(goal, t.id)}`} aria-label={`${t.best === null ? 'Start the check for' : 'Prepare'} ${t.title}`} className="inline-flex min-h-11 items-center rounded-xl bg-accent px-4 font-semibold text-on-accent">{t.best === null ? 'Start the check' : 'Prepare'}</Link>
          </li>
        ))}
      </ul>
    </Panel>
  );
}
