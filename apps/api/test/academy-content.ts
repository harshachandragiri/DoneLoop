/** What the made-up training institute teaches. Each syllabus is given to the AI, which suggests the topics, as an admin would do on the Programs page. */
export const ACADEMY = { name: 'Tungara Skills Academy', kind: 'training_institute', city: 'Hyderabad' } as const;
export const DOMAIN = 'tungara.example';
export const BATCHES = ['Morning batch', 'Evening batch', 'Weekend batch'] as const;

export interface Program { key: string; title: string; admin: string; level: string; learners: number; syllabus: string }
export const PROGRAMS: Program[] = [
  { key: 'python', title: 'Python Programming', admin: 'Meenakshi Rao', level: 'Beginners who have never written a program', learners: 16, syllabus: `Unit 1. Variables, numbers, strings and input. Dynamic typing and converting between types.
Unit 2. Conditions and loops: if, elif, else, for, while, break, continue, range.
Unit 3. Lists, tuples, dictionaries and sets. Indexing, slicing, mutable and immutable values, list comprehensions.
Unit 4. Functions: parameters, return values, default arguments, scope, and the mutable default argument trap.
Unit 5. Files and exceptions: reading and writing with the with statement, try, except, else, finally.
Unit 6. Classes and objects: __init__, attributes, methods, inheritance.` },
  { key: 'java', title: 'Java Development', admin: 'Imran Qureshi', level: 'Graduates who know the basics of programming', learners: 12, syllabus: `Unit 1. JDK, JRE and JVM, bytecode, primitive types and references.
Unit 2. Classes and objects: constructors, encapsulation, access modifiers, static members.
Unit 3. Inheritance and polymorphism: overriding, overloading, abstract classes and interfaces.
Unit 4. Exception handling: checked and unchecked exceptions, try with resources.
Unit 5. Collections: List, Set, Map, HashMap, equals and hashCode, generics.
Unit 6. Threads: Runnable, synchronized, race conditions, the executor framework.` },
  { key: 'mern', title: 'MERN Full Stack Development', admin: 'Sandhya Kulkarni', level: 'People who know basic HTML, CSS and JavaScript', learners: 14, syllabus: `Unit 1. Modern JavaScript: closures, promises, async and await, the event loop, modules.
Unit 2. React: components, props, state, hooks, effects, keys in lists.
Unit 3. Node.js and Express: routing, middleware, error handling.
Unit 4. REST API design: methods, status codes, idempotency, validation.
Unit 5. MongoDB: documents, embedding against referencing, indexes, aggregation.
Unit 6. Signing in: password hashing, sessions, JSON web tokens, CORS.` },
  { key: 'devops', title: 'DevOps Engineering', admin: 'Prakash Menon', level: 'Working professionals who know basic Linux', learners: 10, syllabus: `Unit 1. Linux and shell: processes, permissions, pipes, environment variables.
Unit 2. Git: commits, branches, merge and rebase, pull requests, resolving conflicts.
Unit 3. Continuous integration and delivery: pipelines, stages, artefacts, rollbacks.
Unit 4. Docker: images and containers, layers, volumes, networks, multi stage builds.
Unit 5. Kubernetes: pods, deployments, services, probes, rolling updates.
Unit 6. Monitoring: metrics, logs, traces, alerts, service level objectives.` },
  { key: 'genai', title: 'Generative AI and Machine Learning', admin: 'Anitha Joseph', level: 'People who know Python and school mathematics', learners: 13, syllabus: `Unit 1. Machine learning basics: supervised and unsupervised learning, training and test data, overfitting.
Unit 2. Measuring models: accuracy, precision, recall, F1 score, confusion matrix, unbalanced data.
Unit 3. Neural networks: layers, activation functions, loss, gradient descent, learning rate.
Unit 4. Transformers: tokens, embeddings, attention, context window.
Unit 5. Prompting: clear instructions, examples in the prompt, temperature, hallucination.
Unit 6. Retrieval augmented generation: chunks, vector search, grounding, evaluating answers.` },
];

const FIRST = ['Aditya', 'Bhargavi', 'Charan', 'Deepika', 'Eshwar', 'Farhan', 'Gayatri', 'Harini', 'Irfan', 'Jyothi', 'Kiran', 'Likhita', 'Mahesh', 'Navya', 'Omkar', 'Pranav', 'Rachana', 'Sai', 'Tejaswini', 'Uday', 'Varsha', 'Wasim', 'Yamini', 'Zubair', 'Akhila', 'Balaji', 'Chitra', 'Dinesh', 'Gopika', 'Hemanth', 'Keerthi', 'Lokesh', 'Madhavi'];
const LAST = ['Reddy', 'Varma', 'Naidu', 'Shaik', 'Krishnan', 'Goud', 'Chowdary', 'Thomas', 'Patil', 'Bose', 'Iyengar', 'Yadav', 'Murthy'];
/** 65 different people. Every first name comes twice, except one, so that "How is Kiran?" has to be asked back. */
export const LEARNERS = Array.from({ length: PROGRAMS.reduce((n, p) => n + p.learners, 0) }, (_, i) => `${FIRST[i % FIRST.length]} ${LAST[(i * 5 + Math.floor(i / FIRST.length)) % LAST.length]}`);
export const mail = (name: string) => `${name.toLowerCase().replace(/ /g, '.')}@${DOMAIN}`;
/** These get an account and never sign in. */
export const ABSENT = new Set([7, 22, 38, 51, 63]);
/** Which program each learner picks. */
export const picks = (() => {
  const left = PROGRAMS.map((p) => p.learners);
  return LEARNERS.map((_, i) => {
    for (let k = 0; ; k++) {
      const n = (i * 3 + k) % PROGRAMS.length;
      if (left[n]!) {
        left[n]!--;
        return n;
      }
    }
  });
})();
