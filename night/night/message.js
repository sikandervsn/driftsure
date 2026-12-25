// What the customer reads: the summary of every night, the ticket for a real problem, and the notes in it.
import { NAME } from './name.js';

const ROWS = 20, NIGHTS = 30, LATELY = 7, MEASURED = 5000;
const plural = (n, one) => `${n.toLocaleString('en-US')} ${one}${n === 1 ? '' : 's'}`;
const round = (v, digits = 2) => Number(v.toPrecision(digits)).toLocaleString('en-US', { maximumFractionDigits: 8 });
const and = (list) => (list.length < 2 ? list.join('') : `${list.slice(0, -1).join(', ')} and ${list.at(-1)}`);
const big = (text) => text[0].toUpperCase() + text.slice(1);

/** Thursday, 17 December */
export function day(date) {
  const part = (what) => new Date(date).toLocaleDateString('en-GB', { ...what, timeZone: 'UTC' });
  return `${part({ weekday: 'long' })}, ${part({ day: 'numeric' })} ${part({ month: 'long' })}`;
}

/** Text of others in our message: one line, nobody is pinged, nothing is linked, and the table stays whole. */
export function harmless(text, most = 90) {
  const line = String(text ?? '').replace(/\s+/g, ' ').trim(), cut = line.length > most ? line.slice(0, most - 1) + '…' : line;
  return cut.replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' })[c]).replace(/([\\|`*_[\]~])/g, '\\$1').replace(/([@#]|:(?=\/\/))/g, '$1\u200b');
}
const code = (name) => '`' + String(name).replace(/`/g, "'").replace(/\|/g, '\\|').replace(/\s+/g, ' ') + '`';

// ---- right and wrong

/** Questions, or answers when every question is asked several times. */
const unit = ({ nights }) => (/(^| )\d+\//.test(nights.at(-1).answers) ? 'answers' : 'questions');
const since = (v, { nights }, place = v.since) => day(nights[place].date);
const usually = (v, info) => `Usually ${Math.round(v.expected.right)} of ${v.tonight.of} ${unit(info)} are right (${v.expected.low} to ${v.expected.high}).`;

/** What it was in the nights since the drop. */
function lately(v, info) {
  const list = v.lately.slice(-LATELY), same = list.every((n) => n.of === v.tonight.of), counts = and(list.map((n) => (same ? `${n.right}` : `${n.right} of ${n.of}`)));
  return `${v.lately.length === 1 ? 'On' : 'Since'} ${since(v, info)} it was ${v.lately.length > LATELY ? 'lately ' : ''}${counts}.`;
}

const failing = (list) => `${plural(list.length, 'usually right question')} fail${list.length === 1 ? 's' : ''}`;
function headline(v, info) {
  const { state, tonight, silent = tonight.silent } = v;
  if (state === 'learning') return `learning, night ${v.nights} of ${v.need}`;
  if (state === 'not measured') return `not measured, ${silent} of ${tonight.of + silent} questions got no answer`;
  if (state === 'not judged') return `not judged yet, ${tonight.right} of ${tonight.of} right`;
  if (state === 'usual') return `as usual, ${tonight.right} of ${tonight.of} right`;
  if (state === 'still worse') return `still worse, since ${since(v, info)}`;
  if (state === 'usual again') return `usual again since ${since(v, info, v.until)}`;
  if (state === 'better') return `better since ${since(v, info)}`;
  if (v.ticket || v.latest > v.since) return `worse again since ${since(v, info, v.latest)}`;
  return v.broken.length > 1 ? `${failing(v.broken)} since ${since(v, info)}` : `fewer right answers since ${since(v, info)}, ${tonight.right} instead of ${Math.round(v.expected.right)} of ${tonight.of}`;
}

/** Tried on some ten thousand nights: rarer than MEASURED cannot be claimed. */
const chance = (v) => `Chance alone does something like this ${v.once > MEASURED ? `less than once in ${MEASURED.toLocaleString('en-US')}` : `about once in ${round(v.once)}`} nights.`;

function table(list, most = ROWS) {
  const again = list.some((b) => b.again[1]), row = ({ question, before, since: now, again: more }) => `| ${harmless(question.name)} | ${before.join(' of ')} | ${now.join(' of ')} |${again ? ` ${more[1] ? more.join(' of ') : ''} |` : ''}`;
  return [`| Question | Right before | Right since then |${again ? ' Asked again |' : ''}`, `|---|---|---|${again ? '---|' : ''}`, ...list.slice(0, most).map(row), ...(list.length > most ? ['', `… and ${list.length - most} more.`] : [])].join('\n');
}
const topics = (list) => (list.some((t) => t.broken > 1) ? `By topic: ${list.slice(0, 6).map((t) => `${harmless(t.topic, 40)} ${t.broken} of ${t.of}`).join(', ')}.` : '');

/** What else changed between the last good night and the first bad one. That is a hint, no proof. */
function where({ nights, commits, repoUrl }, good, bad) {
  const [a, b] = [nights[good], nights[bad]], names = (n) => and(n.models.map(code)), compare = a && `${repoUrl}/compare/${a.sha}...${b.sha}`, out = [];
  if (!a) return '';
  const model = a.models.join() !== b.models.join(), own = a.sha !== b.sha, tool = a.tool !== b.tool;
  out.push(!a.models.length || !b.models.length ? 'Your test tool does not say which model answered.' : model ? `The model has another name now: ${names(a)} → **${names(b)}**.` : `The model still has the same name: ${names(b)}.`);
  out.push(!own ? 'No commit in your repository.' : commits?.count ? `[${plural(commits.count, 'commit')}](${compare}) in your repository:\n${commits.list.slice(0, 5).map((c) => `  - [\`${c.sha.slice(0, 7)}\`](${c.url}) ${harmless(c.title)}`).join('\n')}${commits.count > 5 ? `\n  - and ${commits.count - 5} more` : ''}` : `[Your repository changed](${compare}).`);
  if (tool) out.push(`Another version of the test tool: ${code(a.tool)} → **${code(b.tool)}**.`);
  const outside = !model && !own && !tool ? '\n\nSo the reason is probably outside: a provider can change a model without changing its name, or the data your AI reads has changed.' : '';
  return `### What else changed since ${day(a.date)}, the last good night\n\n${out.map((l) => `- ${l}`).join('\n')}${outside}`;
}

// ---- cost, length and time

const WORDS = { cost: ['Cost of an answer', 'costs', 'more', 'less', 'much'], length: ['Length of an answer', 'is', 'longer', 'shorter', 'long'], time: ['Time for an answer', 'takes', 'longer', 'less time', 'long'] };
const share = (ratio) => `${Math.round(Math.abs(ratio - 1) * 100)}%`;
/** costs 30% more, is 40% shorter, takes 3.1 times as long */
const how = ({ what, ratio }, [, verb, up, down, many] = WORDS[what]) => `${verb} ${ratio >= 2 ? `${round(ratio)} times as ${many}` : `${share(ratio)} ${ratio > 1 ? up : down}`}`;
const icon = ({ what, ratio }) => (ratio < 1 && what !== 'length' ? '🟢' : '🟡');
function value({ what }, v, { nights }) {
  if (what === 'cost') return `${/^promptfoo/.test(nights.at(-1).tool) ? '$' : ''}${round(v)}`;
  return what === 'time' ? (v >= 1000 ? `${round(v / 1000)} s` : `${round(v)} ms`) : round(v, 3);
}
const sure = (x) => `${Math.min(99, Math.round(x.sure * 100))}% sure`;
const started = (x, { nights }) => day(nights[x.since ?? nights.length - 1].date);

function numbersTable(list, info) {
  const says = (x) => (x.state === 'first sign' ? `${icon(x)} ${how(x)}: a first sign, no proof yet` : x.state === 'changed' ? `${icon(x)} ${how(x)} since ${started(x, info)}, ${sure(x)}` : x.state === 'usual' ? 'as usual' : x.state);
  return list.length ? ['| | Now | Usual | |', '|---|---|---|---|', ...list.map((x) => `| ${WORDS[x.what][0]} | ${value(x, x.now, info)} | ${x.usual === null ? '' : value(x, x.usual, info)} | ${says(x)} |`)].join('\n') : '';
}

/** In a ticket only what stands out: it can point to the reason. */
function outstanding(list, info) {
  const known = list.filter((x) => x.usual !== null), out = known.filter((x) => Math.abs(Math.log(x.ratio)) > Math.log(1.2)).map((x) => `${WORDS[x.what][0].toLowerCase()} ${value(x, x.now, info)} instead of ${value(x, x.usual, info)}`);
  return out.length ? `The answers themselves are different too: ${and(out)}.` : known.length ? `${big(and(known.map((x) => x.what)))} of the answers ${known.length > 1 ? 'are' : 'is'} about as usual.` : '';
}

// ---- the messages

const foot = (info) => `<sub>[This run](${info.runUrl}) · ${info.historyUrl ? `[All nights](${info.historyUrl}) · ` : ''}${NAME}</sub>`;
const join = (...parts) => parts.filter(Boolean).join('\n\n') + '\n';

const what = (v, list = v.broken) => (list.length ? [list.length > 1 ? `### ${failing(list)}` : '### A usually right question fails', table(list), topics(v.topics)] : ['No single question stands out: the loss is spread over many of them.']);

const FINE = 'Is the new level fine for you? Then close this ticket **as not planned**: from then on it counts as usual.';

/** The ticket for a real problem. */
export function ticket(v, numbers, info) {
  const first = v.latest > v.since ? { ...v, ticket: null, latest: v.since, state: 'worse' } : { ...v, ticket: null, state: 'worse' };
  return {
    title: `🔴 ${info.name}: ${headline(first, info)}`,
    body: join(`**${usually(v, info)} ${lately(v, info)}**`, v.once ? chance(v) : '', ...what(v), where(info, v.good, v.latest), outstanding(numbers, info),
      `**What now?**\n- Repaired? Just close this ticket. The night watch checks it and says here whether it worked.\n- ${FINE}\n- When the answers are right again, the ticket closes itself.`, foot(info)),
  };
}

/** A note in the ticket: worse again, or usual again. */
export function note(v, numbers, info) {
  if (v.state === 'usual again') {
    return join(`### 🟢 ${big(headline(v, info))}`, `Now ${v.tonight.right} of ${v.tonight.of} ${unit(info)} are right, usual is ${v.expected.low} to ${v.expected.high}. The bad time began on ${since(v, info)} and lasted ${plural(v.until - v.since, 'night')}.`, foot(info));
  }
  return join(`### 🔴 ${big(headline({ ...v, ticket: true }, info))}`, `${usually(v, info)} Now it is ${v.tonight.right}. ${chance(v)}`, ...what({ ...v, topics: [] }, v.more ?? []), where(info, v.good, v.latest), outstanding(numbers, info), foot(info));
}

/** Somebody closed the ticket as done, but it is not. */
export const stillWorse = (v, info) => join('### 🔴 Closed as done, but the answers are still worse', `${usually(v, info)} ${lately(v, info)}`, ...what({ ...v, topics: [] }), FINE, foot(info));

/** One line about the cost. */
export function costLine(x, info) {
  const sign = x.state === 'first sign', verb = how(x);
  return `${info.name}: an answer ${sign ? verb.replace(/^costs/, 'cost') : verb} ${sign ? 'on' : 'since'} ${started(x, info)}`;
}

/** Only cost gets a ticket of its own: length and time explain, but nobody has to act on them. */
export function costTicket(x, numbers, info) {
  const sign = x.state === 'first sign', bad = x.since ?? info.nights.length - 1;
  return {
    title: `🟡 ${costLine(x, info)}`,
    body: join(`**Usually an answer costs ${value(x, x.usual, info)}, ${sign ? 'on' : 'since'} ${started(x, info)} it was ${value(x, x.now, info)}.**`,
      sign ? 'This is one night: a first sign, no proof. The night watch goes on looking and says here whether it stays.' : `This change is real: ${sure(x)}.`, outstanding(numbers.filter((n) => n.what !== 'cost'), info), where(info, bad - 1, bad), foot(info)),
  };
}

export function costNote(x, info) {
  if (x.state === 'usual again') return join('### 🟢 The cost is usual again', `An answer costs ${value(x, x.now, info)} now, usual is ${value(x, x.usual, info)}. It was a single peak.`, foot(info));
  return join(`### ${icon(x)} An answer ${how(x)} since ${started(x, info)}`, `${value(x, x.now, info)} instead of ${value(x, x.usual, info)}, ${x.state === 'changed' ? sure(x) : 'a first sign, no proof yet'}.`, foot(info));
}

/** The share of right answers in the last nights, as a small curve of signs. */
function curve({ nights }) {
  const right = nights.slice(-NIGHTS).map((n) => { let of = 0, k = 0; for (const a of n.answers.split(' ')) if (a !== '-') { const [r, m = 1] = a.split('+')[0].split('/').map(Number); k += r; of += m; } return of ? k / of : null; }), known = right.filter((x) => x !== null), low = Math.min(...known), high = Math.max(...known);
  return known.length < 2 ? '' : `Right answers, last ${right.length} nights: ${right.map((x) => (x === null ? '·' : high === low ? '▄' : '▁▂▃▄▅▆▇█'[Math.min(7, Math.floor((8 * (x - low)) / (high - low)))])).join('')} (${Math.round(low * 100)}% to ${Math.round(high * 100)}%)`;
}

function chanceOrNot({ failed, again, cleared }) {
  const who = `${plural(failed, 'usually right question')} failed`, rest = failed - cleared;
  if (!failed) return 'No usually right question failed.';
  if (!again) return `${who}. They were not asked again (see "again-command"), so nobody knows yet whether that was chance.`;
  if (!cleared) return `${who}, also when asked again. That alone proves nothing yet, it is watched.`;
  return `${who}. Asked again, ${rest ? cleared : 'all'} of them were right: that was chance.${rest ? ` The other ${rest === 1 ? 'one is' : `${rest} are`} watched.` : ''}`;
}

/** The summary of the run, the same order every night: the answer, why, the numbers, the last nights. */
export function summary(v, numbers, info) {
  const { state, tonight, sees } = v, all = tonight.of + (state === 'learning' || state === 'not measured' ? 0 : tonight.fresh), hint = tonight.fresh > all / 2;
  const sign = { worse: '🔴', 'still worse': '🔴', learning: '⚪', 'not measured': '⚪', 'not judged': '⚪' }[state] ?? '🟢', usual = v.expected && `Now ${tonight.right} of ${tonight.of} ${unit(info)} are right, usual is ${v.expected.low} to ${v.expected.high}.`;
  const main = {
    learning: () => [`${tonight.right} of ${tonight.of} ${unit(info)} were right. The night watch speaks up when it knows ${v.need} nights: then it knows what is usual here.`],
    'not measured': () => ['Too many questions got no answer. That says nothing about the quality, so this night does not count.'],
    'not judged': () => [`${v.why} This night is stored, and the next one catches up.`],
    usual: () => [`Usual is ${v.expected.low} to ${v.expected.high}.`, chanceOrNot(v.unexpected)],
    'usual again': () => [usual, `The bad time began on ${since(v, info)} and lasted ${plural(v.until - v.since, 'night')}.`],
    better: () => [usual, `${chance(v)} From now on this is the usual level.`],
    'still worse': () => [`${usually(v, info)} ${lately(v, info)}`, ...what(v)],
    worse: () => [`**${usually(v, info)} ${lately(v, info)}**`, chance(v), ...what(v, v.more?.length ? v.more : v.broken), where(info, v.good, v.latest)],
  }[state]();
  return join(`## ${sign} ${harmless(info.name)}: ${headline(v, info)}`, info.ticketUrl ? `[The ticket](${info.ticketUrl})` : '', ...main,
    tonight.silent && state !== 'not measured' ? `${plural(tonight.silent, 'question')} got no answer (server error or time-out). They do not count as wrong.` : '',
    hint ? `⚠️ ${tonight.fresh} of ${all} questions were never asked before. Is there a date or a random number in their text? Then the night watch cannot recognise them the next night. Please give every question a fixed name or text.` : tonight.fresh ? `${plural(tonight.fresh, 'question')} ${tonight.fresh === 1 ? 'is' : 'are'} new and only learned so far.` : '',
    numbersTable(numbers, info), curve(info),
    sees ? `What would be noticed here: ${sees.breaks ? `${plural(sees.breaks, 'usually right question')} that break${sees.breaks === 1 ? 's' : ''} in the same night, or, within a week, ` : ''}about ${Math.max(1, Math.round(sees.loss))} fewer right answers every night.` : '', foot(info));
}

/** One line for the log. */
export const line = (v, info) => `${info.name}: ${headline(v, info)}`;
