// What travels between a customer's history and the judge: how often each question was right in each night, and what the nights cost.
// No question, no answer, no topic, no name of a model, no commit. Topics become numbers, 0 is none.
const KINDS = ['cost', 'length', 'time'];

export function pack(book) {
  const names = [...new Set(book.questions.map((q) => q.topic).filter(Boolean))], { level = null, told, better, numbers = {} } = book;
  return {
    topics: book.questions.map((q) => names.indexOf(q.topic) + 1),
    nights: book.nights.map(({ date, answers, silent, again, aside, cost, length, time }) => ({ date, answers, silent, again, aside: aside && 'worse', cost, length, time })),
    level, better, told: told ? { since: told.since, latest: told.latest, ticket: told.ticket ? 1 : null } : null,
    numbers: Object.fromEntries(KINDS.filter((k) => numbers[k]).map((k) => [k, numbers[k]])),
  };
}

/** One night in parts that can be judged on their own, so that none takes long: the answers, and each number that was measured tonight. */
export const split = (q) => [{ ...q, part: 'answers' }, ...KINDS.filter((k) => q.nights.at(-1)[k] > 0).map((part) => ({
  part, topics: q.topics, nights: q.nights.map((n) => ({ date: n.date, answers: n.answers, silent: n.silent, [part]: n[part] })), numbers: q.numbers[part] ? { [part]: q.numbers[part] } : {},
}))];

/** The answers to the parts, as one. */
export const join = ([first, ...more]) => ({ v: first.v, list: more.flatMap((m) => m.list), state: { ...first.state, numbers: Object.assign({}, first.state.numbers, ...more.map((m) => m.state.numbers)) } });

/** Puts the names back into the answer, and what has to be remembered into the book. Returns { v, list }. */
export function unpack(book, { v, list, state }) {
  const topics = [...new Set(book.questions.map((q) => q.topic).filter(Boolean))], old = book.told, named = (l) => l.map((b) => ({ ...b, question: book.questions[b.question] }));
  for (const what of ['broken', 'more']) if (v[what]) v[what] = named(v[what]);
  if (v.topics) v.topics = v.topics.map((t) => ({ ...t, topic: topics[t.topic - 1] }));
  if (v.ticket) v.ticket = old?.ticket ?? null;
  book.level = state.level; if (state.better !== undefined) book.better = state.better;
  book.told = state.told && { ...(old?.since === state.told.since && old), ...state.told, ticket: old?.since === state.told.since ? old.ticket : null };
  Object.assign(book.numbers, state.numbers);
  for (const place of state.aside) book.nights[place].aside = 'worse';
  return { v, list };
}
