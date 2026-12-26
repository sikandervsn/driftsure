// The settings of the add-on, and a pull request against the version before it on the same computer. Nothing in here needs the history.
import { appendFileSync } from 'node:fs';
import { tell } from './github.js';
import { MARK, turns } from './message.js';
import { pair } from './pair.js';

/** The settings, checked. */
export function settings(env) {
  const get = (name, otherwise = '') => (env[`INPUT_${name.toUpperCase()}`] ?? '').trim() || otherwise;
  const yes = (name) => { const v = get(name, 'false').toLowerCase(); if (!['true', 'false'].includes(v)) throw new Error(`"${name}" has to be true or false, not "${v}"`); return v === 'true'; };
  const count = (name, otherwise) => { const v = get(name); if (!v) return otherwise; if (!/^\d+$/.test(v) || +v < 1) throw new Error(`"${name}" has to be a whole number from 1, not "${v}"`); return +v; };
  const percent = (name, otherwise) => { const v = get(name, otherwise), n = Number(v.replace(/%$/, '')); if (!(n >= 0 && n < 1000)) throw new Error(`"${name}" has to be a percentage such as 5%, not "${v}"`); return n / 100; };
  if (get('gh-repository') && !yes('auto-push')) throw new Error('"gh-repository" only works with "auto-push: true": the history of another repository has to be pushed right away.');
  if (get('measurement') && (get('command') || get('output-file-path'))) throw new Error('"measurement" is the file from another job, so "command" and "output-file-path" belong there and not here.');
  if (get('save-measurement') && !get('command')) throw new Error('"save-measurement" needs "command": what has to be run to measure.');
  if (!get('github-token') && (yes('comment-always') || yes('comment-on-alert'))) throw new Error('"comment-on-alert" and "comment-always" need a "github-token".');
  return {
    same: yes('same-computer'), keep: get('save-measurement'), measured: get('measurement'), build: get('build'), pairs: count('pairs', 10),
    suite: get('name', 'Benchmark'), tool: get('tool'), file: get('output-file-path'), command: get('command'), rounds: count('rounds', 5), smallest: percent('smallest-change', '3%'),
    json: get('external-data-json-path'), saveJson: get('save-data-file', 'true') !== 'false', branch: get('gh-pages-branch', 'gh-pages'), folder: get('benchmark-data-dir-path', 'dev/bench'), repository: get('gh-repository'),
    push: yes('auto-push'), fetch: !yes('skip-fetch-gh-pages'), token: get('github-token'), ref: get('ref'), most: count('max-items-in-chart', Infinity),
    commentAlways: yes('comment-always'), commentAlert: yes('comment-on-alert'), fail: yes('fail-on-alert'), cc: get('alert-comment-cc-users'), packageAlways: yes('go-force-package-suffix'), old: ['alert-threshold', 'fail-threshold', 'summary-always'].filter((n) => get(n)),
  };
}

/** A pull request and the version before it, measured in turns on this computer. */
export async function sideBySide({ s, home, event, what, about, api, env, log }) {
  if (!s.command) throw new Error('"same-computer" needs "command": the speed tests have to be run in turns for both versions.');
  const { list, why, sha, fresh, gone = [], touched = [] } = pair(s, home, event.pull_request?.base?.sha, log), info = { ...about, sha, pairs: s.pairs, fresh, gone, touched }, slower = (list ?? []).filter((r) => r.state === 'slower').length, faster = (list ?? []).filter((r) => r.state === 'faster').length;
  if (env.GITHUB_OUTPUT) appendFileSync(env.GITHUB_OUTPUT, `slower=${slower}\nfaster=${faster}\ntests-changed=${touched.length + gone.length}\n`);
  if (!list) {
    if (env.GITHUB_STEP_SUMMARY) appendFileSync(env.GITHUB_STEP_SUMMARY, `## ${s.suite}: not compared\n\nThe version before this pull request could not be measured: ${why}\n`);
    log(`::warning title=Driftsure::The version before this pull request could not be measured: ${why}`);
    return false;
  }
  if (env.GITHUB_STEP_SUMMARY) appendFileSync(env.GITHUB_STEP_SUMMARY, turns(list, info, { all: true }));
  log(`${list.length} speed tests against the version before, on the same computer: ${slower} slower, ${faster} faster.`);
  if (slower) log(`::warning title=Driftsure::${slower} speed test${slower === 1 ? ' is' : 's are'} slower than before this pull request. See the summary of this run.`);
  if (touched.length || gone.length) log(`::warning title=Driftsure::This pull request changes the speed tests themselves${gone.length ? `, and ${gone.length} of them ${gone.length === 1 ? 'is' : 'are'} no longer there` : ''}. See the summary of this run.`);
  if (s.commentAlways || (s.commentAlert && slower)) {
    try { await tell(api, what, turns(list, info), `<!-- ${MARK} -->`); } catch (error) { log(`::warning title=Driftsure::No comment on the pull request: ${error.message} For pull requests from forks GitHub never allows it. The report is in the summary of this run.`); }
  }
  return s.fail && slower > 0;
}
