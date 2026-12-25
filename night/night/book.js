// The history: a text file with one line for each night, made for people as well. git shows every later change of it.

const MOST = 120, VERSION = 1;
const ABOUT = 'One line for each night. "answers" are in the order of "questions": 1 right, 0 wrong, - no answer or not asked, 4/5 asked five times and right four times, 0+2/3 wrong, then asked three more times and right twice.';

export function open(text) {
  const t = (text ?? '').replace(/^\ufeff/, '').trim();
  if (!t) return { about: ABOUT, version: VERSION, level: null, told: null, numbers: {}, questions: [], nights: [] };
  let book;
  try {
    book = JSON.parse(t);
    if (!Array.isArray(book.nights) || !Array.isArray(book.questions)) throw new Error('"questions" or "nights" is missing');
  } catch (error) {
    throw new Error(`The stored history cannot be read, so nothing was changed: ${error.message}`);
  }
  if (book.version > VERSION) throw new Error('The stored history was written by a newer version of this add-on. Please use that version.');
  return book;
}

export function save({ questions, nights, ...rest }) {
  const lines = (list) => (list.length ? `[\n${list.map((x) => JSON.stringify(x)).join(',\n')}\n]` : '[]');
  return `{\n${Object.entries(rest).map(([k, v]) => `${JSON.stringify(k)}: ${JSON.stringify(v)}`).join(',\n')},\n"questions": ${lines(questions)},\n"nights": ${lines(nights)}\n}\n`;
}

const write = ({ asked, right, more }) => (asked ? (asked === 1 ? `${right}` : `${right}/${asked}`) + (more ? `+${more[1]}/${more[0]}` : '') : '-');
const part = (t) => { const [k, n = 1] = t.split('/').map(Number); return [n, k]; };

const none = Object.freeze({ n: 0, k: 0, m: 0, g: 0 }), seen = new Map([['-', none]]), read = new WeakMap();
function cell(text) {
  if (!text) return none;
  let c = seen.get(text);
  if (!c) {
    const [first, again] = text.split('+'), [n, k] = part(first), [m, g] = again ? part(again) : [0, 0];
    c = Object.freeze({ n, k, m, g }); if (seen.size < 5000) seen.set(text, c);
  }
  return c;
}

/** What happened to every question in one night: n asked, k right, m asked again, g right then. Read once and remembered, so nothing may be changed in it. */
export function cells(book, place) {
  const night = book.nights[place], size = book.questions.length, old = read.get(night);
  if (old?.answers === night.answers && old.list.length === size) return old.list;
  const all = night.answers.split(' '), list = Object.freeze(Array.from({ length: size }, (_, i) => cell(all[i])));
  read.set(night, { answers: night.answers, list }); return list;
}

/** Adds a night. rows: as read, with `more` = [asked again, right then]. again: how often unexpected failures were asked again that night. file: a fingerprint of the results, to notice an old file. */
export function add(book, { date, sha, run, made, again, rows, file }) {
  const place = new Map(book.questions.map((q, i) => [q.id, i])), sum = (what) => { const v = rows.map((r) => r[what]).filter((x) => x !== undefined); return v.length ? +v.reduce((s, x) => s + x, 0).toPrecision(8) : undefined; };
  for (const { id, name, topic } of rows) {
    const q = { id, name, ...(topic && { topic }) };
    if (place.has(id)) book.questions[place.get(id)] = q;
    else { place.set(id, book.questions.length); book.questions.push(q); }
  }
  const answers = book.questions.map(() => '-');
  for (const r of rows) answers[place.get(r.id)] = write(r);
  const night = { date: new Date(date).toISOString(), sha, run, models: made.models, tool: made.tool, again, silent: rows.filter((r) => !r.asked).length, ...(file && { file }), answers: answers.join(' ') };
  for (const what of ['cost', 'length', 'time']) { const v = sum(what); if (v !== undefined) night[what] = v; }
  book.nights.push(night);
  if (book.nights.length > MOST) {
    book.nights.splice(0, book.nights.length - MOST);
    const all = book.nights.map((n) => n.answers.split(' ')), used = book.questions.map((_, i) => all.some((a) => (a[i] ?? '-') !== '-'));
    if (used.includes(false)) {
      book.nights.forEach((n, j) => { n.answers = book.questions.map((_, i) => all[j][i] ?? '-').filter((_, i) => used[i]).join(' '); });
      book.questions = book.questions.filter((_, i) => used[i]);
    }
  }
  return book.nights.at(-1);
}

/** The customer is fine with the present level: from now on it is the usual one. */
export function accept(book) {
  book.level = book.told.latest;
  book.told = null;
  book.better = null;
}
