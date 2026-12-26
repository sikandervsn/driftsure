// The add-on for GitHub Actions: reads the result of a speed test, keeps the history, and says whether something really became slower.
import { spawnSync } from 'node:child_process';
import { appendFileSync, existsSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { brain as inside } from './brain.js';
import { measured, talk, tell } from './github.js';
import { add, open, save } from './history.js';
import { MARK, comment, first, summary } from './message.js';
import { own } from './own.js';
import { best, read } from './read.js';
import { settings, sideBySide } from './side.js';
import { Branch, File } from './store.js';
import { measure as yardstick } from './yardstick.js';

export { settings };
const TRIES = 12, SHORT = 35;                                                          // milliseconds for each task of the yardstick between the rounds

/** Runs the command several times and measures the computer in between. The rounds are spread over time on purpose: on GitHub's computers other programs disturb for some seconds
 *  again and again, so some of the rounds stay undisturbed. */
function rounds(s, home, measure, log) {
  const all = [], marks = [], windows = process.platform === 'win32';
  for (let i = 0; i < s.rounds; i++) {
    marks.push(measure(SHORT));
    const r = spawnSync(windows ? s.command : `set -eo pipefail\n${s.command}`, { cwd: home, env: own(), shell: windows || '/bin/bash', encoding: 'utf8', maxBuffer: 2 ** 30, stdio: ['ignore', 'pipe', 'inherit'] });
    if (r.error) throw r.error;
    if (r.status !== 0) throw new Error(`The command ended with ${r.status ?? r.signal} in round ${i + 1}: ${s.command}`);
    all.push(read(s.tool, s.file ? readFileSync(path.resolve(home, s.file), 'utf8') : r.stdout, s));
    log(`Round ${i + 1} of ${s.rounds}: ${all.at(-1).length} speed tests`);
  }
  marks.push(measure(SHORT));
  return { rounds: all, marks };
}

/** The best round counts, for the speed tests as well as for the yardstick. */
const bestOf = (s, { rounds: all, marks }) => ({
  benches: all[0].map(({ name }) => {
    const mine = all.map((r) => r.find((b) => b.name === name)).filter(Boolean), one = best(s.tool, mine);
    return mine.length > 1 ? { ...one, extra: `best of ${mine.length} rounds${one.extra ? `\n${one.extra}` : ''}` } : one;
  }),
  computer: { cpu: marks[0].cpu, rounds: s.rounds, marks: Object.fromEntries(Object.keys(marks[0].marks).map((n) => [n, Math.min(...marks.map((m) => m.marks[n]))])) },
});

/** The results of the speed tests: from the command, or from a file. `more` measures once again and returns the best of everything. */
export function results(s, home, measure, log) {
  if (s.command) {
    const first = rounds(s, home, measure, log);
    return { ...bestOf(s, first), ...first, more: () => { const again = rounds(s, home, measure, log); return bestOf(s, { rounds: [...first.rounds, ...again.rounds], marks: [...first.marks, ...again.marks] }); } };
  }
  if (!s.file) throw new Error('Please set "output-file-path" (the file with the results) or "command" (what has to be run).');
  const file = path.resolve(home, s.file);
  if (!existsSync(file)) throw new Error(`There is no file "${s.file}". Does the step before write the results there?`);
  return { benches: read(s.tool, readFileSync(file, 'utf8'), s), computer: { ...measure(), rounds: 1 } };
}

/** What the other job measured. It comes from a job that ran programs of the project, so nothing in it is believed unseen. */
function handed(file) {
  const no = () => { throw new Error(`The file with the measurement cannot be used: ${file}. It has to come from this add-on, with "save-measurement".`); }, text = (x) => typeof x === 'string' && x.length <= 1000, positive = (x) => Number.isFinite(x) && x > 0; let m;
  try { m = JSON.parse(readFileSync(file, 'utf8')); } catch { no(); }
  const c = m?.computer, benches = m?.benches; if (!Array.isArray(benches) || !benches.length || !benches.every((b) => text(b?.name) && text(b.unit) && Number.isFinite(b.value) && ['range', 'extra'].every((k) => b[k] === undefined || text(b[k])))) no();
  if (!text(c?.cpu) || !positive(c.rounds) || !c.marks || typeof c.marks !== 'object' || !Object.entries(c.marks).every(([k, v]) => text(k) && positive(v))) no();
  return { benches: benches.map(({ name, unit, value, range, extra }) => ({ name, unit, value, ...(range !== undefined && { range }), ...(extra !== undefined && { extra }) })), computer: { cpu: c.cpu, rounds: c.rounds, marks: { ...c.marks }, ...(text(c.image) && { image: c.image }) } };
}

/** Everything one run does. Returns whether the job has to stop. */
export async function run({ env = process.env, measure = yardstick, fetch = globalThis.fetch, log = console.log, now = Date.now, brain = inside } = {}) {
  const s = settings(env), home = env.GITHUB_WORKSPACE ?? process.cwd(), event = env.GITHUB_EVENT_PATH && existsSync(env.GITHUB_EVENT_PATH) ? JSON.parse(readFileSync(env.GITHUB_EVENT_PATH, 'utf8')) : {};
  if (s.old.some((n) => n !== 'summary-always')) log(`"alert-threshold" is not needed: Driftsure learns from the history how much a speed test usually moves. The smallest change that matters is ${+(s.smallest * 100).toFixed(2)}% ("smallest-change").`);
  const image = [env.ImageOS, env.ImageVersion].filter(Boolean).join(' ');                 // when GitHub changes the software of its computers, that can change the speed too
  if (s.keep) {                                                                          // only measure: another job, which runs no program of the project, does the rest
    const { benches, computer } = results(s, home, measure, log); writeFileSync(path.resolve(home, s.keep), JSON.stringify({ benches, computer: { ...computer, ...(image && { image }) } }));
    log(`${benches.length} speed tests measured and stored in ${s.keep}.`); return false;
  }
  const api = s.token && talk({ env, token: s.token, fetch }), what = await measured({ env, event, api, ref: s.ref }), options = { smallest: s.smallest };
  const here = `${env.GITHUB_SERVER_URL}/${env.GITHUB_REPOSITORY}`, about = { suite: s.suite, cc: s.cc, runUrl: `${here}/actions/runs/${env.GITHUB_RUN_ID}` }, entry = { commit: what.commit, date: now(), tool: s.tool };
  if (s.same && what.pull) return sideBySide({ s, home, event, what, about, api, env, log });
  const mind = brain({ env, fetch, log });
  const take = ({ benches, computer }) => { Object.assign(entry, { benches, computer: { ...computer, ...(image && !s.measured && { image }) } }); about.computer = computer; };
  const store = s.json ? new File(path.resolve(home, s.json)) : new Branch({ url: s.repository ? (/^\w+:\/\//.test(s.repository) ? s.repository : `https://${s.repository}`) : here, branch: s.branch, file: path.posix.join(s.folder, 'data.js'), token: s.token, push: s.push, home, look: what.pull, fetch: s.fetch });
  let list, text, always;
  try {
    const history = open(store.load()), result = s.measured ? handed(path.resolve(home, s.measured)) : results(s, home, measure, log);              // first the history: if something is wrong with it, nobody has to wait for the measurement
    take(result);
    if (result.more && (await mind.compare(history, s.suite, entry, options))?.some((r) => r.stands)) {
      log('Something looks different. Driftsure measures once more, because a disturbance passes and a real change stays.');
      take(result.more());
    }
    if (what.pull) {
      list = await mind.compare(history, s.suite, entry, options);
      if (list) [text, always] = [first(list, about), first(list, about, { always: true })];
    } else {
      for (let i = 1; ; i++) {
        const data = open(store.load());
        data.repoUrl ||= here;
        add(data, s.suite, entry, s.most);
        list = await mind.judge(data, s.suite, options);
        if (s.json && !s.saveJson) break;
        if (store.save(save(data, store.script), `Speed of ${what.sha.slice(0, 7)} (${s.suite})`)) break;
        if (i === TRIES) throw new Error(`The history could not be stored in ${TRIES} tries. Git says: ${store.why}`);
        await new Promise((r) => setTimeout(r, 200 * i * (1 + Math.random())));
      }
      if (list) [text, always] = [comment(list, about), comment(list, about, { always: true })];
    }
  } finally {
    store.close();
  }
  if (!list) {                                                                           // nobody could judge: the measurement is stored, the next run catches up, and the job goes on
    if (env.GITHUB_STEP_SUMMARY) appendFileSync(env.GITHUB_STEP_SUMMARY, `## ${s.suite}: not judged this time\n\n${mind.why ?? ''} ${what.pull ? '' : 'The measurement is stored, and the next run looks at it too.'}\n`);
    if (env.GITHUB_OUTPUT) appendFileSync(env.GITHUB_OUTPUT, 'slower=0\nfaster=0\n');
    return false;
  }
  const news = what.pull ? list.filter((r) => r.stands) : list.flatMap((r) => r.changes.filter((c) => c.fresh).map((c) => ({ ...r, ratio: c.ratio })).concat(!r.changes.some((c) => c.fresh) && r.crept?.fresh ? [{ ...r, ratio: r.crept.ratio }] : []));
  const slower = news.filter((r) => r.ratio > 1 === (r.better === 'less')).length, faster = news.length - slower;
  if (env.GITHUB_STEP_SUMMARY) appendFileSync(env.GITHUB_STEP_SUMMARY, what.pull ? always : summary(list, about));
  if (env.GITHUB_OUTPUT) appendFileSync(env.GITHUB_OUTPUT, `slower=${slower}\nfaster=${faster}\n`);
  log(`${entry.benches.length} speed tests: ${slower} slower, ${faster} faster than before.`);
  if (slower) log(`::warning title=Driftsure::${text.split('\n').find((l) => l.startsWith('### '))?.slice(4)}. See the summary of this run.`);
  if (s.commentAlways || (s.commentAlert && slower)) {
    try {
      await tell(api, what, s.commentAlways ? always : text, `<!-- ${MARK} -->`);
    } catch (error) {
      if (!what.pull) throw error;
      log(`::warning title=Driftsure::No comment on the pull request: ${error.message} For pull requests from forks GitHub never allows it. The report is in the summary of this run.`);
    }
  }
  return s.fail && slower > 0;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  run().then((failed) => { if (failed) { console.log('::error title=Driftsure::Stopped because "fail-on-alert" is set.'); process.exitCode = 1; } }, (error) => { console.log(`::error title=Driftsure::${error.message}`); process.exitCode = 1; });
}
