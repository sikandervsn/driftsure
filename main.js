// Is this pull request slower? The version before it and this one are built and measured in turns on the same computer.
import { existsSync, readFileSync } from 'node:fs';
import { measured, talk } from './github.js';
import { settings, sideBySide } from './side.js';

async function run(env = process.env, log = console.log) {
  const s = settings(env), event = existsSync(env.GITHUB_EVENT_PATH ?? '') ? JSON.parse(readFileSync(env.GITHUB_EVENT_PATH, 'utf8')) : {};
  if (!event.pull_request) { log('Driftsure only looks at pull requests. Nothing to do here.'); return false; }
  const api = s.token && talk({ env, token: s.token, fetch }), what = await measured({ env, event, api });
  return sideBySide({ s, home: env.GITHUB_WORKSPACE ?? process.cwd(), event, what, about: { suite: s.suite, runUrl: `${env.GITHUB_SERVER_URL}/${env.GITHUB_REPOSITORY}/actions/runs/${env.GITHUB_RUN_ID}` }, api, env, log });
}
run().then((failed) => { if (failed) { console.log('::error title=Driftsure::Stopped because "fail-on-alert" is set.'); process.exitCode = 1; } }, (error) => { console.log(`::error title=Driftsure::${error.message}`); process.exitCode = 1; });
