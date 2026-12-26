// A pull request against the version before it, on the same computer: both are built, then measured in turns. Differences between computers cannot get in, and no history is needed.
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { own, pass } from './own.js';
import { better, read } from './read.js';

const WRONG = 0.002, AGAIN = 0.01, LOUD = Math.log(1.2);                                // chance of any false alarm in one pull request; chance in the second look; more doubt than this is "too noisy"

/** Student's t: the limit that chance exceeds with probability p, on both sides together. */
const known = new Map();
export function limit(p, df) {
  const key = `${p} ${df}`; if (known.has(key)) return known.get(key);
  let c = 1; for (let k = df; k > 2; k -= 2) c *= (k - 1) / (k - 2);                     // the density without its constant part, built up from df = 1 or 2
  const top = df % 2 ? c / (Math.PI * Math.sqrt(df)) : c / (2 * Math.sqrt(df)), inside = (t) => { const end = Math.atan(t / Math.sqrt(df)), n = 400; let sum = 0; for (let i = 0; i <= n; i++) sum += (i === 0 || i === n ? 1 : i % 2 ? 4 : 2) * Math.cos((end * i) / n) ** (df - 1); return (2 * top * Math.sqrt(df) * sum * end) / (3 * n); };
  let low = 0, high = 1e6; for (let i = 0; i < 80; i++) { const mid = (low + high) / 2; if (1 - inside(mid) > p) low = mid; else high = mid; }
  known.set(key, high); return high;
}

/** For each speed test { name, unit, better, old: [], now: [] } the ratio, between which values it lies, and the state: slower, faster, same, noisy. `sure`: chance of a false alarm. */
export function verdicts(tests, { smallest, sure = WRONG / Math.max(1, tests.length) }) {
  return tests.map((r) => {
    const { old, now } = r, worse = (ratio) => (ratio > 1 === (r.better === 'less') ? 'slower' : 'faster'), before = middle(old), after = middle(now), as = (state, ratio, low, high) => ({ ...r, before, after, ratio, low, high, state });
    if (old.every((v, i) => v === now[i])) return as('same', 1, 1, 1);
    if (old.every((v) => v === 0) && now.every((v) => v > 0)) return as(worse(Infinity), Infinity, Infinity, Infinity);
    if (now.every((v) => v === 0) && old.every((v) => v > 0)) return as(worse(0), 0, 0, 0);
    if ([...old, ...now].some((v) => !(v > 0)) || old.length < 3) return as('noisy', 1, 0, Infinity);
    const d = old.map((v, i) => Math.log(now[i] / v)), n = d.length, mean = d.reduce((a, b) => a + b) / n, doubt = limit(sure, n - 1) * Math.sqrt(d.reduce((a, b) => a + (b - mean) ** 2, 0) / (n - 1) / n);
    return as(Math.abs(mean) > doubt && Math.abs(mean) >= Math.log(1 + smallest) ? worse(Math.exp(mean)) : doubt > LOUD ? 'noisy' : 'same', Math.exp(mean), Math.exp(mean - doubt), Math.exp(mean + doubt));
  });
}
const middle = (v) => { const s = [...v].sort((a, b) => a - b); return (s[(s.length - 1) >> 1] + s[s.length >> 1]) / 2; };

const git = (home, args, env = {}) => { const r = spawnSync('git', args, { cwd: home, encoding: 'utf8', maxBuffer: 2 ** 28, env: { ...process.env, GIT_TERMINAL_PROMPT: '0', ...env } }); if (r.status !== 0) throw new Error(`git ${args[0]}: ${(r.stderr ?? '').trim() || r.error?.message}`); return r.stdout.trim(); };

/** The version before the pull request in a second folder, whose name is as long as the first one: in some languages the length of the path changes the speed. */
function second(home, base, token) {
  const parents = [...git(home, ['cat-file', '-p', 'HEAD']).split('\n\n')[0].matchAll(/^parent (\w+)$/gm)].map((m) => m[1]), sha = parents.length === 2 ? parents[0] : base;   // actions/checkout leaves a merge of both; its first parent is the version without the pull request
  if (!sha) throw new Error('it is not known');
  if (spawnSync('git', ['cat-file', '-e', `${sha}^{commit}`], { cwd: home }).status !== 0) git(home, ['fetch', '-q', '--depth=1', 'origin', sha], pass(process.env.GITHUB_SERVER_URL || 'https://github.com', token));
  const name = path.basename(home), dir = path.join(path.dirname(home), name.slice(0, -1) + (name.endsWith('_') ? '-' : '_'));
  git(home, ['worktree', 'add', '-q', '--force', '--detach', dir, sha]);
  return { sha, dir, close: () => { try { git(home, ['worktree', 'remove', '--force', dir]); } catch { /* the computer is thrown away anyway */ } } };
}

export function step(command, cwd) {
  const windows = process.platform === 'win32', r = spawnSync(windows ? command : `set -eo pipefail\n${command}`, { cwd, env: own(), shell: windows || '/bin/bash', encoding: 'utf8', maxBuffer: 2 ** 30, stdio: ['ignore', 'pipe', 'inherit'] });
  if (r.error) throw r.error;
  if (r.status !== 0) throw new Error(`The command ended with ${r.status ?? r.signal}: ${command}`);
  return r.stdout;
}

const NAMED = /(^|[/._-])(bench(es|mark|marks|marking)?|perf)([/._-]|$)|Bench(mark|marks)?\.\w+$/, WRITTEN = /^[+-].*(\bfunc Benchmark|\bcriterion_(group|main)!|#\[(divan::)?bench|\bbench_function\(|\bdef test_\w*\(.*\bbenchmark\b|@Benchmark\b|\[Benchmark|\bBENCHMARK(_\w+)?\s*\()/m;
const SETTING = /^[+-](\s*|.*[{,]\s*)(tool|command|build|pairs|smallest-change|output-file-path)\s*:/m;
/** Which of the changed files, [name, lines that changed], are speed tests or the settings of this check. By name, by the command, and by what was written: a hint for people, no proof. */
export const tests = (changed, { command }) => changed.filter(([f, text]) => (f.startsWith('.github/workflows/') ? SETTING.test(text) : NAMED.test(f) || WRITTEN.test(text) || command.split(/[\s'"=;|&()]+/).some((w) => w.replace(/^\.\//, '') === f))).map(([f]) => f);
/** What the pull request changed in the speed tests themselves. Not knowing it is no reason to stop. */
function touched(home, sha, s) {
  try {
    const parts = git(home, ['-c', 'core.quotePath=false', 'diff', '--no-color', '--no-ext-diff', '--no-renames', '-U0', sha, 'HEAD']).split(/^diff --git /m).slice(1);
    return tests(parts.map((p) => [p.slice(0, p.indexOf('\n')).match(/ b\/(.*)$/)?.[1] ?? '', p]), s);
  } catch { return []; }
}

/** Builds and measures both. { list: verdicts, sha, fresh: names that exist only now, gone: names that existed only before, touched: changed files with speed tests } or { why } when the version before cannot be measured. */
export function pair(s, home, base, log) {
  let old;
  try {
    try { old = second(home, base, s.token); if (s.build) step(s.build, old.dir); } catch (error) { return { why: error.message }; }
    if (s.build) step(s.build, home);
    const once = (dir) => { const out = step(s.command, dir); return read(s.tool, s.file ? readFileSync(path.resolve(dir, s.file), 'utf8') : out, s); };
    const turn = (n) => {
      const seen = new Map(), note = (which, benches) => { for (const b of benches) { if (!seen.has(b.name)) seen.set(b.name, { name: b.name, unit: b.unit, better: better(s.tool, b.unit), old: [], now: [] }); seen.get(b.name)[which].push(b.value); } };
      for (let i = 0; i < n; i++) { for (const which of i % 2 ? ['now', 'old'] : ['old', 'now']) note(which, once(which === 'old' ? old.dir : home)); log(`Pair ${i + 1} of ${n}`); }
      return [...seen.values()];
    };
    try { once(old.dir); } catch (error) { return { why: error.message }; }              // also warms up
    once(home);
    const all = turn(s.pairs), both = all.filter((t) => t.old.length === s.pairs && t.now.length === s.pairs); let list = verdicts(both, s);
    if (list.some((r) => ['slower', 'faster'].includes(r.state))) {
      log('Something looks different. Everything is measured a second time, and only what shows up twice is reported.');
      const again = new Map(verdicts(turn(s.pairs), { ...s, sure: AGAIN }).map((r) => [r.name, r]));
      list = list.map((r) => (['slower', 'faster'].includes(r.state) && again.get(r.name)?.state !== r.state ? { ...r, state: 'noisy' } : r));
    }
    return { list, sha: old.sha, fresh: all.filter((t) => !t.old.length).map((t) => t.name), gone: all.filter((t) => !t.now.length).map((t) => t.name), touched: touched(home, old.sha, s) };
  } finally {
    old?.close();
  }
}
