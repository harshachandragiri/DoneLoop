import { describe, expect, it } from 'vitest';
import { close, dangling, find, pointing, type Named } from '../src/assistant/names.ts';
import { describe as words, type Schema } from '../src/assistant/records.ts';
import { check, figure, look, path } from '../src/assistant/sql.ts';
import { whole } from '../src/sarvam/client.ts';

const schema: Schema = {
  tables: {
    students: { about: 'Students.', person: 'student_id', rank: { field: 'place', within: 'course' }, fields: { student_id: ['id', ''], student: ['text', ''], group_name: ['text', ''], course: ['text', ''], place: ['number', ''], average_score: ['percent', ''], studied: ['minutes', ''], active: ['yesno', ''], day: ['date', ''] } },
    scores: { about: 'Checks.', fields: { student_id: ['id', ''], course: ['text', ''], topic: ['text', ''], score: ['percent', ''], passed: ['yesno', ''], week: ['date', ''] } },
    groups: { about: 'Groups.', fields: { group_name: ['text', ''], students: ['number', ''] } },
  },
  edges: [['students', 'groups', ['group_name']], ['scores', 'students', ['student_id', 'course']]],
};
const student = (id: string, name: string, course: string, place: number, score: number, group = 'CSE, semester 5') => ({ student_id: id, student: name, group_name: group, course, place, average_score: score, studied: 150, active: place === 1, day: '2026-12-01' });
const rows = {
  students: [student('a1', "Asha D'Souza", 'SQL', 1, 90), student('b2', 'Ravi Rao', 'SQL', 2, 70), student('b2', 'Ravi Rao', 'Maths', 1, 60), student('c3', 'Meera Das', 'Maths', 2, 60, 'CSE, semester 3')],
  scores: [['a1', 'SQL', 90, true, '2026-12-07'], ['b2', 'SQL', 70, true, '2026-12-07'], ['b2', 'SQL', 40, false, '2026-11-23'], ['b2', 'Maths', 60, false, '2026-12-14']].map(([student_id, course, score, passed, week]) => ({ student_id, course, topic: `${course} 1`, score, passed, week })) as never,
  groups: [{ group_name: 'CSE, semester 3', students: 1 }, { group_name: 'CSE, semester 5', students: 2 }],
};
const run = async (sql: string, chart: 'bar' | 'line' | 'pie' | null = null) => (await look([{ title: 'T', sql, chart }], schema, rows))[0]!;
const table = async (sql: string) => {
  const r = await run(sql);
  if ('problem' in r) throw new Error(r.problem);
  return r;
};
const why = async (sql: string) => {
  const r = await run(sql);
  return 'problem' in r ? r.problem : `ran: ${JSON.stringify(r.table.rows)}`;
};

describe('a query the model wrote', () => {
  it('joins, compares and works out shares, and shows each figure in its unit', async () => {
    expect((await table('SELECT course, AVG(average_score) AS average_score, SUM(studied) AS studied, MAX(day) AS last FROM students GROUP BY course ORDER BY course')).table).toEqual({ title: 'T', columns: ['Course', 'Average score', 'Studied', 'Last'], rows: [['Maths', '60%', '5 h', 'Tue, 1 Dec, 2026'], ['SQL', '80%', '5 h', 'Tue, 1 Dec, 2026']] });
    expect((await table('WITH a AS (SELECT student_id, course, AVG(score) AS mean FROM scores GROUP BY student_id, course) SELECT s.student, a.mean, s.active FROM students s JOIN a ON a.student_id = s.student_id AND a.course = s.course WHERE a.mean > 56 ORDER BY a.mean DESC')).table.rows).toEqual([["Asha D'Souza", '90%', 'Yes'], ['Ravi Rao', '60%', 'Yes']]);
    expect((await table("SELECT 100.0 * SUM(CASE WHEN passed = 0 THEN 1 ELSE 0 END) / COUNT(*) AS failed_percent FROM scores WHERE course = 'SQL'")).table).toMatchObject({ columns: ['Failed'], rows: [['33%']] });
  });
  it('never shows an id, and says how many there are and who is equal', async () => {
    const r = await table('SELECT student_id, student, average_score FROM students ORDER BY average_score LIMIT 1');
    expect(r.table).toEqual({ title: 'T (1 of 4, and 1 more has the same value as the last one)', columns: ['Student', 'Average score'], rows: [['Ravi Rao', '60%']] });
    expect(r.note).toContain('do not call it the only one');
  });
  it.each([
    ['DROP TABLE students', /one SELECT/], ['SELECT 1; DELETE FROM students', /one SELECT/], ["INSERT INTO students (student) VALUES ('x')", /one SELECT/], ["ATTACH DATABASE '/etc/passwd' AS x", /one SELECT|could not be read/], ['PRAGMA table_info(students)', /one SELECT|could not be read/],
    ['SELECT * FROM users', /no table users/], ['SELECT * FROM sqlite_master', /no table/], ['SELECT * FROM students WHERE student_id IN (SELECT id FROM users)', /no table users/], ['SELECT main.users.id FROM main.users', /no table|could not be read/],
    ["SELECT load_extension('x')", /not allowed/], ["SELECT readfile('/etc/passwd') AS f", /not allowed/], ['SELECT randomblob(1000000000) AS f FROM students', /not allowed/],
    ['WITH RECURSIVE n(x) AS (SELECT 1 UNION ALL SELECT x + 1 FROM n) SELECT x FROM n', /RECURSIVE|could not be read/],
  ])('refuses %s', async (sql, reason) => expect(await why(sql)).toMatch(reason));
  it('gives up on a query that takes too long, without stopping the server', async () => {
    const many = { ...rows, groups: Array.from({ length: 3000 }, (_, i) => ({ group_name: `g${i}`, students: i })) };
    const slow = look([{ title: 'T', sql: 'SELECT SUM(a.students + b.students + c.students) AS n FROM groups a JOIN groups b ON a.students <> b.students JOIN groups c ON c.students <> a.students', chart: null }], schema, many, 2, 300);
    let ticks = 0;
    const clock = setInterval(() => ticks++, 20);
    expect(await slow).toEqual([{ problem: expect.stringContaining('too long') }]);
    clearInterval(clock);
    expect(ticks).toBeGreaterThan(5);
  });
  it('says how to repair what would give a wrong figure', async () => {
    expect(await why('SELECT s.student, g.students FROM students s, groups g')).toContain('JOIN ... ON');
    expect(await why('SELECT s.student, AVG(c.score) AS x FROM students s JOIN scores c ON c.student_id = s.student_id GROUP BY s.student')).toContain('Add course');
    expect(await why('SELECT g.group_name FROM scores c JOIN groups g ON g.group_name = c.course')).toContain('Go through scores, students, groups');
    expect(await why('SELECT COUNT(*) AS n FROM students')).toContain('COUNT(DISTINCT student_id)');
    expect(await why('SELECT student, course, place FROM students ORDER BY place LIMIT 1')).toContain('its own place 1');
    expect(await why('SELECT student FROM students WHERE course = (SELECT course FROM students LIMIT 1)')).toContain('by chance');
    expect(await why('SELECT SUM(passed) / COUNT(*) AS passed_percent FROM scores')).toContain('100.0');
    expect(await why('SELECT 1.0 * SUM(passed) / COUNT(*) AS passed_percent FROM scores')).toContain('Multiply it by 100.0');
    expect(await why('SELECT group_name, COUNT(*) AS n FROM scores GROUP BY group_name')).toContain('It is in students: JOIN students on student_id and course');
    expect(await why('SELECT salary FROM groups')).toMatch(/no such column: salary.*groups has the fields group_name, students/);
  });
  it('finds a name written a little differently, and says when it is in another field', async () => {
    expect((await table("SELECT student FROM students WHERE group_name = 'cse semester 3'")).table.rows).toEqual([['Meera Das']]);
    expect((await table("SELECT student FROM students WHERE group_name LIKE '%CSE semester 3%'")).table.rows).toEqual([['Meera Das']]);
    expect((await table("SELECT student FROM students WHERE student = 'asha dsouza'")).table.rows).toEqual([["Asha D'Souza"]]);
    // This was the real failure: a section looked for among the courses, and "nobody" as the answer.
    expect(await why("SELECT student FROM students WHERE course = 'CSE semester 5'")).toContain('is a value of group_name');
    expect((await table("SELECT student FROM students WHERE course = 'Physics'")).note).toContain('The values there now are: SQL; Maths.');
  });
  it('describes the collections with what they join with, and knows the way between them', () => {
    expect(words(schema)).toContain('joins with: groups ON group_name; scores ON student_id and course');
    expect(path('scores', 'groups', schema)).toEqual(['scores', 'students', 'groups']);
    expect(path('scores', 'nothing', schema)).toBeNull();
    expect(check('SELECT group_name FROM groups', schema, rows).tables).toEqual(['groups']);
  });
});

describe('a chart from rows', () => {
  it('fills a week without anything with zero, and keeps one unit', async () => {
    const r = await run('SELECT week, COUNT(*) AS checks_taken, AVG(score) AS average_score FROM scores GROUP BY week', 'line');
    expect('chart' in r && r.chart).toEqual({ kind: 'line', title: 'T', unit: '', labels: ['23 Nov', '30 Nov', '7 Dec', '14 Dec'], series: [{ name: 'Checks taken', values: [1, 0, 2, 1] }] });
  });
  it('refuses a condition that can never be true', async () => expect(await run('SELECT * FROM scores WHERE 1=0')).toMatchObject({ problem: expect.stringContaining('never gives a row') }));
  it('puts time along the axis when the group was selected first, and counts a missing week as zero', () => {
    const rows = [['A', '2026-11-23', 6], ['A', '2026-11-30', 14], ['B', '2026-11-30', 15]];
    expect(figure('T', 'line', ['group_name', 'week', 'checks_taken'], ['text', 'date', 'number'], rows)).toMatchObject({ kind: 'line', labels: ['23 Nov', '30 Nov'], series: [{ name: 'A', values: [6, 14] }, { name: 'B', values: [0, 15] }] });
    // An average that is not there is not a zero.
    expect(figure('T', 'line', ['group_name', 'week', 'score_percent'], ['text', 'date', 'percent'], rows)?.series).toHaveLength(1);
  });
  it('makes one line for each of a few groups, and hours out of many minutes', () => {
    const f = figure('T', 'bar', ['course', 'group_name', 'studied_minutes'], ['text', 'text', 'minutes'], [['SQL', 'A', 60], ['SQL', 'B', 90], ['Maths', 'A', 150], ['Maths', 'B', 0]]);
    expect(f).toEqual({ kind: 'bar', title: 'T', unit: 'hours', labels: ['SQL', 'Maths'], series: [{ name: 'A', values: [1, 2.5] }, { name: 'B', values: [1.5, 0] }] });
  });
  it('draws several figures only when a chart was asked for, and never a rank', async () => {
    const sql = "SELECT student, place, average_score FROM students WHERE course = 'SQL'";
    const [asked, not] = await Promise.all([2, 1].map(async (least) => (await look([{ title: 'T', sql, chart: 'bar' }], schema, rows, least))[0]!));
    expect('chart' in asked! && asked.chart?.series.map((s) => s.name)).toEqual(['Average score']);
    expect('chart' in not! && not.chart).toBeNull();
  });
  it('sends back a score that was made a percentage twice', async () => {
    const r = await run('SELECT course, ROUND(AVG(average_score) * 100, 0) AS score FROM students GROUP BY course');
    expect('problem' in r && r.problem).toContain('already out of 100');
  });
  it('draws a pie only of counts that make one whole', () => {
    const pie = (kind: 'number' | 'percent', n: number) => figure('T', 'pie', ['course', 'students'], ['text', kind], Array.from({ length: n }, (_, i) => [`Course ${i}`, i + 1]))?.kind;
    expect([pie('number', 5), pie('percent', 5), pie('number', 12)]).toEqual(['pie', 'bar', 'bar']);
  });
  it('does not draw what makes no picture', () => {
    expect(figure('T', 'bar', ['n'], ['number'], [[1], [2]])).toBeNull();
    // Two checks on one day are both drawn, and people without a course are not a bar.
    expect(figure('T', 'line', ['day', 'score'], ['date', 'percent'], [['2026-12-13', 85], ['2026-12-12', 68], ['2026-12-13', 90]])).toMatchObject({ kind: 'line', series: [{ values: [68, 85, 90] }] });
    expect(figure('T', 'bar', ['course', 'planned', 'studied'], ['text', 'minutes', 'minutes'], [[null, 0, 0], ['SQL', 60, 30], ['Maths', 90, 90]])?.labels).toEqual(['SQL', 'Maths']);
    expect(figure('T', 'bar', ['a', 'n'], ['text', 'number'], [['x', 1]])).toBeNull();
    expect(figure('T', 'bar', ['a', 'n'], ['text', 'number'], [['x', null], ['y', null]])).toBeNull();
  });
});

describe('what a question names', () => {
  const t = (kind: Named['kind'], name: string, id = name, note = ''): Named => ({ kind, id, name, note, field: kind, value: id });
  const things = [t('student', 'Aarav Das', '1', 'A'), t('student', 'Aarav Patel', '2', 'B'), t('student', 'Zoya Ghosh', '3'), t('group', 'CSE, semester 5'), t('group', 'Class 10 A'), t('course', 'SQL'), t('topic', 'SQL joins')];
  const names = (m: string) => find(m, things).links.map((l) => l.name);
  it('finds people, sections and courses, with small mistakes', () => {
    expect(names('who is best in cse semester 5')).toEqual(['CSE, semester 5']);
    expect(names('how is 10a doing')).toEqual(['Class 10 A']);
    expect(names('hows Zoy Ghosh and aarav pattel')).toEqual(expect.arrayContaining(['Zoya Ghosh', 'Aarav Patel']));
    expect(names('explain SQL joins')).toEqual(['SQL joins']);
    expect(names('what should I do next?')).toEqual([]);
  });
  it('knows a course by the one word that no other course has', () => {
    const c = [t('course', 'DevOps Engineering'), t('course', 'Java Development'), t('course', 'MERN Full Stack Development'), t('course', 'Class 9 Science'), t('course', 'Class 10 Science'), t('student', 'Asha Python')];
    const got = (m: string) => find(m, c).links.map((l) => l.name).sort();
    expect(['learners by status in DevOps', 'is java harder than MERN?', 'how is engineering going', 'who is best in science'].map(got)).toEqual([['DevOps Engineering'], ['Java Development', 'MERN Full Stack Development'], [], []]);
  });
  it('gives a choice when it could be two people, and none when the full name says it', () => {
    expect(find('How is Aarav?', things).unsure?.list.map((x) => x.id)).toEqual(['1', '2']);
    expect(find('How is Aarav Das?', things)).toMatchObject({ unsure: null, links: [{ value: '1' }] });
    expect(find('How is Zoya?', things).links).toHaveLength(1);
    expect(find('How many students are called Aarav?', things).unsure).toBeNull();
    expect(find('Aarav Das', [...things, t('student', 'Aarav Das', '9')]).unsure?.list).toHaveLength(2);
  });
  it('allows one wrong letter, but not in short words or numbers', () => {
    expect([close('patel', 'pattel'), close('ghosh', 'ghsoh'), close('meera', 'meena'), close('das', 'dan'), close('10001', '10002'), close('patel', 'reddy')]).toEqual([true, true, true, false, false, false]);
  });
  it('tells "here" from "this week", and a question about nobody from one that is clear', () => {
    expect(['who needs help here?', 'how many of these?', 'who was active this week?', 'What did I do this month'].map(pointing)).toEqual([true, true, false, false]);
    expect(['how is he doing?', 'compare them', 'and what about the other one?', 'us wale ka score kya hai?'].every(dangling)).toBe(true);
    expect(['who needs help?', 'make it 2 hours a day', 'show me the report', 'which students are behind and how do I help them?', 'compare my sections', 'explain that again'].some(dangling)).toBe(false);
  });
});

it('keeps good JSON when the model writes its own marks after it', () => {
  const good = '{"tool":"records","queries":[{"sql":"SELECT \\"a\\" FROM b"}]';
  expect(JSON.parse(whole(`${good}<|tool_calls_section_begin|><|tool_call_begin|>{"tool":"x"}`))).toEqual({ tool: 'records', queries: [{ sql: 'SELECT "a" FROM b' }] });
  expect(JSON.parse(whole('Sure: {"a":1} ok'))).toEqual({ a: 1 });
  // Stopped in blank lines after a finished value. Words that were cut off are not an answer.
  expect(JSON.parse(whole('{"tool":"records","queries":[\n {"sql":"SELECT 1"\n  \n'))).toEqual({ tool: 'records', queries: [{ sql: 'SELECT 1' }] });
  expect(() => JSON.parse(whole('{"text":"They studied 5 ho'))).toThrow();
  // A stray quote among the closing marks. Quotes inside words are not repaired, because that could cut an answer.
  expect(JSON.parse(whole('{"q":[{"sql":"SELECT 1"}]"}"'))).toEqual({ q: [{ sql: 'SELECT 1' }] });
  expect(() => JSON.parse(whole('{"text":"He said "hi" to me","u":""}'))).toThrow();
  expect(JSON.parse(whole('{"a":{"b":[1,2]}}<|end|>{"a":2}'))).toEqual({ a: { b: [1, 2] } });
});
