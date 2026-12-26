// What the customer reads: a comment when there is news, and a summary of every run.
import { scale } from './read.js';

const MOST = 30, MARK = 'scarp-speed-report';
const plural = (n, one) => `${n} ${one}${n === 1 ? '' : 's'}`;
const round = (v, digits = 3) => Number(v.toPrecision(digits)).toLocaleString('en-US', { maximumFractionDigits: 6 });

/** 1234567 ns/op -> 1.23 ms/op */
export function show(value, unit) {
  const plain = String(unit).trim().split(/\s/)[0], [up, ...down] = plain.split('/');
  if (['ns', 'us', 'µs', 'ms', 's'].includes(up) && value > 0) {
    const best = ['s', 'ms', 'us', 'ns'].find((u) => value * scale(up, u) >= 1) ?? 'ns';
    return `${round(value * scale(up, best))} ${[best, ...down].join('/')}`;
  }
  return `${round(value)} ${plain}`.trim();
}

export function words(ratio, unit, better) {
  const plain = String(unit).trim().split(/\s/)[0], speed = /^(ns|us|µs|ms|s|sec|msec|usec|nsec)(\/|$)/.test(plain) || /\/s(ec)?$|^ops\//.test(plain), worse = ratio > 1 === (better === 'less');
  if (ratio === Infinity) return 'no longer zero';
  if (ratio === 0) return 'now zero';
  const how = speed ? (worse ? 'slower' : 'faster') : ratio > 1 ? 'higher' : 'lower', much = Math.abs(ratio - 1) * 100;
  if (ratio >= 2) return `${round(ratio, 2)} times as ${speed ? (worse ? 'slow' : 'fast') : 'high'}`;
  return `${much < 10 ? round(much, 2) : Math.round(much)}% ${how}`;
}

/** The last runs as a small curve of signs. */
export function curve(values) {
  const v = values.slice(-MOST), low = Math.min(...v), high = Math.max(...v), signs = [...'▁▂▃▄▅▆▇█'];
  return v.map((x) => (high === low ? '▄' : signs[Math.min(7, Math.floor((8 * (x - low)) / (high - low)))])).join('');
}

/** Text of others in our message: only the first line, nobody is pinged, no other issue is linked, and the table stays whole. */
function harmless(text, most = 60) {
  const line = String(text ?? '').split('\n')[0].trim(), cut = line.length > most ? line.slice(0, most - 1) + '…' : line;
  return cut.replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' })[c]).replace(/([\\|`*_[\]~])/g, '\\$1').replace(/([@#])/g, '$1\u200b');
}
const code = (name) => '`' + String(name).replace(/`/g, "'").replace(/\|/g, '\\|').replace(/\s+/g, ' ') + '`';

const commit = ({ commit: c }) => (c.url ? `[\`${c.id.slice(0, 7)}\`](${c.url})` : `\`${c.id.slice(0, 7)}\``);
const isWorse = (r, c) => c.ratio > 1 === (r.better === 'less');

function line(r, c) {
  const [first, ...others] = c.suspects, run = r.runs[first.place], ago = r.runs.length - 1 - first.place;
  const since = `${commit(run.entry)} ${harmless(run.entry.commit.message)}<br>${ago ? `${plural(ago, 'run')} ago` : 'this run'}${others.length ? `, or ${others.slice(0, 3).map((o) => `${commit(r.runs[o.place].entry)} (${Math.round(o.share * 100)}%)`).join(', ')}` : ''}`;
  const [old, now] = [r.runs[first.place - 1]?.entry.computer?.image, run.entry.computer?.image], other = old && now && old !== now ? '<br>⚠️ In the same run GitHub switched to a new version of the runner image' : '';
  return `| ${isWorse(r, c) ? '🔴' : '🟢'} **${words(c.ratio, r.unit, r.better)}** | ${code(r.name)}<br>${curve(r.values)} | ${show(c.before, r.unit)} → ${show(c.after, r.unit)} | ${since}${other} | ${Math.min(99, Math.round(c.sure * 100))}% |`;
}
const TABLE = '| Change | Speed test | Before → now | Most likely since | How sure |\n|---|---|---|---|---|\n';

function title(news) {
  const slower = new Set(news.filter(([r, c]) => isWorse(r, c)).map(([r]) => r)).size, faster = new Set(news.filter(([r, c]) => !isWorse(r, c)).map(([r]) => r)).size;
  return [slower && `${plural(slower, 'speed test')} got slower`, faster && `${plural(faster, 'speed test')} got faster`].filter(Boolean).join(', ');
}

/** What crept up: many steps, each too small to be told by itself. */
const crept = (results, wanted) => results.filter((r) => r.crept && wanted(r.crept)).sort((a, b) => Math.abs(Math.log(b.crept.ratio)) - Math.abs(Math.log(a.crept.ratio)));
const creeping = (list, most) => (list.length ? `**Little by little:** ${list.slice(0, most).map((r) => `${code(r.name)} is ${words(r.crept.ratio, r.unit, r.better)} than at the beginning of its last ${r.runs.length} runs`).join('; ')}${list.length > most ? `; and ${list.length - most} more` : ''}. No single commit stands out. It can also come from new software on GitHub's computers.\n` : '');

const about = ({ suite, computer }, results) => `<sub>${harmless(suite)}: Driftsure looked at ${plural(Math.max(...results.map((r) => r.runs.length)), 'run')}${computer ? `. This run was measured on ${harmless(computer.cpu)}; differences between computers are taken out` : ''}. A single slow run is no alarm, a lasting change is.</sub>`;

const listed = (results, wanted) => results.flatMap((r) => r.changes.filter(wanted).map((c) => [r, c])).sort(([r, c], [q, d]) => isWorse(q, d) - isWorse(r, c) || Math.abs(Math.log(d.ratio)) - Math.abs(Math.log(c.ratio)));

/** The comment, or null when there is no news. `always`: also without news. */
export function comment(results, info, { always = false } = {}) {
  const news = listed(results, (c) => c.fresh), slow = crept(results, (c) => c.fresh);
  if (!news.length && !slow.length) return always ? `<!-- ${MARK} -->\n### No lasting change in speed\n\n${about(info, results)}` : null;
  const more = news.length - MOST, cc = (info.cc ?? '').split(',').map((n) => n.trim()).filter((n) => /^@[\w/-]+$/.test(n));
  return [`<!-- ${MARK} -->`, `### ${[title(news), slow.length && `${plural(slow.length, 'speed test')} crept up`].filter(Boolean).join(', ')}`, '', ...(news.length ? [TABLE + news.slice(0, MOST).map(([r, c]) => line(r, c)).join('\n'), ''] : []), creeping(slow, 5), more > 0 ? `… and ${more} more in the [summary of this run](${info.runUrl}).\n` : '', about(info, results), cc.length ? `\nCC: ${cc.join(' ')}` : ''].join('\n');
}

/** For a pull request: the single new measurement against the history. null when nothing stands out. */
export function first(results, info, { always = false } = {}) {
  const out = results.filter((r) => r.stands).sort((q, r) => isWorse(r, r) - isWorse(q, q) || Math.abs(Math.log(r.ratio)) - Math.abs(Math.log(q.ratio))), waiting = Math.max(0, ...results.map((r) => r.waiting ?? 0));
  if (!out.length && !always) return null;
  const slower = out.filter((r) => isWorse(r, r)).length, faster = out.length - slower, title = [slower && `${plural(slower, 'speed test')} look${slower === 1 ? 's' : ''} slower`, faster && `${plural(faster, 'speed test')} look${faster === 1 ? 's' : ''} faster`].filter(Boolean).join(', ');
  const table = out.slice(0, MOST).map((r) => `| ${isWorse(r, r) ? '🔴' : '🟢'} **${words(r.ratio, r.unit, r.better)}** | ${code(r.name)}<br>${curve(r.values)} | ${show(r.level, r.unit)} → ${show(r.values.at(-1), r.unit)} | ± ${(r.usual * 100).toFixed(1)}% |`);
  return [`<!-- ${MARK} -->`, `### ${title || 'No clear difference in speed'}`, '', ...(out.length ? ['| Change | Speed test | Until now → this pull request | Usual noise |', '|---|---|---|---|', ...table, ''] : []),
    waiting ? `Driftsure still learns how much ${waiting === 1 ? 'some tests usually move: 1 more run is' : `some tests usually move: ${waiting} more runs are`} needed on the main branch.\n` : '',
    'This is a single measurement: a first sign, no proof. After merging, Driftsure watches whether it lasts.\n', about(info, results)].join('\n');
}

/** The summary of the run: news, earlier changes, and all speed tests as they are now. */
export function summary(results, info) {
  const news = listed(results, (c) => c.fresh), earlier = listed(results, (c) => !c.fresh), waiting = results.filter((r) => r.waiting);
  const table = (list) => TABLE + list.slice(0, 200).map(([r, c]) => line(r, c)).join('\n');
  return [`## ${harmless(info.suite)}: ${news.length ? title(news) : 'No news'}`, '', news.length ? table(news) + '\n' : '', creeping(crept(results, () => true), 30), earlier.length ? `<details><summary>${plural(earlier.length, 'earlier change')}</summary>\n\n${table(earlier)}\n\n</details>\n` : '',
    '| Speed test | Now | Usual noise | Last runs |', '|---|---|---|---|', ...results.slice(0, 500).map((r) => `| ${code(r.name)} | ${r.waiting ? show(r.values.at(-1), r.unit) : show(r.level, r.unit)} | ${r.waiting ? `Driftsure is learning: ${r.runs.length} of ${r.runs.length + r.waiting} runs` : `± ${(r.usual * 100).toFixed(1)}%`}${r.maybe ? `<br>maybe ${words(r.maybe.ratio, r.unit, r.better)} since ${commit(r.runs[r.maybe.place].entry)}: too early to be sure, Driftsure keeps an eye on it` : ''} | ${curve(r.values)} |`), '', about(info, results), ''].join('\n');
}
/** A pull request against the version before it, measured in turns. `all`: also the speed tests without a difference. */
export function turns(list, info, { all = false } = {}) {
  const of = (state) => list.filter((r) => r.state === state), slower = of('slower'), faster = of('faster'), noisy = of('noisy'), is = (l, how) => l.length && `${plural(l.length, 'speed test')} ${l.length === 1 ? 'is' : 'are'} ${how}`;
  const far = (r) => Math.abs(Math.log(r.ratio)), change = (v) => (Number.isFinite(v) && v > 0 ? `${v < 1 ? '−' : '+'}${Math.abs((v - 1) * 100).toFixed(1)}%` : '?'), icon = { slower: '🔴', faster: '🟢', noisy: '⚪', same: '' };
  const row = (r) => `| ${icon[r.state]} **${r.state === 'noisy' ? 'too noisy to say' : r.state === 'same' ? 'no difference' : words(r.ratio, r.unit, r.better)}** | ${code(r.name)} | ${show(r.before, r.unit)} → ${show(r.after, r.unit)} | between ${change(r.low)} and ${change(r.high)} |`;
  const wanted = [...slower.sort((a, b) => far(b) - far(a)), ...faster.sort((a, b) => far(b) - far(a)), ...(all ? [...noisy, ...of('same')] : [])], shown = wanted.slice(0, all ? 500 : MOST);
  return [`<!-- ${MARK} -->`, `### ${[is(slower, 'slower'), is(faster, 'faster')].filter(Boolean).join(', ') || 'No difference in speed found'}`, '', ...(shown.length ? ['| Verdict | Speed test | Before → this pull request | The change lies |', '|---|---|---|---|', ...shown.map(row), ''] : []),
    wanted.length > shown.length ? `… and ${wanted.length - shown.length} more\n` : '', noisy.length && !all ? `${plural(noisy.length, 'speed test')} moved too much to say anything.\n` : '', info.fresh?.length ? `New here, so not compared: ${info.fresh.slice(0, 10).map(code).join(', ')}\n` : '',
    info.touched?.length ? `⚠️ **This pull request changes the speed tests themselves**, so a difference can come from there: ${info.touched.slice(0, 10).map(code).join(', ')}${info.touched.length > 10 ? ` and ${info.touched.length - 10} more` : ''}\n` : '', info.gone?.length ? `⚠️ No longer there, so not compared: ${info.gone.slice(0, 10).map(code).join(', ')}${info.gone.length > 10 ? ` and ${info.gone.length - 10} more` : ''}\n` : '',
    `<sub>${harmless(info.suite)}: measured against \`${info.sha.slice(0, 7)}\` on the same computer, in turns, ${info.pairs} times each. Every difference was measured a second time before it was reported.</sub>\n`].join('\n');
}
export { MARK };
