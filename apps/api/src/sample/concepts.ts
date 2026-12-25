/** What must be understood in the first topics. `rests` names earlier ones as [topic, place in its list]. */
export const CONCEPTS: { topic: number; list: { name: string; idea: string; rests: [topic: number, place: number][] }[] }[] = [
  { topic: 0, list: [
    { name: 'Filtering rows', idea: 'WHERE chooses rows before anything else is returned', rests: [] },
    { name: 'Missing values in filters', idea: 'Missing values need IS NULL', rests: [[0, 0]] },
    { name: 'Sorting and limiting', idea: 'ORDER BY sorts, and LIMIT cuts after sorting', rests: [[0, 0]] },
    { name: 'Choosing columns', idea: 'Selecting only needed columns keeps queries clear', rests: [] },
  ] },
  { topic: 1, list: [
    { name: 'One row for each group', idea: 'A group returns one row for each value', rests: [[0, 0]] },
    { name: 'WHERE and HAVING', idea: 'HAVING filters groups after totals', rests: [[0, 0], [1, 0]] },
    { name: 'Counting missing values', idea: 'COUNT(*) and COUNT(column) differ when values are missing', rests: [[0, 1]] },
    { name: 'Columns in a grouped query', idea: 'Selected columns must be grouped or summarised', rests: [[0, 3], [1, 0]] },
  ] },
  { topic: 2, list: [
    { name: 'Inner join', idea: 'INNER JOIN keeps only matching rows', rests: [] },
    { name: 'Left join', idea: 'LEFT JOIN keeps all rows of the first table', rests: [[2, 0], [0, 1]] },
    { name: 'Repeated rows', idea: 'One to many joins repeat rows and inflate totals', rests: [[2, 0]] },
    { name: 'Join keys', idea: 'Joins need a key that identifies a row', rests: [[2, 0]] },
  ] },
  { topic: 3, list: [
    { name: 'Missing is not zero', idea: 'A missing value is different from zero', rests: [[0, 1], [1, 2]] },
    { name: 'Finding duplicates', idea: 'Check for duplicates on columns that should be unique', rests: [] },
    { name: 'One format', idea: 'Bring dates and names to one format', rests: [] },
    { name: 'Recording rules', idea: 'Record every cleaning rule', rests: [] },
  ] },
];
/** Which concept each written question tests, by its short name. Questions on something else are left out. */
export const TESTS: Record<string, [topic: number, place: number]> = {
  'Filtering rows': [0, 0], 'Missing values in a filter': [0, 1], Sorting: [0, 2], Ranges: [0, 0], 'Pattern search': [0, 0],
  'WHERE and HAVING': [1, 1], 'Order of steps': [1, 1], 'Counting missing values': [1, 2], 'Columns in a grouped query': [1, 3], 'Grouping by two columns': [1, 0], 'Several totals': [1, 0],
  'Keeping unmatched rows': [2, 1], 'Finding missing matches': [2, 1], 'Filter in the wrong place': [2, 1], 'Repeated rows after a join': [2, 2], 'Join order': [2, 2], 'Join keys': [2, 3],
  'Missing is not zero': [3, 0], Duplicates: [3, 1], 'Date formats': [3, 2], 'Mixed spellings': [3, 2],
};
