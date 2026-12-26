// The customer's side of the conversation with the hosted engine: takes the numbers out of the history, and puts the answer back in.
// Names of speed tests, commits, messages and dates stay here; the engine only sees t0, t1, … and the position of a run.
const RUNS = 300, TESTS = 1;                                                              // one speed test in a question: each is judged on its own, and no question takes long

const kept = (data, suite, pull) => [...(data.entries[suite] ?? []), ...(pull ? [pull] : [])].slice(-RUNS - (pull ? 1 : 0));

/** pull: the measurement of a pull request, which is not part of the history. Returns the questions: [{ names, body }]. */
export function pack(data, suite, options, { pull } = {}) {
  const runs = kept(data, suite, pull), all = [...new Set(runs.at(-1).benches.map((b) => b.name))], out = [], at = new Map(runs.map((e, i) => [e.date, i]));
  for (let i = 0; i < all.length; i += TESTS) {
    const names = all.slice(i, i + TESTS), short = new Map(names.map((n, k) => [n, 't' + k]));
    const entries = runs.map(({ tool, computer, benches }) => ({ tool, benches: benches.filter((b) => short.has(b.name)).map((b) => ({ name: short.get(b.name), unit: b.unit, value: b.value })), ...(computer?.marks && { computer: { cpu: computer.cpu, ...(computer.rounds !== undefined && { rounds: computer.rounds }), marks: computer.marks } }) }));
    const told = {}, crept = {};
    if (!pull) for (const n of names) { const note = data.crept?.[suite]?.[n]; if (Array.isArray(note) && at.has(note[0])) crept[short.get(n)] = [at.get(note[0]), note[1]]; }
    if (!pull) for (const n of names) { const notes = [data.scarp?.[suite]?.[n] ?? []].flat().filter((x) => Array.isArray(x) && x.length === 2 && at.has(x[0])).map(([date, size]) => [at.get(date), size]); if (notes.length) told[short.get(n)] = notes; }
    out.push({ names, body: { entries, told, options, ...(pull ? { pull: true } : { crept }) } });
  }
  return out;
}

/** The answers in the form that judge.js gives; what was told is written into `data`. */
export function unpack(data, suite, questions, answers, { pull } = {}) {
  const runs = kept(data, suite, pull), notes = {}, results = [];
  questions.forEach(({ names }, q) => {
    const { results: list, told = {}, crept = {} } = answers[q], name = (short) => names[+short.slice(1)];
    for (const [short, l] of Object.entries(told)) notes[name(short)] = l.map(([i, size]) => [runs[i].date, size]);
    if (!pull) for (const [short, [i, size]] of Object.entries(crept)) ((data.crept ??= {})[suite] ??= {})[name(short)] = [runs[i].date, size];
    for (const r of list) {
      const mine = name(r.name), value = (e, i) => ({ entry: e, value: i });
      const real = (c) => ({ ...c, ratio: c.ratio ?? Infinity });
      results.push({ ...r, name: mine, runs: r.runs.map(([i, v]) => value(runs[i], v)), ...(r.changes && { changes: r.changes.map(real) }), ...('ratio' in r && { ratio: r.ratio ?? Infinity }) });
    }
  });
  if (!pull && Object.keys(notes).length) Object.assign(((data.scarp ??= {})[suite] ??= {}), notes);
  return results;
}
