// Runs the customer's own test, and asks questions that failed unexpectedly once more: a slip passes, a real problem stays.
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { cells } from './book.js';
import { NAME } from './name.js';
import { failures, read } from './read.js';

const KEEP = 28, KNOWN = 3, DOUBTFUL = 0.6, MOST = 4;                                      // at most one question in four is asked again

/** Starts the command as GitHub starts a step. Our own settings stay with us, because the token is among them. The memory of promptfoo is switched off:
 *  it would give yesterday's answers. And a failed question is no reason for promptfoo to end the script. */
function start(command, { home, env = process.env, show = true }) {
  const windows = process.platform === 'win32', own = Object.fromEntries(Object.entries(env).filter(([k]) => !k.toUpperCase().startsWith('INPUT_'))), out = show ? 'inherit' : 'ignore';
  const r = spawnSync(windows ? command : `set -eo pipefail\n${command}`, { cwd: home, shell: windows || '/bin/bash', stdio: ['ignore', out, out], env: { ...own, PROMPTFOO_CACHE_ENABLED: 'false', PROMPTFOO_FAILED_TEST_EXIT_CODE: '0' } });
  if (r.error) throw r.error;
  return r.status ?? r.signal;
}

/** Runs the test once: { text, status }. Test tools end with an error when questions failed, so only a new file with results counts. An old one is an error, not a usual night. */
export function ask(command, { results, ...how }) {
  const file = path.resolve(how.home, results), age = () => (existsSync(file) ? statSync(file).mtimeMs : null), before = age(), status = start(command, how), after = age();
  if (after === null) throw new Error(`The command ended with ${status} and there is no file "${results}". Does it write the results there?`);
  if (after === before) throw new Error(`The command ended with ${status} and wrote no new results: the file "${results}" is an old one.`);
  return { text: readFileSync(file, 'utf8'), status };
}

/** The questions worth asking again: wrong now, but usually right or still unknown. The most surprising ones first. */
export function choose(book, rows) {
  const place = new Map(book.questions.map((q, i) => [q.id, i])), nights = book.nights.map((_, j) => j).slice(-KEEP).map((j) => cells(book, j)), list = [];
  for (const { id, asked, right } of rows) {
    if (!asked || 2 * right >= asked) continue;
    let n = 0, k = 0;
    if (place.has(id)) for (const night of nights) { n += night[place.get(id)].n; k += night[place.get(id)].k; }
    if (n < KNOWN || k >= DOUBTFUL * n) list.push({ id, usual: (k + DOUBTFUL) / (n + 1) });
  }
  return new Set(list.sort((a, b) => b.usual - a.usual).slice(0, Math.ceil(rows.length / MOST)).map((x) => x.id));
}

/** The same command for the second round of promptfoo. null: there is no "promptfoo eval" in it, or more than one. */
export function second(command, file, times) {
  const EVAL = /\bpromptfoo(?:@[\w.-]+)?["']?\s+eval(?=\s|$)/g, lines = command.split(/(?<!\\)\n/), here = lines.flatMap((l, i) => (/^\s*#/.test(l) ? [] : [...l.matchAll(EVAL)].map((m) => ({ i, end: m.index + m[0].length }))));
  if (here.length !== 1) return null;
  const [{ i, end }] = here, rest = lines[i].slice(end).replace(/\s--repeat(?:=|\s+)\d+(?=\s|$)/g, '');
  lines[i] = `${lines[i].slice(0, end)} --filter-failing-only "${file.replace(/\\/g, '/')}" --repeat ${times} --no-cache${rest}`;
  return lines.join('\n');
}

/** Asks the chosen questions again: Map of id -> [asked again, right]. null: that was not possible. The file with the first results stays as it was. */
export function repeat({ command, other, text, ids, times, log, ...how }) {
  const own = mkdtempSync(path.join(os.tmpdir(), 'night-')), chosen = path.join(own, 'again.json'), next = other || second(command, chosen, times), out = new Map();
  try {
    if (!next) {
      log('Failed questions are not asked again: the night watch can do that by itself when "command" contains "promptfoo eval". For other tools please set "again-command". Without it, real problems are noticed later.');
      return null;
    }
    if (!ids.size) return out;
    if (!other) writeFileSync(chosen, failures(text, ids));
    for (let i = 0; i < (other ? times : 1); i++) {
      for (const { id, asked, right } of read(ask(next, how).text).rows) {
        if (!asked || !ids.has(id)) continue;
        const [m, g] = out.get(id) ?? [0, 0];
        out.set(id, [m + asked, g + right]);
      }
    }
  } catch (error) {
    if (!error.empty) log(`::warning title=${NAME}::Failed questions could not be asked again: ${error.message}`);      // nothing left to ask is no problem
  } finally {
    writeFileSync(path.resolve(how.home, how.results), text);
    rmSync(own, { recursive: true, force: true });
  }
  return out.size ? out : null;
}
