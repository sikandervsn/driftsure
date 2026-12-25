// Reads what the customer's test tool wrote, whatever tool it is, into one list of questions.
import { createHash } from 'node:crypto';

const idOf = (...what) => createHash('sha1').update(JSON.stringify(what)).digest('hex').slice(0, 10);
const plain = (text, most = 100) => { const line = String(text ?? '').replace(/\s+/g, ' ').trim(); return line.length > most ? line.slice(0, most - 1) + '…' : line; };
const number = (v) => { const n = typeof v === 'string' ? Number(v.trim().replace(/^\$/, '').replace(/^(\d*),(\d+)$/, '$1.$2') || NaN) : v; return Number.isFinite(n) ? n : undefined; };

/** Answers to the same question become one entry. Cost, length and time count only where there was an answer. */
function gather(answers, kind, made) {
  const rows = new Map();
  for (const { id, name, topic, verdict, ...numbers } of answers) {
    if (!rows.has(id)) rows.set(id, { id, name, topic: topic || undefined, asked: 0, right: 0, errors: 0, cost: undefined, length: undefined, time: undefined });
    const row = rows.get(id);
    if (verdict === null) { row.errors++; continue; }
    row.asked++;
    if (verdict) row.right++;
    for (const [what, value] of Object.entries(numbers)) if (value !== undefined) row[what] = (row[what] ?? 0) + value;
  }
  if (!rows.size) throw Object.assign(new Error('The file has no questions in it. Did the test run?'), { empty: true });
  return { kind, rows: [...rows.values()], made };
}

// ---- promptfoo

const NAMES = ['question', 'query', 'input', 'message', 'prompt', 'text', 'task'];
const runtime = (key) => key.startsWith('_') || key === 'sessionId';                      // promptfoo itself adds these, new ones every night
const pick = (o, names) => { for (const n of names) { const key = Object.keys(o ?? {}).find((k) => k.toLowerCase() === n); if (key && ['string', 'number'].includes(typeof o[key]) && o[key] !== '') return o[key]; } };

const model = (r) => (typeof r.provider === 'string' ? r.provider : r.provider?.label || r.provider?.id || 'unknown model'), prompt = (r) => r.prompt?.label ?? r.prompt?.raw ?? '';
/** One entry for each answer, in the order of the file. */
function answersOf(results) {
  const models = new Set(results.map(model)), prompts = new Set(results.map((r) => r.promptIdx ?? 0)), made = new Set();
  const answers = results.map((r) => {
    const vars = Object.fromEntries(Object.entries(r.vars ?? r.testCase?.vars ?? {}).filter(([k]) => !runtime(k))), about = r.testCase?.description || r.description, served = r.response?.metadata?.model;
    made.add(model(r) + (typeof served === 'string' && !model(r).endsWith(served) ? ` (${served})` : ''));
    const group = [models.size > 1 && model(r), prompts.size > 1 && prompt(r)].filter(Boolean), name = plain(about || pick(vars, NAMES) || Object.values(vars).find((v) => typeof v === 'string' && v) || JSON.stringify(vars));
    return {
      id: idOf(about ?? '', vars, r.testCase?.assert ?? [], ...group), name: name + group.map((g) => ` [${plain(g, 40)}]`).join(''), topic: plain(pick(r.testCase?.metadata, TOPIC), 60),
      verdict: r.success ? true : r.failureReason === 2 || (r.failureReason === undefined && r.error && !r.gradingResult) ? null : false,
      cost: number(r.cost), length: number(r.response?.tokenUsage?.completion), time: number(r.latencyMs),
    };
  });
  return { answers, models: [...made].sort() };
}

function promptfoo(results, version) {
  const { answers, models } = answersOf(results);
  return gather(answers, 'promptfoo', { models, tool: version ? `promptfoo ${version}` : 'promptfoo' });
}

/** The same file with nothing but the wrong answers to the chosen questions: promptfoo asks exactly these again. */
export function failures(text, ids) {
  const results = parse(text), list = Array.isArray(results) ? results : results.results?.results ?? results.results, { answers } = answersOf(list);
  return JSON.stringify({ results: { version: 3, results: list.filter((_, i) => ids.has(answers[i].id) && answers[i].verdict === false) } });
}

// ---- JUnit: pytest, DeepEval, Jest and many others

const SIGNS = { lt: '<', gt: '>', amp: '&', quot: '"', apos: "'" };
const unescape = (t) => t.replace(/&(?:#x([0-9a-f]+)|#(\d+)|(\w+));/gi, (all, hex, dec, name) => (hex ? String.fromCodePoint(parseInt(hex, 16)) : dec ? String.fromCodePoint(+dec) : SIGNS[name] ?? all));
const attributes = (t) => Object.fromEntries([...t.matchAll(/([\w:.-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g)].map(([, k, a, b]) => [k, unescape(a ?? b)]));
/** The service did not answer: that says nothing about the quality of the answers. */
const NO_ANSWER = /time[d ]?-?\s?out|rate.?limit|overloaded|unavailable|connection|internal.?server|bad gateway|APIError|\b(429|500|502|503|504|529)\b/i;

function junit(text) {
  const clean = text.replace(/<!\[CDATA\[[\s\S]*?\]\]>|<!--[\s\S]*?-->/g, ''), answers = [];
  for (const [, head, body = ''] of clean.matchAll(/<testcase\b((?:"[^"]*"|'[^']*'|[^>"'])*?)(?:\/>|>([\s\S]*?)<\/testcase>)/g)) {
    const { name = '', classname = '', time } = attributes(head), failure = body.match(/<failure\b((?:"[^"]*"|'[^']*'|[^>"'])*)>/), why = failure && attributes(failure[1]).message;
    if (/<skipped\b/.test(body)) continue;
    const silent = /<error\b/.test(body) || (failure && why && !/^\s*assert/i.test(why) && NO_ANSWER.test(why));
    answers.push({ id: idOf(classname, name), name: plain(name), topic: plain(classname, 60), verdict: silent ? null : !failure, time: number(time) === undefined ? undefined : number(time) * 1000 });
  }
  return gather(answers, 'junit', { models: [], tool: 'JUnit' });
}

// ---- tables: CSV, JSON lines, JSON lists

const TOPIC = ['topic', 'category', 'group', 'area', 'section', 'suite', 'tag'], ID = ['id', 'question_id', 'test_id', 'case_id'], RIGHT = ['right', 'correct', 'passed', 'pass', 'success', 'ok', 'verdict', 'result', 'status', 'score'];
const YES = /^(true|1|1\.0+|yes|y|pass|passed|right|correct|ok|success)$/i, NO = /^(false|0|0\.0+|no|n|fail|failed|wrong|incorrect)$/i, NONE = /^(|error|errored|timeout|skipped|none|null|n\/a|no answer)$/i;

function verdictOf(value) {
  const v = String(value ?? '').trim();
  if (YES.test(v)) return true;
  if (NO.test(v)) return false;
  if (NONE.test(v)) return null;
  throw new Error(number(v) === undefined ? `"${plain(v, 40)}" is neither right nor wrong. Please write 1 for a right answer and 0 for a wrong one.` : `"${v}" is a graded score. Please write 1 for a right answer and 0 for a wrong one: where the border is, only you know.`);
}

function table(list, kind) {
  const made = new Set(), answers = list.map((entry) => {
    const o = Object.fromEntries(Object.entries(entry).map(([k, v]) => [k.trim().toLowerCase().replace(/[\s-]+/g, '_'), v])), name = pick(o, [...NAMES, 'name', 'test', 'case', 'title', 'description', ...ID]), key = RIGHT.find((k) => k in o);
    if (name === undefined || !key) throw new Error(`The table needs a column with the question (for example "question") and a column that says whether the answer was right (for example "right"). It has: ${Object.keys(o).join(', ')}.`);
    const model = pick(o, ['model', 'provider']), seconds = Object.keys(o).find((k) => /^(time|latency|duration)(_?\(s\)|_s|_sec|_seconds)$|^seconds$/.test(k)), time = number(pick(o, ['time_ms', 'latency_ms', 'duration_ms', 'ms', 'latency', 'time', 'duration']));
    if (model) made.add(String(model));
    return {
      id: idOf(pick(o, ID) ?? name), name: plain(name), topic: plain(pick(o, TOPIC), 60), verdict: o.error && !/^(false|0|none|null)$/i.test(String(o.error)) ? null : verdictOf(o[key]),
      cost: number(pick(o, ['cost', 'cost_usd', 'price'])), length: number(pick(o, ['output_tokens', 'completion_tokens', 'tokens', 'length'])), time: seconds && number(o[seconds]) !== undefined ? number(o[seconds]) * 1000 : time,
    };
  });
  return gather(answers, kind, { models: [...made].sort(), tool: kind === 'csv' ? 'CSV' : 'JSON' });
}

/** A CSV file as a list of objects. */
function csv(text) {
  const head = text.split(/\r?\n/, 1)[0], sign = [',', ';', '\t'].map((s) => [head.split(s).length, s]).sort((a, b) => b[0] - a[0])[0][1], lines = [[]];
  let cell = '', quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) { if (c !== '"') cell += c; else if (text[i + 1] === '"') { cell += '"'; i++; } else quoted = false; } else if (c === '"' && !cell.trim()) { cell = ''; quoted = true; } else if (c === sign) { lines.at(-1).push(cell); cell = ''; } else if (c === '\n') { lines.at(-1).push(cell); cell = ''; lines.push([]); } else if (c !== '\r') cell += c;
  }
  lines.at(-1).push(cell);
  const [names, ...rest] = lines.filter((l) => l.some((c) => c.trim()));
  return rest.map((l) => Object.fromEntries(names.map((n, i) => [n, l[i] ?? ''])));
}

/** JSON, or one JSON object in each line. */
function parse(text) {
  try { return JSON.parse(text); } catch (error) {
    try { return text.split(/\r?\n/).filter((l) => l.trim()).map((l) => JSON.parse(l)); } catch { throw new Error(`The file with the results is not complete or not correct JSON: ${error.message}`); }
  }
}

const clean = (text) => String(text).replace(/^\ufeff/, '').trim();
/** The list of answers in a JSON file. null: there is none. */
const listOf = (data) => (Array.isArray(data) ? data : Array.isArray(data.results?.results) ? data.results.results : Array.isArray(data.results) ? data.results : null);
const isPromptfoo = (data, list) => Array.isArray(data.results?.results) || list.some((r) => r?.testCase || r?.failureReason !== undefined);

/** A file with several AIs: [name, a file with the answers of this one only] for each. With one AI, but several instructions: one for each instruction. Else an empty list. */
export function split(text) {
  const t = clean(text), json = /^[[{]/.test(t), data = json ? parse(t) : null, list = json ? listOf(data) : !t.startsWith('<') && /[,;\t]/.test(t.split(/\r?\n/, 1)[0]) ? csv(t) : null;
  if (!list) return [];
  const foo = json && isPromptfoo(data, list), column = (names) => (r) => { const key = Object.keys(r ?? {}).find((k) => names.includes(k.trim().toLowerCase())); return key === undefined ? undefined : plain(r[key], 60); };
  for (const of of foo ? [model, (r) => plain(prompt(r), 60) + ' '.repeat(r.promptIdx ?? 0)] : [column(['model', 'provider']), column(['version', 'variant', 'prompt_version'])]) {
    const names = [...new Set(list.map(of))].filter((n) => n !== undefined);
    if (names.length > 1) return names.map((n) => [n.trim(), JSON.stringify(foo ? { results: { version: 3, results: list.filter((r) => of(r) === n) }, metadata: data.metadata } : list.filter((r) => of(r) === n))]);
  }
  return [];
}

/** The answers of one night: { kind, rows, made }. kind: how the file is written. made: the models that answered, and the tool. */
export function read(text) {
  const t = clean(text);
  if (!t) throw new Error('The file with the results is empty.');
  if (t.startsWith('<')) return junit(t);
  if (/^[[{]/.test(t)) {
    const data = parse(t), list = listOf(data);
    if (list) return isPromptfoo(data, list) ? promptfoo(list, data.metadata?.promptfooVersion) : table(list, 'lines');
    if (pick(data, NAMES) !== undefined) return table([data], 'lines');
  } else if (/[,;\t]/.test(t.split(/\r?\n/, 1)[0])) return table(csv(t), 'csv');
  throw new Error('The file with the results is not recognised. It can be the JSON file of promptfoo, JUnit XML, CSV or JSON lines.');
}
