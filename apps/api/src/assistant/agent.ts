import { randomUUID } from 'node:crypto';
import { Annotation, Command, END, interrupt, MemorySaver, START, StateGraph } from '@langchain/langgraph';
import type { Answer, AskAssistant, AskStyle, AssistantReply, Figure } from '@doneloop/shared';
import { z } from 'zod';
import { unmark } from '../documents/text.ts';
import { AppError } from '../errors.ts';
import { SarvamError, type CallOptions, type ChatOptions, type Message, type SarvamClient } from '../sarvam/client.ts';
import { repeats } from './chats.ts';
import { dangling, find, label, link, pointing, tell, words, type Link, type Named } from './names.ts';
import { dates, describe, digits, now, type Row, type Schema } from './records.ts';
import { look, type Found, type Query, type Result } from './sql.ts';

/**
 * The assistant as a graph of steps, on LangGraph:
 *
 *   names ─┬─ (could be two people) ─ person ─┐
 *          └──────────────────────────────── think ─ one tool ─ think ─ ... ─ finish
 *
 * `names` finds what the question is about, in code. `think` is the model choosing one tool. Tools only read. The one that acts
 * returns a preview, which ends the turn because only the person can accept it. `person` stops the graph until they answer.
 */
const QUERY = z.object({ title: z.string().transform((s) => (s.charAt(0).toUpperCase() + s.slice(1)).slice(0, 120)), sql: z.string().max(4000), chart: z.enum(['bar', 'line', 'pie']).nullish().catch(null).transform((v) => v ?? null) });
export const Step = z.object({
  // Without a limit it can go on thinking until nothing is left for the answer.
  thought: z.string().meta({ maxLength: 400 }).nullish().transform((v) => (v ?? '').slice(0, 400)),
  tool: z.enum(['records', 'documents', 'guide', 'do', 'ask', 'finish']),
  queries: z.array(QUERY).nullish().transform((v) => (v ?? []).slice(0, 3)),
  text: z.string().nullish().transform((v) => (v ?? '').slice(0, 3000)),
  choices: z.array(z.string()).nullish().transform((v) => (v ?? []).map((c) => c.trim().slice(0, 80)).filter(Boolean).slice(0, 4)),
  own_knowledge: z.boolean().nullish().transform((v) => v ?? false),
});
export type Step = z.infer<typeof Step>;
/** How far each level goes. Only deep lets the model reason before it chooses a step, which is slower and costs more. Every level checks figures and quotes in the same way. */
const LEVELS: Record<AskStyle['think'], { most: number; opts: ChatOptions }> = {
  quick: { most: 3, opts: { timeoutMs: 12_000, maxTokens: 2600 } },
  normal: { most: 6, opts: { timeoutMs: 12_000, maxTokens: 2600 } },
  deep: { most: 10, opts: { timeoutMs: 40_000, maxTokens: 6000, think: 'medium' } },
};
const THOUGHT: Record<AskStyle['think'], string[]> = { quick: ['Quick thinking: up to 3 steps'], normal: [], deep: ['Deep thinking: up to 10 steps, reasoning before each'] };
const WORDING: Record<Exclude<AskStyle['answer'], 'normal'>, string> = {
  short: 'Answer in one sentence, two at most, without bullets.',
  detailed: 'Answer in full: the answer first, then the reasons, and one example if it is about a subject. Use 4 to 8 sentences or bullets.',
  simple: 'Explain it to someone who is new to this: short sentences and everyday words. Explain every special term the first time. For a subject, give one small example from daily life.',
};
/** Lines that are right come out above 0.5, and misread ones below 0.1. */
const SURE = 0.25;

export interface Tools {
  records(): Promise<Record<string, Row[]>>;
  /** Null when there are no documents to search. */
  documents(question: string): Promise<Answer | null>;
  /** Prepares a preview. It saves nothing. */
  act(request: string | null): Promise<AssistantReply>;
}
/** What differs between the people who ask. */
export interface Desk {
  schema: Schema;
  system(state: string, today: string, voice: boolean): string;
  help: string;
  /** Whether they also ask about what they study, which the records cannot answer. */
  subjects?: true;
  /** What to show when the model cannot say what to look up. */
  basics: Query[];
  more: AssistantReply['links'];
  /** Said when the model answers before looking anything up. */
  look: string;
  /** Words in a question that stand for a value, such as "schools" for a type of institute. */
  also?(message: string): Link[];
}
/** What is known before the model is asked. */
export interface Scene {
  /** Everything a question can name. */
  things: Named[];
  /** What the open page shows, in words, and what it is about. */
  page: { text: string; links: Link[] };
  refs: Link[];
}
type Traced = <T>(name: string, work: () => Promise<T>, detail?: (r: T) => string) => Promise<T>;

/** How to write a query. The same for everyone. */
export const HOW = (schema: Schema, tips: string, today: string) => `The collections you can query, as a graph. "joins with" says how two of them belong together:
${describe(schema)}
How to write queries (SQLite):
- Each query is one SELECT, WITH is allowed, over these collections only. Use up to 3 queries in one step when the question has several parts.
- Let SQL do all the arithmetic: totals, averages, differences, shares and comparisons. Your reply can only repeat figures that a query returned.
- Give each computed column a clear name. A share is 100.0 * a / b, with a name that ends in _percent. Never return a share between 0 and 1.
- Join with every field that "joins with" names, or rows are counted twice. Before you average or add up one collection, do not join it with one that has many rows for each of its rows. Use a WITH for each instead.
- Text in single quotes. Capitals do not matter. yesno fields are 1 or 0. Dates are text such as '2026-12-30'. An empty field is NULL.
- For the best, most or lowest, use ORDER BY and LIMIT, and select the name together with the figure it is based on.
- Never look up names or an overview only for context. Query what the question asks.
- Put the name first in SELECT, then only the fields the question needs.
- chart: "bar" to compare names, "line" for something over time, "pie" only when they ask for a pie, when they ask for a chart, graph or plot, or when a picture says it better, with at least 4 rows. Then select one name or date first, and figures of one unit after it. Otherwise null.
- title: 2 to 6 words that name the figure, in simple English.
${tips}
${now(today)}`;
/** How to reply. The same for everyone. */
export const REPLY = (voice: boolean) => `- ${voice ? 'Answer in one or two short spoken sentences, without lists or symbols.' : `Answer first. For a simple question write one to three short sentences. For a broad one, such as a report, a comparison or "how are we doing", write a short summary in markdown: one sentence with the main point, then 2 to 5 bullets that begin with "- " and a **bold** label, each saying what a figure means and not only what it is, and, only for a report, last a line that begins with "**Next:**" with what to do about it. Bold the one name or figure that answers the question. Begin with the answer itself, never with a label such as "Main point". No headings, tables, links or images: tables and charts are shown under your reply by themselves, so never repeat them row by row.`}
- Always write simple English, whatever language they use.
- Take every number, name and date from a result, written the same way. Do not calculate, not even a sum or a difference. If you need another figure, query it.
- Call a person by name or "they", because you do not know if they are a man or a woman.
- Never invent a person, a feature, a source or a record. If you could not find it, say so.
- Set own_knowledge to true whenever the reply contains subject knowledge that no result gave you.`;
export const ASK = `- ask: ask the person one short question, when you cannot tell what they mean and the answers would be very different, such as "show me the report" with nothing to say which. Put the question in text and 2 to 4 short answers in choices, each a full request you could carry out. Never ask about something you can look up, that the open page or earlier messages settle, or that has a usual meaning. Never ask twice.`;

const LOST = 'Nothing says who or what they mean, so do not guess. Use ask, with choices that name real ones you know of.';
/** Numbers of a list are not figures. */
const unlisted = (s: string) => s.replace(/^\s*\d{1,2}[.)]\s/gm, '');
/** The figures in a reply that nothing supports. A whole date has to match as a date, or a wrong year could pass because it stands elsewhere. */
function invented(reply: string, seen: string): string[] {
  const [known, days] = [new Set(digits(seen)), new Set(dates(seen))];
  const text = unlisted(reply);
  return [...digits(text).filter((d) => !known.has(d)), ...dates(text).filter((d) => !days.has(d))];
}
export const honest = (reply: string, seen: string) => !invented(reply, seen).length;
/** Says that something comes first or last. The figure can be right while another record goes beyond it. */
const MOSTLY = /\b(highest|lowest|best|worst|most|least|fewest|top|weakest|strongest|largest|smallest|biggest|leads?)\b/i;
const wrap = (s: string) => `<result>\n${s.replace(/<\/?result>/g, ' ')}\n</result>`;
/** Results in words, for when the model's own wording cannot be used. */
const plain = (results: Result[]) => {
  const one = results.filter((r) => r.rows.length === 1).map((r) => (r.columns.length === 1 ? `- ${r.title}: **${r.rows[0]![0]}**` : `- **${r.rows[0]![0]}**: ${r.columns.slice(1, 7).map((c, i) => `${c.toLowerCase()} ${r.rows[0]![i + 1]}`).join(', ')}`));
  const none = results.filter((r) => !r.rows.length).map((r) => `- ${r.title}: nothing recorded yet`);
  const many = results.filter((r) => r.rows.length > 1).map((r) => `- ${r.title}: ${r.columns.length === 2 && r.rows.length <= 6 ? r.rows.map(([name, figure]) => `${name} **${figure}**`).join(', ') : 'in the table below'}`);
  return [...one, ...many, ...none].join('\n');
};
/** Whether advice belongs in the reply. The model likes to add it everywhere. */
const wantsAdvice = (m: string) => /\b(report|summary|summari[sz]e|overview|review|advice|advise|suggest|recommend|should|next|improve|plan|how (are|is|am|do))\b/i.test(m);
/** Documents are searched only when they are chosen. */
const CHOOSE = 'Choose the document first: press + beside the message box, or type @ and its name. Then I answer only from it, and show you the page.';
/** Whether they ask what a file of theirs says. */
export const aboutFile = (m: string) => /\b(my|the|this|that|our|uploaded)\s+(?:[\w-]+\s+){0,4}(documents?|docs?|pdfs?|papers?|cheat ?sheets?|letters?|files?|uploads?)\b/i.test(m) && /\b(say|says|said|according|mention|mentions|contain|explain|tell|who|what|which|how|when|where|why|does|find|summari[sz]e)\b/i.test(m);
/** A reply that already says that the file does not have it. */
const FILE = '(?:documents?|docs?|pdfs?|papers?|sheets?|letters?|files?)';
const NOT = "(?:\\b(?:not|no|nothing|never)\\b|n['’]t\\b)";
const NOT_THERE = new RegExp(`\\b${FILE}\\b[^.\\n]*${NOT}|${NOT}[^.\\n]*\\b${FILE}\\b`, 'i');
/** "Ask me one question about loops" is answered in the chat. */
export const ANSWERED = 'This is my answer to the question you just asked me.';
export const ONE_QUESTION = /\bask me (?:just )?(?:a|one|1|another|the next) (?:\w+ )?question\b/i;
/** It ends by asking what is so or what is best. "Can you" and "what about 2 hours" are requests. */
const QUESTION = /(?:^|[.!\n]\s*)(?:what (?:can|should|do|does|is|are|did)|which|why|who)\b[^.!?\n]*\?\s*$/i;
/** Whether they asked for a picture. */
export const wantsChart = (m: string) => /\b(charts?|graphs?|pie|plot|visuali[sz]e|diagram|trend line)\b|चार्ट|ग्राफ/i.test(m);

/** Asks for something to be done, so there is nothing to look up in the documents that came with it. */
const COMMAND = /^\s*(please\s+)?(move|put|open|go to|delete|remove|rename|add|set|change|make|create|schedule|mark|approve)\b/i;

const State = Annotation.Root({
  message: Annotation<string>,
  links: Annotation<Link[]>,
  messages: Annotation<Message[]>,
  looked: Annotation<{ key: string; table: Result; total: number; chart: Figure | null }[]>,
  /** Every query so far, to see whether what was named was used. */
  asked: Annotation<string>,
  steps: Annotation<string[]>,
  sources: Annotation<AssistantReply['sources']>,
  answer: Annotation<Answer | null>,
  /** Everything a figure in the reply may come from. */
  seen: Annotation<string>,
  /** What was already tried once, so nothing goes round in circles. */
  once: Annotation<string[]>,
  n: Annotation<number>,
  unsure: Annotation<{ said: string; list: Named[] } | null>,
  step: Annotation<Step | null>,
  reply: Annotation<AssistantReply | null>,
});
type State = typeof State.State;
type Update = typeof State.Update;

export interface Turn { client: SarvamClient; ask: AskAssistant; history: Message[]; state: string; today: string; tools: Tools; step: Traced; opts: CallOptions; desk: Desk; scene: Scene; /** Names of the documents chosen for this question. */ files?: string[] }
interface Question { question: string; choices: string[] }

function build({ client, ask, history, state: knows, today, tools, step, opts, desk, scene, files = [] }: Turn) {
  let loaded: Promise<Record<string, Row[]>> | null = null;
  const level = LEVELS[ask.style?.think ?? 'normal'];
  const answers = ask.voice ? 'normal' : (ask.style?.answer ?? 'normal');
  const wording = answers === 'normal' ? null : WORDING[answers];
  const fields = new Set(Object.values(desk.schema.tables).flatMap((t) => Object.keys(t.fields)));
  const rows = () => (loaded ??= tools.records());
  /** Tables under the reply. A try that found nothing is dropped once another one found something. */
  const shown = (s: State) => {
    const some = s.looked.filter((l) => l.table.rows.length);
    // A bare list of names was only looked up on the way to the figures.
    const figures = some.filter((l) => l.table.columns.length > 1 || l.table.rows.length === 1);
    const full = figures.length ? figures : some;
    return (full.length ? full : s.looked).slice(-4);
  };
  const done = (s: State, reply: string): AssistantReply => {
    const list = shown(s);
    return { runId: null, reply, proposal: null, links: [], asking: null, sources: s.sources, tables: list.map((l) => l.table), chart: list.findLast((l) => l.chart)?.chart ?? null, answer: s.answer, steps: s.steps };
  };
  const fallback = (s: State) => {
    const list = shown(s).map((l) => l.table);
    return done(s, `Here is what I found.\n\n${plain(list)}`);
  };
  /** Adds what a tool gave, and goes back to thinking. */
  const back = (s: State, result: string, more: Partial<State> = {}, known = result): Update => ({
    ...more, seen: `${s.seen}\n${known}`, step: null,
    messages: [...s.messages, { role: 'assistant', content: JSON.stringify(s.step) }, { role: 'user', content: `${wrap(result)}${s.n >= level.most - 1 ? '\nThis is your last step. Use finish.' : ''}` }],
  });
  const chosen = files.length ? `\nThey attached ${files.map((f) => `"${f.replace(/[<>\n"]/g, ' ')}"`).join(', ')} to this question. Unless the message is clearly about something else, it is about what is written there, also when it only says "this" or "it". They were searched first, and what they say is below.` : '';
  const facts = (links: Link[]) => (links.length ? `\nFound in the records, so use exactly these values in queries:\n${links.map(tell).join('\n')}` : '');

  async function names(s: State): Promise<Update> {
    const firm: Link[] = scene.refs;
    const all = await step('Find what the question names', async () => {
      const r = find(s.message, scene.things);
      const same = (w: string, l: Link) => words(l.name).includes(w);
      // Someone they pointed at, or whose page is open, settles which of two people it is.
      const settled = r.unsure && [...firm, ...scene.page.links].find((l) => r.unsure!.list.some((t) => t.value === l.value) && words(r.unsure!.said).every((w) => same(w, l)));
      const links = [...firm, ...(settled ? [settled] : []), ...r.links, ...(desk.also?.(s.message) ?? [])];
      return { links: links.filter((l, i) => links.findIndex((x) => x.field === l.field && x.value === l.value) === i), unsure: settled ? null : r.unsure };
    }, (r) => (r.unsure ? `${r.unsure.list.length} people fit "${r.unsure.said}"` : r.links.map((l) => `${l.kind}: ${l.name}`).join(', ') || 'Nothing by name'));
    const here = `${scene.page.links.length ? `\nThey have open: ${scene.page.text}. If the question says "here", "this" or "these", or names nothing else, it is about that. A question about the whole is not.\n${scene.page.links.map(tell).join('\n')}` : ''}`;
    const system = `${desk.system(knows, today, Boolean(ask.voice))}${wording ? `\nThey chose how to be answered. This comes before the length given above: ${wording}` : ''}`;
    // Given as turns of its own, earlier replies in prose make the model answer in prose instead of choosing a tool.
    const talk = history.length ? `<conversation>\n${history.map((h) => `${h.role === 'user' ? 'They' : 'You'}: ${h.content.replace(/<\/?conversation>/g, ' ')}`).join('\n')}\n</conversation>\nFigures in the conversation may be old, so look them up again. Their new message:\n` : '';
    const lost = !all.unsure && !files.length && !history.length && !all.links.length && !scene.page.links.length && dangling(s.message);
    return {
      links: all.links, unsure: all.unsure, once: lost ? ['lost'] : [],
      messages: [{ role: 'system', content: system }, { role: 'user', content: `${talk}${s.message}${here || chosen || all.links.length ? `\n<context>${here}${chosen}${facts(all.links)}\n</context>` : ''}${lost ? `\n${LOST}` : ''}` }],
      steps: all.links.length ? [...s.steps, `Understood: ${all.links.map((l) => l.name).join(', ')}`] : s.steps,
      seen: `${s.seen}\n${all.links.map((l) => l.name).join('\n')}\n${scene.page.links.map((l) => l.name).join('\n')}`,
    };
  }

  /** Stops here until the person answers. Nothing before `interrupt` may have an effect, because this runs again when they do. */
  function person(s: State): Update {
    const { unsure } = s;
    const question: Question = unsure
      ? { question: `Which ${unsure.said} do you mean?`, choices: unsure.list.slice(0, 6).map(label) }
      : { question: unmark(s.step!.text) || 'What do you mean?', choices: s.step!.choices };
    const said = interrupt<Question, string>(question);
    const picked = unsure?.list.find((t) => label(t) === said) ?? unsure?.list.find((t) => t.name.toLowerCase() === said.trim().toLowerCase());
    const links = picked ? [link(picked, 'question')] : find(said, scene.things).links;
    const all = [...s.links, ...links];
    return {
      links: all, unsure: null, step: null, once: [...s.once, 'ask'], steps: [...s.steps, `You said: ${said.slice(0, 120)}`], seen: `${s.seen}\n${said}`, message: `${s.message}\n${said}`,
      // A question that code asked is told inside their message. As a turn of its own, prose makes the model answer in prose.
      messages: s.step
        ? [...s.messages, { role: 'assistant', content: JSON.stringify(s.step) }, { role: 'user', content: `${said}\n(This answers your question. If it is a new question instead, answer that one.)${facts(links)}` }]
        : [...s.messages.slice(0, -1), { role: 'user', content: `${s.messages.at(-1)!.content}\n${picked && unsure
          // Their question stays the question. Only the name is settled.
          ? `By "${unsure.said}" they mean ${label(picked)}. Answer exactly what the message asks, about them.`
          : `They were asked: ${question.question} They said: ${said}\nAnswer their message with that in mind. If what they said is a new question instead, answer that one.`}${facts(links)}` }],
    };
  }

  async function think(s: State): Promise<Update> {
    const n = s.n + 1;
    if (n > level.most) return { reply: s.looked.length ? fallback(s) : done(s, s.answer ? s.answer.parts.map((p) => p.text).join(' ') : 'I could not work that out. Try asking it in another way.') };
    try {
      return { n, step: await step(`Think, step ${n}`, () => client.json('step', Step, s.messages, { ...opts, ...level.opts, prompt: desk.system.toString() }), (r) => r.thought.slice(0, 300) || `Chose: ${r.tool}`) };
    } catch (e) {
      return { reply: await recover(s, e) };
    }
  }
  /** The model sometimes gives no usable step, even after retries. What they get then still comes only from checked data. */
  async function recover(s: State, e: unknown): Promise<AssistantReply> {
    if (!(e instanceof SarvamError) || e.errorClass === 'permission') throw e;
    // Everyone shares one limit for each minute. What was found already is still worth showing.
    if (e.status === 429 && !s.looked.length && !s.answer) throw new AppError(429, 'RATE_LIMITED', 'Many people are asking at the same time. Wait a minute and ask again.', true);
    if (s.looked.length) return fallback(s);
    if (s.answer) return done(s, s.answer.parts.map((p) => p.text).join(' '));
    // Another prompt with another shape often works when this one is stuck. Only a checked preview is used from it.
    if (e.errorClass === 'model' || e.errorClass === 'validation') {
      const p = await step('Try another way', () => tools.act(null), (r) => r.proposal?.title ?? 'Nothing to prepare').catch(() => null);
      if (p?.proposal) return { ...p, sources: [], tables: [], answer: null, steps: s.steps };
    }
    const all = await rows();
    const found = (await step('Look in your records', () => look(desk.basics, desk.schema, all), (r) => `${r.length} looked up`)).filter((f): f is Found => 'table' in f && f.total > 0);
    if (!found.length) throw e;
    const end: State = { ...s, sources: [...s.sources, 'records'], looked: found.map((f) => ({ key: f.key, table: f.table, total: f.total, chart: null })) };
    return { ...done(end, `I could not work out a full answer just now, so here is where things stand. You can ask again.\n\n${plain(found.map((f) => f.table))}`), links: desk.more };
  }

  async function records(s: State): Promise<Update> {
    if (s.once.includes('lost') && !s.once.includes('ask')) return back(s, LOST, { once: [...s.once.filter((o) => o !== 'lost'), 'told'] }, '');
    // The model sometimes writes the query in the field for text. Told to fill the other field, it only repeats itself.
    const queries = s.step!.queries.length ? s.step!.queries : /^\s*select\b/i.test(s.step!.text) ? [QUERY.parse({ title: 'Your records', sql: s.step!.text, chart: null })] : [];
    if (!queries.length) return back(s, 'queries was empty. Put { title, sql } in queries to use records. For a question about a subject, use documents instead.');
    const asked = `${s.asked}\n${queries.map((q) => q.sql).join('\n')}`;
    // Without what they named, figures of everyone could be read as those of one.
    const has = (sql: string, l: Link) => [l.value, l.name].some((v) => words(sql).join(' ').includes(words(v).join(' ')));
    const field = (sql: string, l: Link) => new RegExp(`\\b${l.field}\\b`, 'i').test(sql);
    const here = pointing(s.message) && !s.links.length ? scene.page.links : [];
    const left = s.once.includes('named') ? [] : [
      ...s.links.filter((l) => !has(asked, l) && !field(asked, l)), ...here.filter((l) => !has(asked, l)),
      // Each query on its own is about something they named, or splits by it.
      ...queries.flatMap((q) => (s.links.length && !s.links.some((l) => has(q.sql, l) || field(q.sql, l)) ? s.links : [])),
    ].filter((l, i, all) => all.indexOf(l) === i);
    if (left.length) return back(s, `That leaves out what the question is about. Filter by:\n${left.map(tell).join('\n')}\nIf the question is really about everything, send the same queries again.`, { once: [...s.once, 'named'] });
    const chart = wantsChart(s.message);
    const all = await rows();
    const found = await step('Look in your records', () => look(queries.map((q) => ({ ...q, chart: q.chart && /\bpie\b/i.test(s.message) ? 'pie' : (q.chart ?? (chart ? 'bar' : null)) })), desk.schema, all, chart ? 2 : 4), (r) => r.map((f) => ('table' in f ? f.table.title : `Not run: ${f.problem.slice(0, 160)}`)).join(', '));
    const good = found.filter((f): f is Found => 'table' in f);
    const out = found.map((f, i) => ('table' in f ? { ...f.table, rows_shown: f.table.rows.length, total_rows: f.total, ...(f.note && { note: f.note }) } : { title: queries[i]!.title, error: `That cannot run. ${f.problem}` }));
    const text = JSON.stringify(out);
    if (!good.length) return back(s, text, { asked }, '');
    return back(s, text, {
      asked, sources: s.sources.includes('records') ? s.sources : [...s.sources, 'records'],
      looked: [...s.looked.filter((l) => !good.some((g) => g.key === l.key || g.table.title === l.table.title)), ...good.map((g) => ({ key: g.key, table: g.table, total: g.total, chart: g.chart }))],
      steps: [...s.steps, ...good.map((g) => `Looked up: ${g.table.title}`)],
    });
  }
  /** Chosen documents are always searched, and before the model has a say. Left to choose, it sometimes says that it cannot read files. */
  const first = (s: State): Promise<Update> => documents({ ...s, step: { thought: 'They chose these documents.', tool: 'documents', queries: [], text: /<meaning>(.*?)<\/meaning>/s.exec(s.message)?.[1] ?? s.message, choices: [], own_knowledge: false } });
  async function documents(s: State): Promise<Update> {
    if (desk.subjects && !files.length && aboutFile(s.message)) return { reply: done({ ...s, steps: [...s.steps, 'No document chosen'] }, CHOOSE) };
    if (s.once.includes('documents')) return back(s, 'The documents were already searched. Finish now.');
    const once = [...s.once, 'documents'];
    const said = s.step!.text.trim().slice(0, 500);
    // The model sometimes sends an earlier question again. What is searched has to share a word with what they ask now.
    const now = new Set(words(s.message).filter((w) => w.length > 3));
    const about = said.length > 2 && (!now.size || /[^\x00-\x7F]/.test(s.message) || words(said).some((w) => now.has(w))) ? said : s.message.replace(/<\/?meaning>/g, '');
    const found = await step('Search your documents', () => tools.documents(about), (r) => (!r ? 'No document chosen' : r.parts.length ? 'Found an answer with exact quotes' : 'No answer there'));
    const steps = [...s.steps, !found ? 'No document chosen' : found.parts.length ? 'Found it in your documents' : 'Searched your documents, no answer there'];
    if (!found?.parts.length) return back(s, found ? `The documents do not answer this.${files.length && !s.looked.length ? ' If the question could be about their records instead, use records now. Only if that has no answer either, say that the attached document does not have it.' : ''}` : 'There are no documents chosen, so none can be searched. For a question about a subject, finish from your own knowledge and set own_knowledge to true.', { once, steps });
    return back(s, JSON.stringify(found.parts.map((p) => ({ text: p.text, document: p.citation.documentName, page: p.citation.page }))), { once, steps, answer: found, sources: [...s.sources, 'documents'] });
  }
  async function guide(s: State): Promise<Update> {
    const read = s.steps.includes('Read the DoneLoop guide');
    return back(s, await step('Read the DoneLoop guide', async () => desk.help), read ? {} : { steps: [...s.steps, 'Read the DoneLoop guide'], sources: [...s.sources, 'help'] });
  }
  async function act(s: State): Promise<Update> {
    if (!s.once.includes('not a command')) {
      const once = [...s.once, 'not a command'];
      if (ONE_QUESTION.test(s.message)) return back(s, 'They want one question here in the chat, not a quiz page. Use finish: ask one short question about that topic and wait for their answer.', { once }, '');
      if (QUESTION.test(s.message)) return back(s, 'That is a question, not a command. Look up what answers it with records, then finish.', { once }, '');
      if (wantsChart(s.message) && s.looked.length) return back(s, 'They asked for a chart of what you found, not for a page or a change. Finish with what the figures show.', { once }, '');
    }
    const p = await step('Prepare what you asked for', () => tools.act(s.n === 1 && !s.once.includes('ask') ? null : s.step!.text.trim() || null), (r) => r.proposal?.title ?? 'Reply only');
    // What was found on the way is shown with the preview.
    const { tables, sources, answer, steps, chart } = done(s, '');
    return { reply: { ...p, sources, tables, answer, steps, chart } };
  }
  /** A second model reads every line with figures against the rows it came from. It is cheap, and it notices a figure given to the wrong name. */
  async function misread(s: State, reply: string): Promise<string[]> {
    const lines = reply.split('\n').map((l) => l.trim()).filter((l) => digits(unlisted(l)).length).slice(0, 12);
    if (!lines.length || !s.looked.length) return [];
    const records = s.looked.flatMap(({ table: t, total }) => [`${t.title}: number of rows = ${total}`, ...t.rows.slice(0, 30).map((r) => `${t.title}: ${t.columns.map((c, i) => `${c} = ${r[i]}`).join('; ')}`)]).slice(-90);
    const first = lines.filter((l) => MOSTLY.test(l));
    const sure = await step('Check every figure against the records', async () => {
      const all = await client.decide({ question: s.message, records }, [...lines.map((l) => ({
        ask: `Is this right, according to the records? "${unmark(l)}"`, yes: 'Every figure in it stands in the records for the same thing and the same name. Advice without a figure is right too.', no: 'At least one figure is in no record, or belongs to another name or another field, or it says about one person what the records only say about a whole class.',
      })), ...first.map((l) => ({
        ask: `Does this sentence name the right record as the highest, lowest, best or most? Compare within the course or group it names, or else within the whole list. Where records have a Place, the best is the one with Place = 1, even if another figure of someone else is higher. "${unmark(l)}"`,
        yes: 'It names the right one.', no: 'Another record should have been named instead.',
      }))], { ...opts, timeoutMs: 8000 });
      return lines.map((l, i) => Math.min(all[i]!, first.includes(l) ? all[lines.length + first.indexOf(l)]! : 1));
    }, (r) => `${r.filter((v) => v >= SURE).length} of ${r.length} lines agree`).catch((e: unknown) => {
      if (e instanceof SarvamError) return null;
      throw e;
    });
    return sure ? lines.filter((_, i) => sure[i]! < SURE) : [];
  }
  /** Whether they asked this in an earlier chat. Its reply is known without its source, so repeating it would show none. */
  const before = (message: string) => [...(/<earlier_chats>([\s\S]*)<\/earlier_chats>/.exec(knows)?.[1] ?? '').matchAll(/they asked (.*?)\.(?: Last reply:|$)/gm)]
    .some(([, asked]) => [...asked!.matchAll(/"([^"]+)"/g)].some(([, q]) => q!.toLowerCase() === message.trim().toLowerCase() || repeats(message, q!)));
  async function finish(s: State): Promise<Update> {
    const { text } = s.step!;
    // Staff ask about records only, so nothing they are told may skip the check.
    // A question to test them, and the word on their answer, are about the subject and never about their records.
    const own = (s.step!.own_knowledge || (desk.subjects && (ONE_QUESTION.test(s.message) || s.message.includes(ANSWERED)))) && (desk.subjects || !s.looked.length);
    // What their own document says is never answered from general knowledge as if it were in there.
    const asked = files.length > 0 || (desk.subjects && aboutFile(s.message));
    if (asked && !s.once.includes('documents') && !s.looked.length) return back(s, 'They ask what their own document says. Use the documents tool first, with their question in text.', {}, '');
    let reply = ask.voice ? unmark(text).replace(/^- /gm, '') : text.replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1').replace(/^#{1,6}\s+(.*)$/gm, '**$1**').replace(/([.:!?]) +- (?=\*\*)/g, '$1\n- ').replace(/^- .*$/gm, (l) => l.replace(/ +- (?=\*\*)/g, '\n- ')).replace(/([^\n])\s*\n?(\*\*Next:\*\*)/g, '$1\n\n$2').replace(/\b[a-z]+(?:_[a-z]+)+\b/g, (w) => (s.looked.length && fields.has(w) ? w.replaceAll('_', ' ') : w)).replace(/\s*<\/?meaning>\s*/g, ' ').replace(/\s+In full:\s*(\S)/g, (_, c: string) => ` ${c.toUpperCase()}`).trim();
    // An empty field reads "None" in a result, which is not how anyone says it.
    // In a subject answer it can be the None of Python, which has to stay.
    if (s.looked.length) reply = reply.replace(/(?<=[a-z] )\*{0,2}None\*{0,2} (?!of\b)(?=[a-z])/g, 'no ').replace(/(?<=[a-z] )\*{0,2}None\*{0,2}(?=[.,;]|$)/gm, 'none');
    if (!wantsAdvice(s.message)) reply = reply.replace(/\n+\*\*Next:\*\*[^\n]*/g, '').trim();
    if (!reply) return back(s, 'The reply was empty. Finish again with the reply in text.', {}, '');
    const wrong = invented(reply, s.seen);
    // Nothing was looked up yet, so facts and figures would only be a guess.
    if (!s.sources.length && !s.once.includes('documents') && !s.once.includes('sent') && (wrong.length || (s.n < level.most && (own || before(s.message))))) return back(s, desk.look, { once: [...s.once, 'sent'] }, '');
    if (s.looked.length && !own && wrong.length) {
      if (s.once.filter((o) => o === 'rejected').length > 1) return { reply: fallback(s) };
      return back(s, `That reply has ${[...new Set(wrong)].slice(0, 5).join(', ')}, which is in no result. Query it, or finish again using only figures from the results, written the same way.`, { once: [...s.once, 'rejected'] }, '');
    }
    if (wantsChart(s.message) && s.looked.length && !s.looked.some((l) => l.chart) && !s.once.includes('chart')) return back(s, 'They asked for a chart and there is none yet. Query again with one name or date first and then figures of one unit, and set chart. If it cannot be drawn, finish and say why.', { once: [...s.once, 'chart'] }, '');
    // Subject knowledge may be mixed in, but a line with figures of theirs still has to match.
    const off = await misread(s, reply);
    if (off.length) {
      if (!s.once.includes('misread')) return back(s, `These lines do not match the records. Look at the right row and column, and compare all rows before you call something the highest or lowest. Then finish again:\n${off.map((l) => `- ${l}`).join('\n')}`, { once: [...s.once, 'misread'] }, '');
      const rest = reply.split('\n').filter((l) => !off.includes(l.trim())).join('\n').trim();
      return { reply: rest ? done(s, rest) : fallback(s) };
    }
    // Sentences with checked quotes replace the model's own wording when the documents are the only source.
    // Someone who chose a fuller or simpler answer gets both: the explanation, marked as general knowledge, and the checked quotes under it.
    const explained = desk.subjects && (answers === 'detailed' || answers === 'simple');
    if (s.answer && explained && s.sources.length === 1) return { reply: done({ ...s, sources: [...s.sources, 'general'] }, reply) };
    if (s.answer && (!own || files.length) && s.sources.length === 1) return { reply: done(s, s.answer.parts.map((p) => p.text).join(' ')) };
    if (asked && own && s.once.includes('documents') && !s.answer && !NOT_THERE.test(reply)) reply = `I could not find that in your documents. From general knowledge: ${reply}`;
    return { reply: done(own && !s.sources.includes('general') ? { ...s, sources: [...s.sources, 'general'] } : s, reply) };
  }
  const again = (s: State) => back(s, 'You already asked. Answer with the most likely meaning, and say what you took it to mean.', {}, '');

  return new StateGraph(State)
    .addNode('names', names).addNode('first', first).addNode('person', person).addNode('think', think).addNode('records', records).addNode('documents', documents).addNode('guide', guide).addNode('do', act).addNode('again', again).addNode('finish', finish)
    .addEdge(START, 'names')
    .addConditionalEdges('names', (s) => (s.unsure ? 'person' : files.length && !COMMAND.test(s.message) ? 'first' : 'think'), ['person', 'first', 'think'])
    .addEdge('first', 'think')
    .addEdge('person', 'think')
    .addConditionalEdges('think', (s) => {
      if (s.reply) return END;
      if (s.step!.tool !== 'ask') return s.step!.tool;
      return s.once.includes('ask') ? 'again' : 'person';
    }, ['records', 'documents', 'guide', 'do', 'person', 'again', 'finish', END])
    .addEdge('records', 'think').addEdge('documents', 'think').addEdge('guide', 'think').addEdge('again', 'think')
    .addConditionalEdges('do', (s) => (s.reply ? END : 'think'), ['think', END])
    .addConditionalEdges('finish', (s) => (s.reply ? END : 'think'), ['think', END]);
}

export interface Waiting { id: string; saver: MemorySaver }
/** Runs the graph until it answers or has to ask. `resume` goes on with a question that was waiting. */
export async function answerAnything(turn: Turn, resume?: Waiting): Promise<{ reply: AssistantReply; waiting: (Waiting & { choices: string[] }) | null }> {
  const { id, saver } = resume ?? { id: randomUUID(), saver: new MemorySaver() };
  const graph = build(turn).compile({ checkpointer: saver });
  const start: State = {
    message: turn.ask.message, links: [], messages: [], looked: [], asked: '', steps: THOUGHT[turn.ask.style?.think ?? 'normal'], sources: [], answer: null, once: [], n: 0, unsure: null, step: null, reply: null,
    // Figures from earlier chats may be old, so they do not count as known.
    seen: `${turn.ask.message}\n${turn.state.replace(/<earlier_chats>[\s\S]*<\/earlier_chats>/, '')}`,
  };
  const end = await graph.invoke(resume ? new Command({ resume: turn.ask.message }) : start, { configurable: { thread_id: id }, recursionLimit: 40 }) as State & { __interrupt__?: { value?: Question }[] };
  const stop = end.__interrupt__?.[0]?.value;
  if (!stop) return { reply: end.reply!, waiting: null };
  return { reply: { runId: null, reply: stop.question, proposal: null, links: [], asking: null, sources: [], answer: null, steps: end.steps, tables: [], ask: { id, choices: stop.choices } }, waiting: { id, saver, choices: stop.choices } };
}
