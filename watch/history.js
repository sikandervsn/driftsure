// The stored history, in the format of github-action-benchmark: { lastUpdate, repoUrl, entries: { suite: [{ commit, date, tool, benches }] } }.
// Added are only `computer` (what the yardstick measured) in every run, and `scarp` (what was reported already). The other tool ignores both and keeps them.
import { best, scale } from './read.js';

const HEAD = 'window.BENCHMARK_DATA = ';

export function open(text) {
  const plain = (text ?? '').replace(/^\ufeff/, '').trim();
  if (!plain) return { lastUpdate: 0, repoUrl: '', entries: {} };
  try {
    const data = JSON.parse(plain.startsWith('window.') ? plain.slice(plain.indexOf('=') + 1).replace(/;\s*$/, '') : plain);
    if (typeof data.entries !== 'object' || Array.isArray(data)) throw new Error('"entries" is missing');
    return data;
  } catch (error) {
    throw new Error(`The stored history cannot be read, so nothing was changed: ${error.message}`);
  }
}

/** asScript: for data.js on the branch of the charts; otherwise plain JSON. */
export const save = (data, asScript) => (asScript ? HEAD : '') + JSON.stringify(data, null, 2);

export function add(data, suite, entry, most = Infinity) {
  const runs = (data.entries[suite] ??= []);
  runs.push(entry);
  if (runs.length > most) runs.splice(0, runs.length - most);
  data.lastUpdate = entry.date;
}

/** One speed test through all runs, the newest one last: [{ entry, value }], in the unit of the newest run. */
export function row(data, suite, name, most = 300) {
  const all = data.entries[suite].map((entry) => ({ entry, all: entry.benches.filter((b) => b.name === name) })).filter((r) => r.all.length).map(({ entry, all }) => ({ entry, bench: best(entry.tool, all) })), unit = all.at(-1).bench.unit, out = [];
  for (const { entry, bench } of all) {
    const factor = scale(bench.unit, unit);
    if (factor === null) out.length = 0;
    else out.push({ entry, value: bench.value * factor });
  }
  return out.slice(-most);
}

/** What was told about this speed test: [date of the run, size of the change]. */
export function remember(data, suite, name) {
  const all = () => [data.scarp?.[suite]?.[name] ?? []].flat().filter((note) => Array.isArray(note) && note.length === 2);        // notes in an older or damaged form are skipped
  return {
    /** Something creeps up by `size`: is that news? It is told again only when it has grown by as much as is needed for the first time, or when the run where it was told is long gone. */
    creeps: (runs, size) => {
      const old = data.crept?.[suite]?.[name]; if (Array.isArray(old) && size < old[1] + Math.log(1.08) && runs.some((r) => r.entry.date === old[0])) return false;
      ((data.crept ??= {})[suite] ??= {})[name] = [runs.at(-1).entry.date, +size.toFixed(4)]; return true;
    },
    told: (runs) => all().map(([date, size]) => ({ place: runs.findIndex((r) => r.entry.date === date), size })).filter((c) => c.place >= 0),
    tell: (runs, news) => {
      const here = new Set(data.entries[suite].map((e) => e.date)), kept = all().filter(([date]) => here.has(date));           // also what belongs to runs that were measured in another way
      ((data.scarp ??= {})[suite] ??= {})[name] = [...kept, ...news.map((c) => [runs[c.place].entry.date, +c.size.toFixed(4)])];
    },
  };
}
