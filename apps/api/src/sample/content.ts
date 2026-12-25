/** The made-up learner's material. Scores are not written here: the real scoring code works them out from these answers. */
export const GOAL = { title: 'Become a data analyst who answers business questions with SQL', background: 'I run sales reports in Excel at a retail company in Hyderabad. I have never written SQL.' };
export const TOPICS = [
  ['SQL basics', 'Read a table, filter rows and sort results to answer a simple question', 180, []],
  ['Grouping and totals', 'Summarise sales by month, city or product with GROUP BY and HAVING', 240, [0]],
  ['Joining tables', 'Combine customers, orders and products without losing or repeating rows', 300, [1]],
  ['Cleaning messy data', 'Find and handle missing values, duplicates and mixed formats before counting anything', 180, [1]],
  ['Subqueries and CTEs', 'Break a hard question into named steps that another analyst can follow', 240, [2]],
  ['Window functions', 'Rank rows and compare each month with the one before, without collapsing rows', 300, [4]],
  ['Statistics for decisions', 'Say whether a difference is real or only noise, in words a manager understands', 300, [1]],
  ['Honest charts', 'Choose a chart that answers the question and does not mislead', 180, [6]],
  ['Building a dashboard', 'Build one page that a store manager can use every morning', 300, [5, 7]],
  ['Case study: a sales drop', 'Find out why sales fell and present the reason with evidence', 360, [8]],
] as const satisfies readonly (readonly [string, string, number, readonly number[]])[];

interface Paper { name: string; folder: string; daysAgo: number; pages: { title: string; text: string[] }[] }
export const DOCUMENTS: Paper[] = [
  {
    name: 'SQL joins and grouping, class notes.pdf', folder: 'SQL', daysAgo: 20,
    pages: [
      { title: 'Grouping rows', text: [
        'GROUP BY puts rows with the same value into one group and returns one row for each group. Every column in SELECT must either be in GROUP BY or be inside a function such as SUM or COUNT.',
        'WHERE removes rows before grouping. HAVING removes groups after the totals are calculated. A condition on a total, such as SUM(amount) > 10000, therefore belongs in HAVING.',
        'COUNT(*) counts rows. COUNT(phone) counts only the rows where phone is not missing, so the two numbers can differ on the same table.',
      ] },
      { title: 'Joining tables', text: [
        'An INNER JOIN keeps only the rows that match in both tables. A LEFT JOIN keeps every row of the first table and fills the missing side with NULL.',
        'To find customers who never ordered, use a LEFT JOIN from customers to orders and keep the rows where the order id is NULL.',
        'If one order has three payments, joining orders to payments repeats the order three times. Adding up the order amount after that join counts it three times. Total the payments for each order first, then join.',
      ] },
    ],
  },
  {
    name: 'Cleaning checklist for sales data.pdf', folder: 'Practice', daysAgo: 11,
    pages: [{ title: 'Before you count anything', text: [
      'Look for duplicates on the columns that should be unique, such as invoice number. Decide which copy to keep before deleting anything, and write the rule down.',
      'A missing value is not zero. An empty discount may mean no discount or may mean nobody recorded it. Averages skip NULL values, so replacing them with zero lowers the average.',
      'Store dates in one format. The text 03/04/2026 can mean 3 April or 4 March, so convert dates using the format of the source system.',
    ] }],
  },
  {
    name: 'Window functions in one page.pdf', folder: 'SQL', daysAgo: 2,
    pages: [{ title: 'Window functions', text: [
      'A window function calculates across a set of rows but keeps every row in the result. GROUP BY would collapse them into one.',
      'PARTITION BY restarts the calculation for each group, such as each city. ORDER BY inside OVER decides the order in which rows are read.',
      'LAG(sales) returns the value from the previous row, which is how a report compares this month with last month. The first row has no previous row, so LAG returns NULL there.',
    ] }],
  },
];

type Part = [text: string, document: number, page: number, quote: string];
export const ANSWERS: { question: string; daysAgo: number; parts: Part[] }[] = [
  { question: 'Should a condition on a total go in WHERE or HAVING?', daysAgo: 17, parts: [
    ['It goes in HAVING, because that is applied after the totals are calculated.', 0, 1, 'HAVING removes groups after the totals are calculated.'],
    ['WHERE runs earlier, on single rows.', 0, 1, 'WHERE removes rows before grouping.'],
  ] },
  { question: 'How do I find customers who never placed an order?', daysAgo: 13, parts: [
    ['Use a LEFT JOIN from customers to orders, then keep the rows with no order id.', 0, 2, 'use a LEFT JOIN from customers to orders and keep the rows where the order id is NULL'],
  ] },
  { question: 'Can I replace a missing discount with zero?', daysAgo: 8, parts: [
    ['Not automatically. An empty discount may simply not have been recorded.', 1, 1, 'An empty discount may mean no discount or may mean nobody recorded it.'],
    ['It would also pull the average down.', 1, 1, 'Averages skip NULL values, so replacing them with zero lowers the average.'],
  ] },
  { question: 'Which tool is best for dashboards in 2026?', daysAgo: 5, parts: [] },
  { question: 'पिछले महीने से तुलना कैसे करें?', daysAgo: 1, parts: [
    ['LAG पिछली row की value देता है, इसलिए इस महीने की तुलना पिछले महीने से हो सकती है।', 2, 1, 'LAG(sales) returns the value from the previous row, which is how a report compares this month with last month.'],
  ] },
];

/** `options` starts with the right answer. `choice` counts from there, so 0 is right. */
interface Question { about: string; question: string; options: [string, string, string, string]; why: string; choice: number; sure: 1 | 2 | 3; from?: [document: number, page: number, quote: string] }
interface Attempt { topic: number; daysAfter: number; questions: Question[]; points: [point: string, covered: 'yes' | 'partly' | 'no', quote: string | null][]; explain: string; asked: string; reply: string; spoken: boolean; feedback: string }
export const CHECKS: Attempt[] = [
  {
    topic: 0, daysAfter: 0, spoken: false,
    questions: [
      { about: 'Filtering rows', question: 'You need orders from Hyderabad or Pune worth more than ₹5,000. Which condition is right?', options: ["(city = 'Hyderabad' OR city = 'Pune') AND amount > 5000", "city = 'Hyderabad' OR city = 'Pune' AND amount > 5000", "city = 'Hyderabad' AND city = 'Pune' AND amount > 5000", "city = 'Hyderabad, Pune' AND amount > 5000"], why: 'AND is applied before OR, so without brackets every Hyderabad order would pass, whatever its amount.', choice: 0, sure: 2 },
      { about: 'Missing values in a filter', question: "A report uses WHERE status <> 'cancelled'. Orders with no status are missing from it. Why?", options: ['A comparison with NULL is never true, so those rows are dropped', 'NULL is treated the same as cancelled', 'The filter only works on numbers', 'Rows without a status are deleted by the query'], why: 'Any comparison with NULL gives unknown, and WHERE keeps only rows where the condition is true.', choice: 0, sure: 1 },
      { about: 'Sorting', question: 'Your manager wants the ten largest orders. What must come before LIMIT 10?', options: ['ORDER BY amount DESC', 'ORDER BY amount', 'WHERE amount = MAX', 'GROUP BY amount'], why: 'LIMIT takes the first rows, so they must be sorted from largest to smallest first.', choice: 0, sure: 3 },
      { about: 'Unique values', question: 'You want the list of cities you sell in, each shown once. What do you use?', options: ['SELECT DISTINCT city', 'SELECT city ORDER BY city', 'SELECT COUNT(city)', 'SELECT city LIMIT 1'], why: 'DISTINCT removes repeated rows from the result.', choice: 0, sure: 3 },
    ],
    points: [['WHERE chooses rows before anything else is returned', 'yes', 'WHERE decides which rows I get'], ['Missing values need IS NULL', 'yes', 'for empty ones I have to write IS NULL'], ['ORDER BY sorts, and LIMIT cuts after sorting', 'yes', 'first sort from big to small and then LIMIT'], ['Selecting only needed columns keeps queries clear', 'no', null]],
    explain: 'A table is like one Excel sheet. SELECT is the columns I want and WHERE decides which rows I get, for example only Hyderabad orders. If I want the top ten I first sort from big to small and then LIMIT it to ten.',
    asked: 'What happens to orders where the city was never filled in?',
    reply: 'They do not match anything, so a normal filter loses them. for empty ones I have to write IS NULL, equals does not work.',
    feedback: 'You explained filtering and sorting clearly, with a real example. Next time, mention why you pick only the columns you need.',
  },
  {
    topic: 1, daysAfter: 0, spoken: true,
    questions: [
      { about: 'WHERE and HAVING', question: 'You need cities whose total sales passed ₹10 lakh. Where does the condition go?', options: ['In HAVING, on SUM(amount)', 'In WHERE, on SUM(amount)', 'In WHERE, on amount', 'In ORDER BY, on SUM(amount)'], why: 'The total exists only after grouping, and HAVING is the step that runs after grouping.', choice: 1, sure: 3, from: [0, 1, 'HAVING removes groups after the totals are calculated.'] },
      { about: 'Counting missing values', question: 'COUNT(*) gives 500 and COUNT(phone) gives 420 on the same table. What does that tell you?', options: ['80 rows have no phone number', '80 phone numbers are repeated', 'The table has 920 rows', 'One of the two queries is wrong'], why: 'COUNT on a column skips rows where it is missing.', choice: 0, sure: 2, from: [0, 1, 'COUNT(phone) counts only the rows where phone is not missing'] },
      { about: 'Columns in a grouped query', question: 'A query groups by city but also selects customer_name. What is the problem?', options: ['One city has many names, so there is no single value to show', 'Names cannot be selected with numbers', 'City must be selected last', 'There is no problem'], why: 'Each group gives one row, so every other column needs a function or must be part of the group.', choice: 2, sure: 2, from: [0, 1, 'Every column in SELECT must either be in GROUP BY or be inside a function such as SUM or COUNT.'] },
      { about: 'Average of averages', question: 'You average the monthly averages to get a yearly average order value. When is that wrong?', options: ['When months have different numbers of orders', 'When there are twelve months', 'When amounts are in rupees', 'It is never wrong'], why: 'Each month then counts the same, however few orders it had. Divide the total amount by the total orders instead.', choice: 0, sure: 2 },
    ],
    points: [['A group returns one row for each value', 'yes', 'ek city ke liye ek hi row aati hai'], ['HAVING filters groups after totals', 'no', null], ['COUNT(*) and COUNT(column) differ when values are missing', 'partly', 'COUNT se rows count hote hain'], ['Selected columns must be grouped or summarised', 'no', null]],
    explain: 'GROUP BY matlab same cheez ko ek saath rakhna. Jaise city wise sales, toh ek city ke liye ek hi row aati hai aur SUM se total mil jaata hai. COUNT se rows count hote hain.',
    asked: 'Agar mujhe sirf woh cities chahiye jinka total 10 lakh se zyada hai, toh condition kahan likhun?',
    reply: 'WHERE mein likh sakte ho, WHERE SUM amount greater than 10 lakh, usse filter ho jaayega.',
    feedback: 'City wise example se grouping achhe se samjhaya. Ab WHERE aur HAVING ka order dobara dekho, kyunki total grouping ke baad hi banta hai.',
  },
  {
    topic: 1, daysAfter: 3, spoken: true,
    questions: [
      { about: 'Order of steps', question: 'A query has both WHERE amount > 0 and HAVING COUNT(*) > 5. What happens first?', options: ['Rows with amount 0 or less are removed', 'Groups with five rows or fewer are removed', 'Both happen together', 'The result is sorted'], why: 'WHERE works on rows before grouping, HAVING on groups after it.', choice: 0, sure: 3, from: [0, 1, 'WHERE removes rows before grouping.'] },
      { about: 'Grouping by two columns', question: 'You group by city and month. How many rows does Hyderabad get?', options: ['One for each month that has sales', 'Exactly one', 'One for each order', 'Two'], why: 'A group is one combination of city and month.', choice: 0, sure: 2 },
      { about: 'Share of the total', question: 'Which pair gives the share of cancelled orders for each city?', options: ['Cancelled orders divided by all orders, grouped by city', 'Cancelled orders grouped by city', 'All orders divided by cities', 'Cancelled orders divided by all orders in India'], why: 'A share needs the matching total underneath, inside the same group.', choice: 0, sure: 3 },
      { about: 'Unique customers', question: 'You need the number of different customers each month. Which function is right?', options: ['COUNT(DISTINCT customer_id)', 'COUNT(*)', 'SUM(customer_id)', 'COUNT(customer_id)'], why: 'A customer with four orders would otherwise be counted four times.', choice: 3, sure: 2 },
    ],
    points: [['A group returns one row for each value', 'yes', 'har group ki ek row banti hai'], ['HAVING filters groups after totals', 'yes', 'total banne ke baad HAVING lagta hai'], ['COUNT(*) and COUNT(column) differ when values are missing', 'yes', 'COUNT phone mein khaali wale nahi ginte'], ['Selected columns must be grouped or summarised', 'yes', 'SELECT mein jo column hai woh GROUP BY mein hona chahiye ya SUM ke andar']],
    explain: 'Pehle WHERE rows hataata hai, phir har group ki ek row banti hai. total banne ke baad HAVING lagta hai, isliye 10 lakh wali condition HAVING mein jaayegi.',
    asked: 'Kya main city ke saath customer ka naam bhi dikha sakti hoon?',
    reply: 'Nahi, SELECT mein jo column hai woh GROUP BY mein hona chahiye ya SUM ke andar. Aur COUNT phone mein khaali wale nahi ginte, COUNT star mein sab ginte hain.',
    feedback: 'Bahut badhiya, WHERE aur HAVING ka farak ab saaf hai. Ek cheez dekho: alag customers ginne ke liye DISTINCT chahiye.',
  },
  {
    topic: 2, daysAfter: 1, spoken: true,
    questions: [
      { about: 'Keeping unmatched rows', question: 'You need every customer, including those who never ordered. Which join starts from customers?', options: ['LEFT JOIN orders', 'INNER JOIN orders', 'CROSS JOIN orders', 'RIGHT JOIN orders'], why: 'A LEFT JOIN keeps every row of the first table.', choice: 0, sure: 3, from: [0, 2, 'A LEFT JOIN keeps every row of the first table and fills the missing side with NULL.'] },
      { about: 'Repeated rows after a join', question: 'Total sales doubled after you joined payments. What is the likely cause?', options: ['Orders with several payments were repeated', 'The payments table has negative amounts', 'The join removed some orders', 'SUM does not work after a join'], why: 'Each extra match repeats the order row, and the amount is added again.', choice: 0, sure: 3, from: [0, 2, 'joining orders to payments repeats the order three times'] },
      { about: 'Finding missing matches', question: 'After a LEFT JOIN, how do you keep only customers with no orders?', options: ['WHERE orders.id IS NULL', 'WHERE orders.id = 0', 'WHERE customers.id IS NULL', "WHERE orders.id = 'none'"], why: 'The missing side is filled with NULL, so that is what you look for.', choice: 0, sure: 2, from: [0, 2, 'keep the rows where the order id is NULL'] },
      { about: 'Filter in the wrong place', question: "You LEFT JOIN orders, then add WHERE orders.status = 'paid'. What happens to customers without orders?", options: ['They disappear, because their status is NULL', 'They stay, with an empty status', 'They are counted as paid', 'The query fails'], why: 'The filter runs after the join and drops the NULL rows. Put the condition in the ON part to keep them.', choice: 0, sure: 1 },
      { about: 'Join keys', question: 'Two tables share the column city. Why is it a poor key for joining customers to stores?', options: ['Many customers and stores share a city, so rows multiply', 'Text columns cannot be joined', 'City names are too long', 'It is a good key'], why: 'A key should identify one row on at least one side.', choice: 0, sure: 2 },
    ],
    points: [['INNER JOIN keeps only matching rows', 'yes', 'inner join only gives customers who have an order'], ['LEFT JOIN keeps all rows of the first table', 'yes', 'left join gives me all customers even if the order side is empty'], ['One to many joins repeat rows and inflate totals', 'yes', 'the order comes three times and the sum becomes wrong'], ['Joins need a key that identifies a row', 'partly', 'we connect them with customer id']],
    explain: 'Customers are in one table and orders in another, and we connect them with customer id. An inner join only gives customers who have an order. A left join gives me all customers even if the order side is empty.',
    asked: 'What can go wrong if one order was paid in three parts?',
    reply: 'Then if I join payments, the order comes three times and the sum becomes wrong. So first I add up payments for each order and then join.',
    feedback: 'Strong explanation, especially the repeated payments. Say also why customer id works as a key and city does not.',
  },
  {
    topic: 3, daysAfter: 1, spoken: false,
    questions: [
      { about: 'Missing is not zero', question: 'Half of the discount column is empty. What should you do before reporting the average discount?', options: ['Find out what empty means, then say how many rows were left out', 'Replace every empty value with 0', 'Delete all rows with an empty discount', 'Use the largest discount instead'], why: 'Empty may mean "none" or "not recorded", and the two give different averages.', choice: 1, sure: 3, from: [1, 1, 'Averages skip NULL values, so replacing them with zero lowers the average.'] },
      { about: 'Duplicates', question: 'The same invoice number appears twice with different amounts. What comes first?', options: ['Find out which copy is right and write the rule down', 'Delete the second one', 'Add the two amounts', 'Keep both, since the amounts differ'], why: 'Deleting before deciding can remove the correct row.', choice: 0, sure: 2, from: [1, 1, 'Decide which copy to keep before deleting anything, and write the rule down.'] },
      { about: 'Date formats', question: 'A file has the date 03/04/2026. How do you read it safely?', options: ['Check the format used by the system it came from', 'Assume the month comes first', 'Assume the day comes first', 'Keep it as text'], why: 'The text alone can mean 3 April or 4 March.', choice: 2, sure: 3, from: [1, 1, 'can mean 3 April or 4 March'] },
      { about: 'Mixed spellings', question: 'City has the values Bengaluru, Bangalore and BENGALURU. What does GROUP BY city return?', options: ['Three separate groups', 'One group', 'An error', 'Only the most common spelling'], why: 'Grouping compares exact text, so the names must be made the same first.', choice: 0, sure: 2 },
    ],
    points: [['A missing value is different from zero', 'no', null], ['Check for duplicates on columns that should be unique', 'yes', 'check if the same invoice number is there two times'], ['Bring dates and names to one format', 'partly', 'city names should be same spelling'], ['Record every cleaning rule', 'no', null]],
    explain: 'Before making the report I check if the same invoice number is there two times. Also city names should be same spelling otherwise the groups are split. Empty cells I fill with 0 so that the formula works.',
    asked: 'If a shop forgot to enter the discount, is 0 the right value for it?',
    reply: 'In Excel I always put 0, so the average does not give an error. I think it is fine.',
    feedback: 'You check duplicates and spellings in the right place. Work on missing values: filling them with 0 changes the average without anyone noticing.',
  },
];
