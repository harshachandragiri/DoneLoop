import { createRequire } from 'node:module';
import { Worker } from 'node:worker_threads';
import type { AssistantReply, Figure } from '@doneloop/shared';
import type { AST } from 'node-sql-parser';
import { addDays } from '../goals/scheduler.ts';
import { show, word, type Kind, type Row, type Schema, type Value } from './records.ts';

/**
 * Runs a query the model wrote, without trusting it.
 * It is parsed and checked against the graph first: one SELECT, known collections, joins along the edges, plain functions only.
 * Then it runs in a database of its own, in memory and in another thread, that holds nothing but rows this person may see.
 */
// Only the SQLite grammar is loaded. The package has one for every database.
const { Parser } = createRequire(import.meta.url)('node-sql-parser/build/sqlite') as typeof import('node-sql-parser');
const parser = new Parser();

export interface Query { title: string; sql: string; chart: Figure['kind'] | null }
export type Result = AssistantReply['tables'][number];
export interface Found { table: Result; total: number; chart: Figure | null; /** What the model should know about it. */ note: string | null; /** The same figure looked up again has the same key. */ key: string }
type Rows = Record<string, Row[]>;
interface Node { [k: string]: unknown }
interface Select extends Node { from: Node[] | null; columns: { expr: Node; as: string | null }[]; with: Node[] | null; where: Node | null; orderby: { expr: Node; type: string }[] | null; limit: { value: Node[] } | null }
/** Said back to the model, so it can write the query again. */
class Wrong extends Error {}

const FUNCTIONS = new Set('count sum avg min max total round abs coalesce ifnull nullif iif cast lower upper trim length substr substring replace instr date strftime julianday rank dense_rank row_number ntile lag lead first_value last_value group_concat'.split(' '));
const SHOWN = 30;
const norm = (s: string) => s.toLowerCase().normalize('NFKD').replace(/['’]/g, '').match(/[\p{L}\p{M}\p{N}]+/gu)?.join(' ') ?? '';
const isNode = (v: unknown): v is Node => typeof v === 'object' && v !== null;
function* walk(v: unknown): Generator<Node> {
  if (Array.isArray(v)) for (const x of v) yield* walk(x);
  else if (isNode(v)) {
    yield v;
    for (const [k, x] of Object.entries(v)) if (k !== 'tableList' && k !== 'columnList') yield* walk(x);
  }
}
const named = (v: unknown): string => (typeof v === 'string' ? v : isNode(v) ? named(Array.isArray(v.name) ? v.name.map((x) => named(x)).join('.') : (v.value ?? v.name ?? '')) : '');
const column = (n: unknown): { table: string | null; name: string } | null => (isNode(n) && n.type === 'column_ref' ? { table: (n.table as string | null) ?? null, name: named(isNode(n.column) && isNode(n.column.expr) ? n.column.expr : n.column) } : null);
const card = (t: string, s: Schema) => `${t} has the fields ${Object.keys(s.tables[t]!.fields).join(', ')}.`;

/** The way from one collection to another along the edges. */
export function path(from: string, to: string, { edges }: Schema): string[] | null {
  const seen = new Map<string, string | null>([[from, null]]);
  for (const at of seen.keys()) {
    if (at === to) {
      const way: string[] = [];
      for (let k: string | null = at; k; k = seen.get(k)!) way.unshift(k);
      return way;
    }
    for (const [a, b] of edges) for (const next of a === at ? [b] : b === at ? [a] : []) if (!seen.has(next)) seen.set(next, at);
  }
  return null;
}

interface Checked { sql: string; tables: string[]; kinds: (Kind | null)[]; limit: number | null; /** The place of the column it is sorted by. */ sorted: number | null; note: string | null }
/** Refuses what cannot or must not run, and repairs names that are only written a little differently. */
export function check(raw: string, schema: Schema, rows: Rows): Checked {
  let sql = raw.trim().replace(/;\s*$/, '');
  let ast: Select;
  try {
    const all = [parser.parse(sql, { database: 'sqlite' }).ast].flat() as (AST & Select)[];
    if (all.length !== 1 || all[0]!.type !== 'select') throw new Wrong('Only one SELECT is allowed in a query.');
    ast = all[0]!;
  } catch (e) {
    if (e instanceof Wrong) throw e;
    throw new Wrong(`That SQL could not be read${isNode(e) && isNode(e.location) ? ` near "${sql.slice(Math.max(0, Number((e.location.start as Node).offset) - 20), Number((e.location.start as Node).offset) + 20)}"` : ''}. Write simpler SQLite, without FILTER.`);
  }
  if (/\brecursive\b/i.test(sql)) throw new Wrong('RECURSIVE is not allowed.');
  const nodes = [...walk(ast)];
  const selects = nodes.filter((n) => n.type === 'select') as Select[];
  const temporary = new Set(selects.flatMap((s) => (s.with ?? []).map((w) => named(w.name).toLowerCase())));
  const used = new Set<string>();
  for (const s of selects) for (const f of s.from ?? []) if (typeof f.table === 'string' && !temporary.has(f.table.toLowerCase())) {
    if (f.db || !Object.hasOwn(schema.tables, f.table)) throw new Wrong(`There is no table ${f.table}. The tables are ${Object.keys(schema.tables).join(', ')}.`);
    used.add(f.table);
  }
  for (const n of nodes) if (n.type === 'function' || n.type === 'aggr_func') {
    const name = named(n.name).toLowerCase();
    if (!FUNCTIONS.has(name)) throw new Wrong(`The function ${name} is not allowed.`);
  }
  const tables = [...used];
  const base = (f: Node) => (typeof f.table === 'string' && used.has(f.table) ? f.table : null);

  if (/\bwhere\s+(?:1\s*=\s*0|0|false)\b/i.test(sql)) throw new Wrong('WHERE 1=0 never gives a row. Leave it out.');
  for (const s of selects) {
    const from = s.from ?? [];
    from.forEach((f, i) => {
      const t = base(f);
      if (!i || (t && schema.tables[t]!.single) || (base(from[0]!) && schema.tables[base(from[0]!)!]!.single)) return;
      if (!f.on && !f.using) throw new Wrong('Join with JOIN ... ON, never with a comma.');
      const before = from.slice(0, i).flatMap((x) => base(x) ?? []).filter((x) => x !== t);
      if (!t || !before.length) return;
      const edge = schema.edges.find(([a, b]) => (a === t && before.includes(b)) || (b === t && before.includes(a)));
      if (!edge) throw new Wrong(`${t} does not join with ${before.join(' or ')} directly. Go through ${path(before[0]!, t, schema)?.join(', ') ?? 'separate queries'}.`);
      const equal = new Set([...[f.using].flat().map(named), ...[...walk([f.on, s.where])].flatMap((n) => {
        const [l, r] = n.type === 'binary_expr' && n.operator === '=' ? [column(n.left), column(n.right)] : [];
        return l && r && l.name === r.name ? [l.name] : [];
      })]);
      const missing = edge[2].filter((k) => !equal.has(k));
      if (missing.length) throw new Wrong(`Joining ${edge[0]} with ${edge[1]} needs ${edge[2].join(' and ')} to be equal, or rows are counted more than once. Add ${missing.join(' and ')}.`);
    });
    // Someone in two courses is one person.
    const only = from.length === 1 ? base(from[0]!) : null;
    const person = only && schema.tables[only]!.person;
    if (person && !/\bcourse\b|\bdistinct\b/i.test(sql) && new Set(rows[only]!.map((r) => r[person])).size < rows[only]!.length && s.columns.some((c) => [...walk(c.expr)].some((n) => n.type === 'aggr_func' && /^(count|sum)$/i.test(named(n.name))))) {
      throw new Wrong(`The same person can be in several rows of ${only}. Count people with COUNT(DISTINCT ${person}), or COUNT(DISTINCT CASE WHEN ... THEN ${person} END).`);
    }
  }
  for (const s of selects) if (s !== ast && s.limit?.value?.length && !s.orderby) throw new Wrong('LIMIT without ORDER BY takes any row by chance. Filter by what the question names, or leave the filter out.');
  for (const t of tables) {
    const { rank } = schema.tables[t]!;
    if (rank && ast.limit?.value?.length && new RegExp(`\\b${rank.field}\\b`, 'i').test(sql) && !new RegExp(`\\b${rank.within}\\b\\s*(=|in\\b|like\\b)`, 'i').test(sql) && new Set(rows[t]!.map((r) => r[rank.within])).size > 1 && !/\bwhere\b/i.test(sql.replace(new RegExp(`where\\s+(\\w+\\.)?${rank.field}\\s+is\\s+not\\s+null\\s+order`, 'i'), 'order'))) throw new Wrong(`Every ${rank.within} has its own ${rank.field} 1, so LIMIT would leave some out. Use WHERE ${rank.field} = 1, or <= 3, ORDER BY ${rank.within}, ${rank.field}, without LIMIT.`);
  }
  const bare = sql.replace(/'(?:[^']|'')*'/g, "''");
  if (bare.includes('/') && !/\d\.\d|\bavg\b|\bcast\b/i.test(bare)) throw new Wrong('Dividing whole numbers drops the rest. Write 100.0 * a / b.');

  // A name in the wrong field finds nothing, and the answer would be "nobody".
  const notes: string[] = [];
  const holding = (field: string) => tables.filter((t) => schema.tables[t]!.fields[field]);
  const values = (t: string, field: string) => [...new Set(rows[t]!.flatMap((r) => (typeof r[field] === 'string' ? [r[field] as string] : [])))];
  for (const n of nodes) {
    if (n.type !== 'binary_expr' || !/^(=|==|<>|!=|(not )?like|(not )?in)$/i.test(String(n.operator))) continue;
    const col = column(n.left) ?? [...walk(n.left)].map(column).find(Boolean);
    if (!col) continue;
    const kind = holding(col.name).map((t) => schema.tables[t]!.fields[col.name]![0])[0];
    if (kind !== 'text') continue;
    const like = /like/i.test(String(n.operator));
    for (const lit of (isNode(n.right) && n.right.type === 'expr_list' ? (n.right.value as Node[]) : [n.right as Node])) {
      if (lit?.type !== 'single_quote_string' || !String(lit.value)) continue;
      const text = String(lit.value);
      const core = norm(text);
      if (!core) continue;
      const fits = (v: string) => (like ? norm(v).includes(core) : norm(v) === core);
      const mine = holding(col.name).flatMap((t) => values(t, col.name));
      const hit = mine.filter(fits);
      const put = (to: string) => { sql = sql.replaceAll(`'${text.replaceAll("'", "''")}'`, `'${to.replaceAll("'", "''")}'`); };
      if (hit.length) {
        if (like ? !mine.some((v) => v.toLowerCase().includes(text.replaceAll('%', '').toLowerCase())) : !mine.some((v) => v.toLowerCase() === text.toLowerCase())) put(like ? `%${core.split(' ').join('%')}%` : hit[0]!);
        continue;
      }
      const other = Object.entries(schema.tables).flatMap(([t, d]) => Object.entries(d.fields).filter(([f, [k]]) => k === 'text' && f !== col.name && values(t, f).some((v) => norm(v) === core)).map(([f]) => ({ t, f })));
      const best = other.find((o) => tables.includes(o.t)) ?? other[0];
      if (best) throw new Wrong(`"${text}" is a value of ${best.f} in ${best.t}, not of ${col.name}. Filter by ${best.f}.`);
      if (mine.length) notes.push(`No ${col.name} is like "${text}". ${mine.length <= 12 ? `The values there now are: ${mine.join('; ')}.` : ''}`);
    }
  }

  /** What each column of a select holds, so 74 can be shown as 74%. */
  const kindsOf = (s: Select, inner: Map<string, Kind | null>): (Kind | null)[] => {
    const alias = new Map((s.from ?? []).map((f) => [String(f.as ?? f.table), base(f)]));
    const of = (e: unknown): Kind | null => {
      if (!isNode(e)) return null;
      const c = column(e);
      if (c) {
        const t = c.table ? alias.get(c.table) : [...alias.values()].find((x) => x && schema.tables[x]!.fields[c.name]);
        return (t && schema.tables[t]!.fields[c.name]?.[0]) || inner.get(c.name) || null;
      }
      const name = named(e.name).toLowerCase();
      const args = isNode(e.args) ? (Array.isArray(e.args.value) ? (e.args.value as Node[]) : [e.args.expr]) : [];
      if (name === 'count' || /rank|row_number|ntile|length|instr|julianday/.test(name)) return 'number';
      if (name === 'date') return 'date';
      if (/^(avg|sum|total|min|max|round|abs|coalesce|ifnull|nullif|lag|lead|first_value|last_value)$/.test(name)) {
        const k = of(args[0]);
        return k === 'yesno' && !/min|max|coalesce|ifnull/.test(name) ? 'number' : k;
      }
      if (e.type === 'binary_expr' && (e.operator === '+' || e.operator === '-')) return of(e.left);
      return null;
    };
    return s.columns.flatMap(({ expr, as }) => {
      if (column(expr)?.name === '*') return (s.from ?? []).flatMap((f) => (base(f) ? Object.values(schema.tables[base(f)!]!.fields).map(([k]) => k) : []));
      const k = of(expr);
      const says = as && (/percent|pct|share|rate\b/i.test(as) ? 'percent' : /minutes/i.test(as) ? 'minutes' : /hours|count|number/i.test(as) ? 'number' : null);
      return [says || k];
    });
  };
  const inner = new Map<string, Kind | null>();
  const learn = (s: Select) => kindsOf(s, inner).forEach((k, i) => {
    const c = s.columns[i];
    if (c) inner.set(c.as ?? column(c.expr)?.name ?? '', k);
  });
  selects.filter((s) => s !== ast).reverse().forEach(learn);
  selects.filter((s) => s !== ast).forEach(learn);
  const kinds = kindsOf(ast, inner);

  const cut = /\blimit\s+(\d+)\s*$/i.exec(sql);
  const first = ast.orderby?.[0]?.expr;
  const by = column(first)?.name;
  const at = first?.type === 'number' ? Number(first.value) - 1 : by ? ast.columns.findIndex((c) => c.as === by || column(c.expr)?.name === by) : -1;
  // Read without its limit, so it is known how many there are and whether the last one is tied.
  return { sql: cut ? sql.slice(0, cut.index) : sql, tables, kinds, limit: cut ? Number(cut[1]) : null, sorted: at >= 0 ? at : null, note: notes.join(' ') || null };
}

/** Plain JavaScript, because a worker does not go through our TypeScript loader. */
const WORK = `
process.emitWarning = () => {};
const { workerData, parentPort } = require('node:worker_threads');
const { DatabaseSync } = require('node:sqlite');
const db = new DatabaseSync(':memory:');
for (const t of workerData.tables) {
  db.exec('CREATE TABLE "' + t.name + '" (' + t.fields.map(([n, type]) => '"' + n + '" ' + type).join(', ') + ')');
  const add = db.prepare('INSERT INTO "' + t.name + '" VALUES (' + t.fields.map(() => '?').join(', ') + ')');
  db.exec('BEGIN');
  for (const r of t.rows) add.run(...r);
  db.exec('COMMIT');
}
db.exec('PRAGMA query_only = ON');
parentPort.postMessage(workerData.queries.map((sql) => {
  try {
    const q = db.prepare(sql);
    q.setReturnArrays(true);
    const rows = [];
    let total = 0;
    for (const r of q.iterate()) { if (total++ < 400) rows.push(r); if (total >= 20000) break; }
    return { columns: q.columns().map((c) => c.name), rows, total };
  } catch (e) { return { error: String(e.message) }; }
}));`;
type Raw = { columns: string[]; rows: (string | number | null)[][]; total: number } | { error: string };
const TYPE: Record<Kind, string> = { text: 'TEXT COLLATE NOCASE', id: 'TEXT COLLATE NOCASE', date: 'TEXT', number: 'REAL', minutes: 'REAL', percent: 'REAL', yesno: 'INTEGER' };
function execute(queries: string[], tables: string[], schema: Schema, all: Rows, ms: number): Promise<Raw[]> {
  const data = tables.map((name) => {
    const fields = Object.entries(schema.tables[name]!.fields);
    return { name, fields: fields.map(([n, [k]]) => [n, TYPE[k]]), rows: all[name]!.map((r) => fields.map(([n]) => { const v = r[n] ?? null; return typeof v === 'boolean' ? Number(v) : v; })) };
  });
  return new Promise((resolve, reject) => {
    const worker = new Worker(WORK, { eval: true, execArgv: [], env: {}, workerData: { tables: data, queries }, resourceLimits: { maxOldGenerationSizeMb: 64 } });
    const late = setTimeout(() => { void worker.terminate(); resolve(queries.map(() => ({ error: 'it took too long' }))); }, ms);
    worker.once('message', (r: Raw[]) => { clearTimeout(late); void worker.terminate(); resolve(r); });
    worker.once('error', (e) => { clearTimeout(late); reject(e); });
  });
}

const shortDay = (d: string) => new Intl.DateTimeFormat('en-IN', { timeZone: 'UTC', day: 'numeric', month: 'short' }).format(new Date(`${d}T00:00:00Z`));
/** The figure itself says that it is a percentage or a time. */
const head = (c: string) => word(c.replace(/_(name|percent|minutes)$/, ''));
/** A column the model gave no name to is a count or a sum. */
const heading = (c: string) => (/^count\b/i.test(c) ? 'Number' : /[(*]/.test(c) ? 'Figure' : head(c));
const DAY = /^\d{4}-\d{2}-\d{2}$/;
/** Draws rows as they are. Null when they do not make a chart. */
export function figure(title: string, wanted: Figure['kind'], columns: string[], kinds: Kind[], rows: Value[][]): Figure | null {
  const numeric = (k: Kind) => k === 'number' || k === 'minutes' || k === 'percent';
  const names = kinds.flatMap((k, i) => (k === 'text' || k === 'date' || k === 'yesno' ? [i] : []));
  const figures = kinds.flatMap((k, i) => (numeric(k) ? [i] : []));
  if (rows.length < 2 || !names.length || !figures.length) return null;
  // One unit for one axis.
  const kind = kinds[figures[0]!]!;
  let series = figures.filter((i) => kinds[i] === kind).slice(0, 3).map((i) => ({ name: heading(columns[i]!), at: (r: Value[]) => r[i] ?? null }));
  let key = (r: Value[]) => names.map((i) => (kinds[i] === 'date' && DAY.test(String(r[i])) ? shortDay(String(r[i])) : String(r[i] ?? 'None'))).join(', ');
  // Time runs along the axis, in whichever order the two were selected.
  // A list of people with the day each was last active is about the people, not about time.
  const dated = names.find((i) => kinds[i] === 'date');
  const lead = dated !== undefined && !(names[0] !== dated && names.length > 2 && new Set(rows.map((r) => r[names[0]!])).size === rows.length) ? dated : names[0]!;
  // People without a course, say, have no name and no figure here, so there is nothing to draw for them.
  rows = rows.filter((r) => (r[lead] ?? null) !== null || figures.some((i) => Number(r[i] ?? 0) !== 0));
  let list = rows;
  const split = names.find((i) => i !== lead) ?? lead;
  const groups = names.length === 2 ? [...new Set(rows.map((r) => String(r[split] ?? 'None')))] : [];
  const leads = [...new Set(rows.map((r) => String(r[lead] ?? 'None')))];
  if (groups.length > 1 && groups.length <= 3 && leads.length > 1 && new Set(rows.map((r) => `${r[lead]}|${r[split]}`)).size === rows.length && (rows.length === leads.length * groups.length || (kinds[lead] === 'date' && kind !== 'percent'))) {
    // On a day without a row, a count is zero. An average is unknown, so those are not drawn.
    // One row for each name and group becomes one line or bar for each group.
    const value = figures[0]!;
    key = (r) => String(r[lead] ?? 'None');
    list = leads.map((l) => rows.find((r) => String(r[lead] ?? 'None') === l)!);
    series = groups.map((g) => ({ name: g, at: (r) => rows.find((x) => key(x) === key(r) && String(x[split] ?? 'None') === g)?.[value] ?? (rows.length < leads.length * groups.length ? 0 : null) }));
  } else if (names.length === 1 || new Set(rows.map((r) => String(r[lead]))).size === rows.length) key = (r) => String(r[lead] ?? 'None');
  list = list.filter((r) => series.every((s) => s.at(r) !== null));
  const time = list.length > 1 && list.every((r) => DAY.test(key(r)));
  let points = list.map((r) => ({ label: key(r), values: series.map((s) => Number(s.at(r))) }));
  if (time) {
    points.sort((a, b) => (a.label < b.label ? -1 : a.label > b.label ? 1 : 0));
    // A week without anything is a zero, not a gap that is skipped.
    if (kind !== 'percent' && points.every((p) => new Date(`${p.label}T00:00:00Z`).getUTCDay() === 1)) for (let d = points[0]!.label, last = points.at(-1)!.label; d < last && points.length < 60; d = addDays(d, 7)) if (!points.some((p) => p.label === d)) points.push({ label: d, values: series.map(() => 0) });
    points.sort((a, b) => (a.label < b.label ? -1 : 1));
    points = points.slice(-SHOWN);
  }
  points = points.slice(0, SHOWN);
  // Two checks on one day are two points. Two people with one name cannot be told apart.
  if (points.length < 2 || (!(time && names.length === 1) && new Set(points.map((p) => p.label)).size < points.length)) return null;
  // Slices are parts of one whole, so a pie needs one count for each name, and few of them.
  const pie = wanted === 'pie' && !time && kind !== 'percent' && series.length === 1 && points.length <= 8 && points.every((p) => p.values[0]! >= 0) && points.some((p) => p.values[0]! > 0);
  const hours = kind === 'minutes' && Math.max(...points.flatMap((p) => p.values)) >= 120;
  return {
    kind: pie ? 'pie' : time && wanted === 'line' ? 'line' : 'bar', title, unit: kind === 'percent' ? '%' : kind === 'minutes' ? (hours ? 'hours' : 'minutes') : '',
    labels: points.map((p) => (time ? shortDay(p.label) : p.label)), series: series.map((s, i) => ({ name: s.name, values: points.map((p) => Math.round((p.values[i]! / (hours ? 60 : 1)) * 10) / 10) })),
  };
}

/** Runs up to three queries. Each gives its rows, or says in words what to change. */
export async function look(queries: Query[], schema: Schema, all: Rows, least = 2, ms = 4000): Promise<(Found | { problem: string })[]> {
  const checked = queries.map((q) => {
    try {
      return check(q.sql, schema, all);
    } catch (e) {
      if (e instanceof Wrong) return { problem: e.message };
      throw e;
    }
  });
  const ready = checked.filter((c): c is Checked => 'sql' in c);
  const raw = ready.length ? await execute(ready.map((c) => c.sql), [...new Set(ready.flatMap((c) => c.tables))], schema, all, ms) : [];
  return checked.map((c, i) => {
    if (!('sql' in c)) return c;
    const r = raw[ready.indexOf(c)]!;
    // A field that is one collection further away is reached by joining, so the way is given with the refusal.
    const lost = 'error' in r ? /no such column: (?:\w+\.)?(\w+)/.exec(r.error)?.[1] : undefined;
    const home = lost && Object.keys(schema.tables).find((t) => !c.tables.includes(t) && schema.tables[t]!.fields[lost] && schema.edges.some((e) => e.includes(t) && c.tables.some((u) => e.includes(u))));
    const edge = home && schema.edges.find((e) => e.includes(home) && c.tables.some((u) => e.includes(u)));
    if ('error' in r && edge) return { problem: `${lost} is not in ${c.tables.join(' or ')}. It is in ${home}: JOIN ${home} on ${edge[2].join(' and ')}.` };
    if ('error' in r) return { problem: `SQLite says: ${r.error}. Text needs single quotes. ${c.tables.map((t) => card(t, schema)).join(' ')}` };
    const { title, chart } = queries[i]!;
    const kinds = r.columns.map((_, k): Kind => {
      const cells = r.rows.map((x) => x[k]).filter((v) => v !== null && v !== undefined);
      const known = c.kinds.length === r.columns.length ? c.kinds[k] : null;
      if (cells.some((v) => typeof v === 'string')) return known === 'id' ? 'id' : cells.every((v) => DAY.test(String(v))) ? 'date' : 'text';
      return known && !['text', 'date', 'id'].includes(known) ? known : cells.length ? 'number' : known ?? 'text';
    });
    const small = kinds.findIndex((k, n) => k === 'percent' && !/100/.test(c.sql) && /\//.test(c.sql) && r.rows.some((x) => Number(x[n]) > 0) && r.rows.every((x) => Number(x[n]) <= 1));
    if (small >= 0) return { problem: `${r.columns[small]} is a share between 0 and 1. Multiply it by 100.0.` };
    // Scores are out of 100 already, and the model sometimes makes them percentages a second time.
    const large = /\b100(\.0*)?\b/.test(c.sql) ? kinds.findIndex((k, n) => (k === 'percent' || (k === 'number' && /score|quiz|explaining|share|rate\b/i.test(r.columns[n]!) && !/count|number/i.test(r.columns[n]!))) && r.rows.some((x) => Number(x[n]) > 100.5)) : -1;
    if (large >= 0) return { problem: `${r.columns[large]} goes above 100. Scores and shares in the records are already out of 100, so do not multiply them by 100.` };
    // Ids are for joining. Nobody wants to read them.
    const keep = r.columns.flatMap((_, k) => (kinds[k] === 'id' && kinds.some((x) => x !== 'id') ? [] : [k]));
    const most = Math.min(c.limit ?? SHOWN, SHOWN);
    const rows = r.rows.slice(0, most);
    const last = rows.at(-1);
    const tied = c.limit && last && c.sorted !== null ? r.rows.slice(most).filter((x) => x[c.sorted!] === last[c.sorted!]).length : 0;
    const heads = keep.map((k) => heading(r.columns[k]!));
    const ranks = new Set(c.tables.flatMap((t) => schema.tables[t]!.rank?.field ?? []));
    // Nobody asked for this one, so it is drawn only when it says one thing.
    const single = least === 2 || keep.filter((k) => ['number', 'percent', 'minutes'].includes(kinds[k]!)).length === 1;
    const drawn = chart && single && rows.length >= least && figure(title, chart, keep.map((k) => r.columns[k]!), keep.map((k) => (ranks.has(r.columns[k]!) ? 'id' : kinds[k]!)), rows.map((x) => keep.map((k) => x[k] ?? null)));
    const notes = [
      !r.total && 'Nothing matched.', !r.total && c.note,
      tied && `${tied} more ${tied === 1 ? 'has' : 'have'} the same value as the last one, so do not call it the only one.`,
      drawn && `A ${drawn.kind} chart of this is shown under your reply.`, drawn && chart === 'pie' && drawn.kind !== 'pie' && 'A pie does not fit these figures, so say that bars are shown instead.', chart && !drawn && rows.length > 0 && least === 2 && 'This cannot be drawn. A chart needs at least 2 rows, with one name or date first and then figures of one unit.',
    ].filter(Boolean);
    return {
      table: { title: `${title}${r.total > rows.length ? ` (${rows.length} of ${r.total}${tied ? `, and ${tied} more ${tied === 1 ? 'has' : 'have'} the same value as the last one` : ''})` : ''}`, columns: heads, rows: rows.map((x) => keep.map((k) => show(x[k] ?? null, kinds[k]!))) },
      total: r.total, chart: drawn || null, note: notes.join(' ') || null, key: `${[...c.tables].sort().join()} ${heads.join()} ${[...c.sql.matchAll(/'((?:[^']|'')*)'/g)].map((m) => norm(m[1]!)).sort().join()}`,
    };
  });
}
