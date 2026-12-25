// Reads the output of the benchmark tools. Names and units are those of github-action-benchmark (MIT licence), so that its stored history can go on.

const number = (text) => Number(String(text).replaceAll(',', ''));
const lines = (text) => text.split(/\r?\n/);

function json(text, how) {
  try {
    return JSON.parse(text);
  } catch (error) {
    throw new Error(`This is not the JSON file that ${how} writes: ${error.message}`);
  }
}

function go(text, { packageAlways = false } = {}) {
  const out = [], packages = new Set(lines(text).filter((l) => l.startsWith('pkg: ')).map((l) => l.slice(5).trim()));
  let where = '';
  for (const line of lines(text)) {
    if (line.startsWith('pkg: ')) where = line.slice(5).trim();
    const [, name, , times, rest] = line.match(/^(Benchmark\S*?)(-\d+)?\s+(\d+)\s+(\S.*)$/) ?? [];
    if (!name) continue;
    const end = where.split('/').slice(-2), named = end.length > 1 && [end.join('/'), end.join('_')].some((s) => name.includes(s));
    const full = packages.size > 1 && where && (packageAlways || !named) ? `${name} (${where})` : name, parts = rest.trim().split(/\s+/);
    for (let i = 0; i + 1 < parts.length; i += 2) out.push({ name: i ? `${full} - ${parts[i + 1]}` : full, value: number(parts[i]), unit: parts[i + 1], extra: `${times} times` });
  }
  return out;
}

const cargo = (text) => lines(text).map((l) => l.match(/^test (.+?)\s+\.\.\. bench:\s+([\d,.]+) (\w+\/\w+) \(\+\/- ([\d,.]+)\)/)).filter(Boolean)
  .map(([, name, value, unit, range]) => ({ name, value: number(value), unit, range: `± ${range.replaceAll(',', '')}` }));

const benchmarkjs = (text) => lines(text).map((l) => l.match(/^(.*) x ([\d,.]+)\s+(\S+)\s+((?:±|\+-)[^%]+%) \((\d+) runs? sampled\)$/)).filter(Boolean)
  .map(([, name, value, unit, range, runs]) => ({ name: name.trim(), value: number(value), unit, range, extra: `${runs} samples` }));

const pytest = (text) => json(text, 'pytest --benchmark-json').benchmarks.map((b) => ({ name: b.fullname, value: b.stats.ops, unit: 'iter/sec', range: `stddev: ${b.stats.stddev}`, extra: `mean: ${b.stats.mean * 1000} msec\nrounds: ${b.stats.rounds}` }));

const googlecpp = (text) => json(text, '--benchmark_format=json').benchmarks.filter((b) => !b.error_occurred && !['stddev', 'cv'].includes(b.aggregate_name))
  .map((b) => ({ name: b.name, value: b.real_time, unit: `${b.time_unit}/iter`, extra: `iterations: ${b.iterations}\ncpu: ${b.cpu_time} ${b.time_unit}\nthreads: ${b.threads}` }));

const catch2 = (text) => [...text.matchAll(/^(\S.*?) +(\d+) +(\d+) +[\d.]+ (?:ns|us|ms|s) *\r?\n +([\d.]+) (ns|us|ms|s) .*\r?\n +([\d.]+) (?:ns|us|ms|s) /gm)]
  .map(([, name, samples, iterations, value, unit, range]) => ({ name, value: number(value), unit, range: `± ${range}`, extra: `${samples} samples\n${iterations} iterations` }));

function julia(text) {
  const walk = ([kind, group], path) => Object.entries(group.data).flatMap(([key, value]) => {
    if (value[0] === 'BenchmarkGroup') return walk(value, [...path, key]);
    if (value[0] !== 'TrialEstimate') throw new Error(`Julia: save an estimate such as median(results), not a ${value[0]}`);
    return [{ name: [...path, key].join('/'), value: value[1].time, unit: 'ns', extra: `gctime=${value[1].gctime}\nmemory=${value[1].memory}\nallocs=${value[1].allocs}` }];
  });
  return json(text, 'BenchmarkTools.save').slice(1).flat().flatMap((group) => walk(group, []));
}

const jmh = (text) => json(text, 'JMH with -rf json').map((b) => ({ name: b.benchmark + (b.params ? ` ( ${JSON.stringify(b.params)} )` : ''), value: b.primaryMetric.score, unit: b.primaryMetric.scoreUnit,
  extra: `iterations: ${b.measurementIterations}\nforks: ${b.forks}\nthreads: ${b.threads}` }));

const benchmarkdotnet = (text) => json(text, 'BenchmarkDotNet with --exporters json').Benchmarks.map((b) => ({ name: b.FullName, value: b.Statistics.Mean, unit: 'ns', range: `± ${b.Statistics.StandardDeviation}` }));

const custom = (text) => json(text, 'your own program has to').map(({ name, value, unit, range, extra }) => ({ name: String(name), value: Number(value), unit: String(unit), ...(range !== undefined && { range: String(range) }), ...(extra !== undefined && { extra: String(extra) }) }));

const TOOLS = { cargo, go, benchmarkjs, pytest, googlecpp, catch2, julia, jmh, benchmarkdotnet, customBiggerIsBetter: custom, customSmallerIsBetter: custom };

/** Of several measurements of the same thing the best one counts: other programs on the computer can only make it worse. */
export const best = (tool, runs) => runs.reduce((x, y) => (better(tool, x.unit) === 'less' ? y.value < x.value : y.value > x.value) ? y : x);

/** [{ name, value, unit, range, extra }]. A test that ran several times counts once. */
export function read(tool, text, options) {
  if (!Object.hasOwn(TOOLS, tool)) throw new Error(`"tool" has to be one of ${Object.keys(TOOLS).join(', ')}, not "${tool}"`);
  const all = new Map();
  for (const b of TOOLS[tool](text, options)) {
    if (!Number.isFinite(b.value)) throw new Error(`The result of "${b.name}" is not a number`);
    all.set(b.name, [...(all.get(b.name) ?? []), b]);
  }
  if (!all.size) throw new Error(`No results of "${tool}" were found. The output begins with: ${JSON.stringify(text.slice(0, 200))}`);
  return [...all.values()].map((runs) => {
    const one = best(tool, runs);
    return runs.length > 1 ? { ...one, extra: `best of ${runs.length} runs${one.extra ? `\n${one.extra}` : ''}` } : one;
  });
}

const first = (unit) => String(unit).trim().split(/\s/)[0].replace(/[µμ]/g, 'u');

/** Is a higher number good ('more') or bad ('less')? */
export function better(tool, unit) {
  if (tool === 'customSmallerIsBetter') return 'less';
  if (['customBiggerIsBetter', 'benchmarkjs', 'pytest'].includes(tool)) return 'more';
  return /^ops\/|\/s(ec)?$/i.test(first(unit)) ? 'more' : 'less';
}

/** By what a number in the unit `from` has to be multiplied to become one in the unit `to`. null: they cannot be compared. */
export function scale(from, to) {
  const TIME = { s: 1, sec: 1, ms: 1e-3, msec: 1e-3, us: 1e-6, usec: 1e-6, ns: 1e-9, nsec: 1e-9 };
  const [a, b] = [from, to].map((unit) => { const [up, ...down] = first(unit).split('/'); return { up, down: down.join('/') }; });
  if (a.up === b.up && a.down === b.down) return 1;
  if (a.down === b.down && TIME[a.up] && TIME[b.up]) return Number((TIME[a.up] / TIME[b.up]).toPrecision(12));
  if (a.up === b.up && TIME[a.down] && TIME[b.down]) return Number((TIME[b.down] / TIME[a.down]).toPrecision(12));
  return null;
}
