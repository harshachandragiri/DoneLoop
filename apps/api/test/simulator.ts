/** Stands in for Sarvam over HTTP, faults included. Everything on our side of the network stays real, and nothing is spent. */
export const SENTENCE = 'Overlap keeps a sentence on a boundary readable.';
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
const chat = (content: string, finish_reason = 'stop') => json({ choices: [{ finish_reason, message: { content } }], usage: { prompt_tokens: 1000, completion_tokens: finish_reason === 'length' ? 2000 : 100 } });
/** Copied from a real failure on 25 December 2026. */
export const STUCK = `{"evidence": ${'\n  '.repeat(600)}`;

const NOTHING = { action: 'none', reply: 'Simulated reply.', title: null, background: null, daily_minutes: null, study_days: null, deadline: null, deadline_in_days: null, topics: [], new_topics: [], sessions: [], done: true, documents: [], folder: null, page: null };
/** Just enough understanding to click through the app offline. */
function guess(m: string): object {
  const hours = Number(/(\d+(?:\.\d+)?)\s*h/i.exec(m)?.[1] ?? 0);
  const weeks = Number(/(\d+)\s*week/i.exec(m)?.[1] ?? 0);
  const days = Number(/(\d+)\s*day/i.exec(m)?.[1] ?? 0);
  const plan = { daily_minutes: hours ? hours * 60 : null, deadline_in_days: weeks ? weeks * 7 : days || null, study_days: /weekday/i.test(m) ? [1, 2, 3, 4, 5] : null };
  const folder = /(?:to|in|into) (?:the )?(\w+)(?: folder)?$/i.exec(m)?.[1];
  if (/quiz|prove|check|ready/i.test(m)) return { action: 'check_topic', topics: [{ number: Number(/(\d+)/.exec(m)?.[1] ?? 1), hours: 0, remove: false }] };
  if (/move|put/i.test(m) && folder) return { action: 'move_documents', folder, documents: [1] };
  if (/approve/i.test(m)) return { action: 'approve_plan' };
  if (/done|finished/i.test(m)) return { action: 'mark_sessions', sessions: [1] };
  if (/remove/i.test(m)) return { action: 'change_topics', topics: [{ number: 8, hours: 0, remove: true }] };
  const background = /(complete beginner|i know [\w ]+)/i.exec(m)?.[1] ?? null;
  if (/learn|become/i.test(m)) return { action: 'fill_goal', title: m.replace(/^i want to /i, '').split(/ in | by |,/)[0], background, ...plan };
  if (background) return { action: 'fill_goal', background, ...plan };
  if (hours || weeks || days) return { action: 'change_plan', ...plan };
  if (/schedule/i.test(m)) return { action: 'open_page', page: 'schedule', reply: 'Here is your schedule.' };
  return {};
}

const STEP = { thought: 'Simulated thought.', tool: 'finish', queries: [], text: '', choices: [], own_knowledge: false };
const STUDIED = { title: 'Time studied', sql: 'SELECT SUM(studied_minutes) AS total_studied_minutes FROM study', chart: null };
/** A small stand-in for the reasoning loop. */
function think(messages: { content: string }[]): object {
  // What code found out about the question stands below it.
  const last = messages.at(-1)!.content.split('\n<context>')[0]!;
  if (last.includes('not looked anything up')) return { tool: 'records', queries: [STUDIED] };
  if (last.startsWith('<result>')) {
    if (last.includes('do not answer') || last.includes('no documents')) return { text: 'In general, it is a way to combine two sets.', own_knowledge: true };
    if (last.includes('What DoneLoop is')) return { text: 'Open the Prove it page and choose Practice test.' };
    const figure = /"rows":\[\["([^"]+)"/.exec(last)?.[1];
    return { text: figure ? `You have studied ${figure}.` : 'Your documents cover it.' };
  }
  if (!/\?$/.test(last)) return /^(hi|hello|thanks)/i.test(last) ? { text: 'Hello. What do you want to do?' } : { tool: 'do' };
  if (/how do i|donel?oop|can i|which files/i.test(last)) return { tool: 'guide' };
  if (!/documents/i.test(last) && /\b(my|i|studied|week|next|streak)\b/i.test(last)) return { tool: 'records', queries: [STUDIED] };
  return { tool: 'documents', text: last };
}

/** A spoken sentence that shows the first idea, and not the others. */
export const SPOKEN = 'An idea first becomes useful when you try it on real work.';
/** What the simulated student gets wrong. */
export const MISTAKEN = 'The first step does not matter.';
let papers = 0;
const WORDS = ['alpha', 'bravo', 'coral', 'delta', 'ember', 'fjord'];
const questions = (paper = ++papers) => Array.from({ length: 6 }, (_, i) => ({ about: `Idea ${i + 1}`, question: `Simulated question ${i + 1}: ${WORDS[i]}${paper} ${WORDS[i]}x${paper} ${WORDS[i]}y${paper}?`, idea: (i % 3) + 1, options: [`Right ${i + 1}`, `Wrong ${i + 1}a`, `Wrong ${i + 1}b`, `Wrong ${i + 1}c`], correct: 1, why: 'Because it is the first step.', source: 1, quote: SENTENCE }));
/** Silent MP3 frames, enough for a browser to play. */
const MP3 = Buffer.concat(Array.from({ length: 20 }, () => Buffer.concat([Buffer.from([0xff, 0xfb, 0x90, 0xc4]), Buffer.alloc(413)]))).toString('base64');

export interface Simulator {
  intent: object | null;
  /** The next steps of the reasoning loop. When empty, a small stand-in decides. */
  steps: object[];
  /** What the loop was sent, for each step. */
  thoughts: { content: string }[][];
  /** What the microphone heard, once each. */
  heard: string[];
  answer: unknown;
  embeddingsDown: boolean;
  thinkingFails: boolean;
  chatDown: boolean;
  /** The quick reply wrongly says there is no answer. Reasoning finds it. */
  hasty: boolean;
  stuck: number;
  conceptsDown: boolean;
  /** What a follow-up means in full. */
  rewritten: string | null;
  flaky: boolean;
  enforced: number;
  delayMs: number;
  /** Question numbers the second solver disagrees with. */
  disputed: number[];
  /** Question numbers the second solver finds off topic. */
  offTopic: number[];
  speechDown: boolean;
  /** The thinking level each step was sent with. */
  efforts: (string | undefined)[];
  /** How sure the second opinion is of each idea, in order. Null when it is not reachable. */
  sure: number[] | null;
  translateDown: boolean;
  /** The student cannot think of a mistake, or of a situation. */
  mistakeDown: boolean;
  sceneDown: boolean;
  /** Whether an idea that the marker missed is found on a second look. */
  overlooked: boolean;
  /** How likely the second model finds the planted mistake to be true. */
  plausible: number;
  /** How far a second model finds that the student's mistake agrees with the topic. */
  agrees: number;
  /** How sure the reader of figures is that a line of a reply is right. */
  reads: (line: string) => number;
  /** What the marker says about the correction, the situation and the drawing. */
  judged: object;
  imageDown: boolean;
  /** Example figures for a lesson, or null for none. */
  chart: object | null;
  /** Twilio requests, and the error code to answer with. */
  whatsapp: URLSearchParams[];
  whatsappError: number;
  fetch: typeof fetch;
}
export function simulator(): Simulator {
  const sim: Simulator = {
    intent: null,
    steps: [],
    thoughts: [],
    heard: [],
    answer: undefined,
    embeddingsDown: false,
    thinkingFails: false,
    chatDown: false,
    hasty: false,
    /** How many of the next structured replies get stuck. */
    stuck: 0,
    /** Every second enforced reply gets stuck, for browser checks. */
    flaky: false,
    conceptsDown: false,
    rewritten: null,
    enforced: 0,
    delayMs: 0,
    disputed: [],
    offTopic: [],
    speechDown: false,
    efforts: [],
    sure: [0.93, 0.08, 0.04],
    translateDown: false,
    mistakeDown: false,
    sceneDown: false, overlooked: false,
    plausible: 0.05,
    agrees: 0.03,
    reads: () => 0.98,
    judged: {},
    imageDown: false,
    chart: { helps: true, kind: 'bar', title: 'Rows after the join', unit: 'rows', labels: ['Before', 'After'], series: [{ name: 'Orders', values: [100, 300] }] },
    whatsapp: [],
    whatsappError: 0,
    fetch: (async (url: string, init: RequestInit): Promise<Response> => {
      if (sim.delayMs) await new Promise((r) => setTimeout(r, sim.delayMs));
      if (url.startsWith('https://api.twilio.com/')) {
        sim.whatsapp.push(init.body as URLSearchParams);
        return sim.whatsappError ? json({ code: sim.whatsappError, message: 'no' }, 400) : json({ sid: 'SM1', status: 'queued' }, 201);
      }
      if (url.endsWith('/speech-to-text')) return sim.speechDown ? json({}, 400) : json({ request_id: 'r', transcript: sim.heard.shift() ?? SPOKEN, language_code: 'en-IN' });
      // The real service refuses any other shape.
      const words = url.endsWith('/v2/dictate') ? (JSON.parse(String((init.body as FormData).get('vocabulary') ?? '[]')) as { word?: string }[]) : [];
      if (url.endsWith('/v2/dictate')) return sim.speechDown || words.some((w) => !w.word) ? json({}, 400) : json({ request_id: 'r', model: 'dictate-v1', transcript: `um, ${SPOKEN}`, text: sim.heard.shift() ?? SPOKEN, language_code: 'en-IN', corrections: [], degraded: null });
      if (url.endsWith('/text-to-speech')) return sim.speechDown ? json({}, 400) : json({ request_id: 'r', audios: [MP3] });
      if (url.endsWith('/v2/systemone')) {
        const { questions, state } = JSON.parse(String(init.body)) as { questions: object; state: object };
        if ('statement' in state) return json({ answers: { q1: { type: 'noul', noul: 'facts' in state ? sim.agrees : sim.plausible } }, usage: { input_tokens: 90, output_tokens: 0 } });
        if ('records' in state) return json({ answers: Object.fromEntries(Object.entries(questions).map(([k, q]) => [k, { type: 'noul', noul: sim.reads((q as { instructions: string }).instructions) }])), usage: { input_tokens: 300, output_tokens: 0 } });
        return sim.sure ? json({ answers: Object.fromEntries(Object.keys(questions).map((k, i) => [k, { type: 'noul', noul: sim.sure!['student_said' in state ? 3 + i : i] ?? 0.5 }])), usage: { input_tokens: 180, output_tokens: 0 } }) : json({}, 400);
      }
      if (url.endsWith('/translate')) {
        const t = JSON.parse(String(init.body)) as { input: string; target_language_code: string };
        return sim.translateDown ? json({}, 400) : json({ request_id: 'r', translated_text: `[${t.target_language_code}] ${t.input}`, source_language_code: 'en-IN' });
      }
      if (url.endsWith('/job/parse')) return json({ job_id: 'j1', status: 'pending' });
      if (url.endsWith('/status')) return json({ job_id: 'j1', status: 'completed' });
      if (url.endsWith('/results')) return json({ documents: [{ pages: [{ page_num: 1, blocks: [{ text: 'Chunking', layout_tag: 'section-title', reading_order: 1 }, { text: SENTENCE, layout_tag: 'paragraph', reading_order: 2 }] }] }] });
      const body = JSON.parse(String(init.body)) as { input?: string[]; model?: string; messages: { content: string }[]; reasoning_effort?: string; response_format?: { json_schema: { name: string } } };
      if (body.input) return sim.embeddingsDown ? json({}, 400) : json({ data: body.input.map((_, index) => ({ index, embedding: Array<number>(768).fill(0.1) })), usage: { prompt_tokens: 50 } });
      if (sim.chatDown) return json({}, 500);
      if (Array.isArray(body.messages[0]!.content)) return sim.imageDown ? json({}, 400) : chat('Two boxes, orders and payments, joined by an arrow.');
      const name = body.response_format?.json_schema.name ?? /match the "(\w+)" JSON Schema/.exec(body.messages[0]!.content)?.[1];
      const system = body.messages[0]!.content;
      if (!name && system.startsWith('You are a curious student')) return chat('What happens if you skip the first step?');
      if (!name && system.startsWith('Teach one idea')) return chat('This is the idea in plain words.\n\nHere is one example, with 100 rows before and 300 rows after.\n\nHere is the usual mistake.');
      if (!name) return sim.thinkingFails ? chat('', 'length') : chat('A plan');
      if (sim.stuck > 0) {
        sim.stuck--;
        return chat(STUCK, 'length');
      }
      if (sim.flaky && body.response_format && ++sim.enforced % 2) return chat(STUCK, 'length');
      if (name === 'step') {
        sim.thoughts.push(body.messages);
        sim.efforts.push(body.reasoning_effort);
        return chat(JSON.stringify({ ...STEP, ...(sim.steps.shift() ?? (sim.intent ? { tool: 'do' } : think(body.messages))) }));
      }
      if (name === 'intent') return chat(JSON.stringify({ ...NOTHING, ...(sim.intent ?? guess(body.messages.at(-1)!.content)) }));
      if (name === 'concepts') return sim.conceptsDown ? json({}, 400) : chat(JSON.stringify({ concepts: ['First idea', 'Second idea', 'Third idea'].map((name, i) => ({ name, idea: ['An idea is useful once it is tried on real work', 'The first step decides the rest', 'Mistakes show where to look'][i], builds_on: i ? [i] : [3], builds_on_earlier: [1, 99] })) }));
      if (name === 'chart') return sim.chart ? chat(JSON.stringify(sim.chart)) : json({}, 400);
      if (name === 'rewritten') return chat(JSON.stringify({ question: sim.rewritten ?? body.messages.at(-1)!.content.split('Last message: ').at(-1) }));
      if (name === 'mistake') return sim.mistakeDown ? json({}, 400) : chat(JSON.stringify({ idea: 2, wrong: MISTAKEN, right: 'The first step decides what the later ones can do.', says: 'So the first step does not matter, as long as I finish, right?' }));
      if (name === 'scene') return sim.sceneDown ? json({}, 400) : chat(JSON.stringify({ situation: 'A shop joins orders to payments, and one order has three payments. The total is three times too high. What would you do first, and why?', draw: 'The two tables and how the rows match' }));
      if (name === 'check') return chat(JSON.stringify({ useful_sources: [1], questions: questions(), points: ['An idea is useful once it is tried on real work', 'The first step decides the rest', 'Mistakes show where to look'] }));
      if (name === 'solved') {
        const numbers = [...body.messages[1]!.content.matchAll(/^(\d+)\. .*\n((?: {3}\d\) .*\n?){4})/gm)];
        return chat(JSON.stringify({ answers: numbers.map(([, n, options]) => ({ number: Number(n), option: sim.disputed.includes(Number(n)) ? 0 : options!.split('\n').findIndex((o) => /Right/.test(o)) + 1, on_topic: !sim.offTopic.includes(Number(n)) })) }));
      }
      if (name === 'marked') {
        const asked = body.messages[1]!.content;
        const said = asked.includes(SPOKEN);
        const words = [...asked.matchAll(/^Learner: (.*)$/gm)].map((m) => m[1]!);
        // The second quote is invented, as models sometimes do. It must not earn anything.
        return chat(JSON.stringify({ points: [{ number: 1, covered: 'yes', quote: said ? SPOKEN : null }, { number: 2, covered: 'yes', quote: 'the learner never said these words' }, { number: 3, covered: 'no', quote: null }], feedback: 'Clear start. Work on the first step.', corrected: words[1] ? { covered: 'yes', quote: words[1] } : null, applied: asked.includes('<situation>') ? { covered: 'partly', quote: words.at(-1) } : null, drawing: null, ...sim.judged }));
      }
      // One overlooked idea is really there, and one quote is invented again.
      if (name === 'marked again') return chat(JSON.stringify({ points: [{ number: 2, covered: 'yes', quote: 'the learner never said these words' }, { number: 3, covered: 'yes', quote: sim.overlooked ? SPOKEN : null }] }));
      if (name === 'syllabus') return chat(JSON.stringify({ topics: Array.from({ length: 8 }, (_, i) => ({ number: i + 1, title: `Topic ${i + 1}`, objective: 'Build something', minutes: 120, requires: i ? [i] : [] })) }));
      if (sim.hasty && body.reasoning_effort === 'none') return chat(JSON.stringify({ evidence: [], answerable: false, sentences: [] }));
      if (sim.answer) return chat(JSON.stringify(sim.answer));
      const known = !/cheapest/i.test(body.messages[1]!.content.split('Question:').at(-1)!);
      return chat(JSON.stringify({ evidence: [], answerable: known, sentences: known ? [{ text: 'It keeps sentences on a boundary readable.', source: 1, quote: SENTENCE }] : [] }));
    }) as unknown as typeof fetch,
  };
  return sim;
}
