// The night watch for GitHub Actions: runs the customer's own AI test, compares it with all nights before, and says when the answers are really worse.
import { createHash } from 'node:crypto';
import { appendFileSync, existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { Branch, File } from '../store.js';
import { ask, choose, repeat } from './ask.js';
import { accept, add, open, save } from './book.js';
import { brain } from './brain.js';
import { costLine, costNote, costTicket, line, note, stillWorse, summary, ticket } from './message.js';
import { NAME } from './name.js';
import { read } from './read.js';
import { Tickets } from './tickets.js';

const TRIES = 12, CHECK = 3;                                                             // nights after which a repair has to show
const hash = (text) => createHash('sha1').update(text).digest('hex').slice(0, 10);

/** The settings, checked. */
export function settings(env) {
  const get = (name, otherwise = '') => (env[`INPUT_${name.toUpperCase()}`] ?? '').trim() || otherwise;
  const yes = (name, otherwise) => { const v = get(name, otherwise).toLowerCase(); if (!['true', 'false'].includes(v)) throw new Error(`"${name}" has to be true or false, not "${v}".`); return v === 'true'; };
  const name = get('name', 'AI test'), again = get('again', '3'), token = get('github-token'), history = get('history-file');
  if (!get('results')) throw new Error('Please set "results": the file your test writes its results to, for example results.json.');
  if (!/^(\d|10)$/.test(again)) throw new Error(`"again" has to be a number from 0 to 10, not "${again}".`);
  if (!token && !history) throw new Error('"github-token" is needed, because the history is stored in a branch of your repository. Or set "history-file".');
  const plain = name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, ''), file = `${[plain, /[^ -~]/.test(name) && hash(name)].filter(Boolean).join('-')}.json`;
  return { name, command: get('command'), results: get('results'), again: +again, other: get('again-command'), ticket: yes('ticket', 'true') && !!token, fail: yes('fail-on-alert', 'true'), branch: get('branch', 'night-watch'), history, token, file };
}

/** What people did with the ticket since the last night. Closed as done: we check whether that is true. Closed in another way, or deleted: this level is fine for them. */
async function people(tickets, told, warn) {
  if (!tickets || !told?.ticket) return null;
  try {
    const issue = await tickets.read(told.ticket);
    return { ticket: told.ticket, open: issue?.state === 'open', done: !!issue && !['not_planned', 'duplicate'].includes(issue.state_reason) && !told.reopened };
  } catch (error) { warn(error.message); return null; }
}

/** The ticket for worse answers: one for each problem. Returns true if it was opened just now. */
async function tellWorse({ tickets, book, v, list, info, act, file }) {
  const { told } = book, reopen = async () => { await tickets.reopen(told.ticket); told.reopened = true; delete told.closed; };
  if (v.state === 'usual again' && v.ticket) {
    await tickets.note(v.ticket, note(v, list, info));
    await tickets.close(v.ticket);
  } else if (v.state === 'worse' || v.state === 'still worse') {
    const mark = `<!-- night-watch ${file} ${told.since} -->`;
    if (!told.ticket) {                                                                  // not only in the first night: maybe it was not allowed then
      told.ticket = (v.news ? null : await tickets.find(mark)) ?? (await tickets.open(mark, ticket(v, list, info)));
      return true;
    }
    if (v.news) {
      if (act?.open === false) await reopen();
      await tickets.note(told.ticket, note(v, list, info));
    } else if (told.closed && act?.done && v.lately.filter((n) => book.nights[n.place].date >= told.closed).length >= CHECK) {
      await reopen();
      await tickets.note(told.ticket, stillWorse(v, info));
    }
  }
  return false;
}

/** News about the cost: in the ticket for worse answers if there is one, because it is probably one problem. Otherwise in a ticket of its own. */
async function tellCost({ tickets, book, x, list, info, file }) {
  const up = x.ratio > 1 && x.state !== 'usual again', mine = book.numbers.ticket;
  if (book.told?.ticket) { await tickets.note(book.told.ticket, costNote(x, info)); return; }
  if (mine && (await tickets.read(mine))?.state === 'open') {
    await tickets.note(mine, costNote(x, info));
    if (!up) { await tickets.close(mine); book.numbers.ticket = null; }
  } else book.numbers.ticket = up ? await tickets.open(`<!-- night-watch ${file} cost -->`, costTicket(x, list, info)) : null;
}

/** Everything one night does. Returns whether the job has to be red. */
export async function run({ env = process.env, fetch = globalThis.fetch, log = console.log, now = Date.now, show = true } = {}) {
  const s = settings(env), home = env.GITHUB_WORKSPACE ?? process.cwd(), here = `${env.GITHUB_SERVER_URL}/${env.GITHUB_REPOSITORY}`, event = env.GITHUB_EVENT_PATH && existsSync(env.GITHUB_EVENT_PATH) ? JSON.parse(readFileSync(env.GITHUB_EVENT_PATH, 'utf8')) : {};
  const say = (how, text) => log(`::${how} title=${NAME}::${text.replace(/%/g, '%25').replace(/\r?\n/g, ' ')}`), warn = (text) => say('warning', text), usual = event.repository?.default_branch;
  const look = /^pull_request/.test(env.GITHUB_EVENT_NAME ?? '') || !!(usual && env.GITHUB_REF_NAME && env.GITHUB_REF_NAME !== usual);
  if (look) log('This is a pull request or another branch. It is compared with the usual level, but nothing is stored and no ticket is opened.');
  const tickets = s.ticket && !look ? new Tickets({ env, token: s.token, fetch }) : null, date = now(), mind = brain({ env, fetch, log });
  const store = s.history ? new File(path.resolve(home, s.history)) : new Branch({ url: here, branch: s.branch, file: s.file, token: s.token, push: true, home });
  const about = (book) => ({ name: s.name, runUrl: `${here}/actions/runs/${env.GITHUB_RUN_ID}`, repoUrl: here, historyUrl: s.history ? null : `${here}/blob/${s.branch}/${s.file}`, nights: book.nights, commits: null });

  /** Changes the stored history. Another job may be faster: then load again and repeat. */
  const change = async (what) => {
    for (let i = 1; ; i++) {
      const book = open(store.load()), message = await what(book);
      if (look || store.save(save(book), message)) return book;
      if (i === TRIES) throw new Error(`The history could not be stored in ${TRIES} tries. Git says: ${store.why}`);
      await new Promise((r) => setTimeout(r, 200 * i * (1 + Math.random())));
    }
  };

  try {
    const known = open(store.load());                                                    // first the history: if something is wrong with it, nobody has to pay for the answers
    const act = await people(tickets, known.told, warn), file = path.resolve(home, s.results), how = { results: s.results, home, env, show };
    if (!s.command && !existsSync(file)) throw new Error(`There is no file "${s.results}". Does the step before write the results there?`);
    const text = s.command ? ask(s.command, how).text : readFileSync(file, 'utf8'), { rows, made } = read(text), print = hash(text);
    if (known.nights.at(-1)?.file === print && rows.some((r) => (r.cost ?? r.length ?? r.time) !== undefined)) throw new Error(`"${s.results}" has the same results as last time, down to the last digit. It is an old file.`);
    const again = s.again ? repeat({ command: s.command, other: s.other, text, ids: choose(known, rows), times: s.again, log, ...how }) : null;
    for (const row of rows) if (again?.has(row.id)) row.more = again.get(row.id);

    let v, list;
    const book = await change(async (b) => {
      if (act && b.told?.ticket === act.ticket) {
        if (act.open) delete b.told.closed;
        else if (act.done) b.told.closed ??= new Date(date).toISOString();
        else accept(b);
      }
      add(b, { date, sha: env.GITHUB_SHA, run: env.GITHUB_RUN_ID, made, again: again ? s.again : 0, rows, file: print });
      ({ v, list } = await mind.watch(b));
      return line(v, about(b));
    });
    const info = about(book), worse = v.state === 'worse' && v.news, cost = list.find((x) => x.what === 'cost' && x.news), up = cost && cost.ratio > 1 && cost.state !== 'usual again';
    const first = worse ? v.good : up ? (cost.since ?? book.nights.length - 1) - 1 : undefined, bad = worse ? v.latest : cost?.since ?? book.nights.length - 1;
    if (tickets && first >= 0 && book.nights[first].sha !== book.nights[bad].sha) info.commits = await tickets.commits(book.nights[first].sha, book.nights[bad].sha).catch(() => null);

    if (tickets) {
      const before = JSON.stringify([book.told, book.numbers.ticket]), all = { tickets, book, v, list, info, act, file: s.file };
      try {
        const fresh = await tellWorse(all);
        if (cost && !fresh) await tellCost({ ...all, x: cost });
      } catch (error) { warn(`No ticket: ${error.message} The summary of this run has everything.`); }
      if (JSON.stringify([book.told, book.numbers.ticket]) !== before) {
        await change((b) => {
          if (b.told && b.told.since === book.told?.since) b.told = { ...b.told, ticket: book.told.ticket, reopened: book.told.reopened, closed: book.told.closed };
          b.numbers.ticket = book.numbers.ticket;
          return `${s.name}: ticket`;
        });
      }
    }
    if (book.told?.ticket ?? v.ticket) info.ticketUrl = `${here}/issues/${book.told?.ticket ?? v.ticket}`;

    if (env.GITHUB_STEP_SUMMARY) appendFileSync(env.GITHUB_STEP_SUMMARY, summary(v, list, info));
    const unknown = v.state === 'not judged', isWorse = v.state === 'worse' || v.state === 'still worse' || (unknown && !!book.told), blind = v.blind === 2 || (v.blind > 0 && v.blind % 7 === 0);
    if (env.GITHUB_OUTPUT) appendFileSync(env.GITHUB_OUTPUT, `worse=${isWorse}\nnews=${v.news}\nright=${v.tonight.right}\nexpected=${v.expected ? `${v.expected.low} to ${v.expected.high}` : ''}\nsince=${isWorse ? (unknown ? book.told.since : book.nights[v.since].date).slice(0, 10) : ''}\n`);
    const red = s.fail && (worse || blind || (isWorse && !unknown && +(env.GITHUB_RUN_ATTEMPT ?? 1) > 1));       // somebody starts a red job again: green would look like repaired
    if (worse || blind || red) say(s.fail ? 'error' : 'warning', blind ? `${s.name}: nothing could be measured for ${v.blind} nights. The night watch is blind until your test gets answers again.` : line(v, info));
    else log(line(v, info));
    if (up) warn(costLine(cost, info));
    return red;
  } finally {
    store.close();
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  run().then((red) => { if (red) process.exitCode = 1; }, (error) => { console.log(`::error title=${NAME}::${error.message}`); process.exitCode = 1; });
}
