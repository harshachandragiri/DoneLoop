/** Stands in for Sarvam over HTTP, faults included. Everything on our side of the network stays real, and nothing is spent. */
export const SENTENCE = 'Overlap keeps a sentence on a boundary readable.';
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
const chat = (content: string, finish_reason = 'stop') => json({ choices: [{ finish_reason, message: { content } }], usage: { prompt_tokens: 1000, completion_tokens: finish_reason === 'length' ? 2000 : 100 } });
/** Copied from a real failure on 25 December 2026. */
export const STUCK = `{"evidence": ${'\n  '.repeat(600)}`;

export interface Simulator {
  answer: unknown;
  embeddingsDown: boolean;
  thinkingFails: boolean;
  chatDown: boolean;
  /** The quick reply wrongly says there is no answer. Reasoning finds it. */
  hasty: boolean;
  stuck: number;
  flaky: boolean;
  enforced: number;
  delayMs: number;
  fetch: typeof fetch;
}
export function simulator(): Simulator {
  const sim: Simulator = {
    answer: undefined,
    embeddingsDown: false,
    thinkingFails: false,
    chatDown: false,
    hasty: false,
    /** How many of the next structured replies get stuck. */
    stuck: 0,
    /** Every second enforced reply gets stuck, for browser checks. */
    flaky: false,
    enforced: 0,
    delayMs: 0,
    fetch: (async (url: string, init: RequestInit): Promise<Response> => {
      if (sim.delayMs) await new Promise((r) => setTimeout(r, sim.delayMs));
      if (url.endsWith('/job/parse')) return json({ job_id: 'j1', status: 'pending' });
      if (url.endsWith('/status')) return json({ job_id: 'j1', status: 'completed' });
      if (url.endsWith('/results')) return json({ documents: [{ pages: [{ page_num: 1, blocks: [{ text: 'Chunking', layout_tag: 'section-title', reading_order: 1 }, { text: SENTENCE, layout_tag: 'paragraph', reading_order: 2 }] }] }] });
      const body = JSON.parse(String(init.body)) as { input?: string[]; messages: { content: string }[]; reasoning_effort?: string; response_format?: { json_schema: { name: string } } };
      if (body.input) return sim.embeddingsDown ? json({}, 400) : json({ data: body.input.map((_, index) => ({ index, embedding: Array<number>(768).fill(0.1) })), usage: { prompt_tokens: 50 } });
      if (sim.chatDown) return json({}, 500);
      const name = body.response_format?.json_schema.name ?? /match the "(\w+)" JSON Schema/.exec(body.messages[0]!.content)?.[1];
      if (!name) return sim.thinkingFails ? chat('', 'length') : chat('A plan');
      if (sim.stuck > 0) {
        sim.stuck--;
        return chat(STUCK, 'length');
      }
      if (sim.flaky && body.response_format && ++sim.enforced % 2) return chat(STUCK, 'length');
      if (name === 'syllabus') return chat(JSON.stringify({ topics: Array.from({ length: 8 }, (_, i) => ({ number: i + 1, title: `Topic ${i + 1}`, objective: 'Build something', minutes: 120, requires: i ? [i] : [] })) }));
      if (sim.hasty && body.reasoning_effort === 'none') return chat(JSON.stringify({ evidence: [], answerable: false, sentences: [] }));
      if (sim.answer) return chat(JSON.stringify(sim.answer));
      const known = !/cheapest/i.test(body.messages[1]!.content.split('Question:').at(-1)!);
      return chat(JSON.stringify({ evidence: [], answerable: known, sentences: known ? [{ text: 'It keeps sentences on a boundary readable.', source: 1, quote: SENTENCE }] : [] }));
    }) as unknown as typeof fetch,
  };
  return sim;
}
