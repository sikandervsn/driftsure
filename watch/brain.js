// Asks our service for the judgement. Only numbers are sent: no names of speed tests, no commits, no code. The history stays in your repository.
// Whatever happens to the service, your job goes on: then there is a warning and no judgement, and the next run catches up.
import { post, reason } from './post.js';
import { pack, unpack } from './wire.js';

const AT_ONCE = 3, WHAT = 'the speed';

export function brain({ env, fetch, log }) {
  const mind = {}, one = post({ env, fetch, way: '/v1/speed', what: WHAT, good: (said) => Array.isArray(said.results) });
  const give = (why) => { if (mind.why !== why) log(`::warning title=Speed tests::${why} The job goes on.`); mind.why = why; return null; };
  async function all(data, suite, options, more) {
    try {
      const questions = pack(data, suite, options, more), answers = [];
      for (let i = 0; i < questions.length; i += AT_ONCE) answers.push(...(await Promise.all(questions.slice(i, i + AT_ONCE).map((q) => one(q.body)))));
      const results = unpack(data, suite, questions, answers, more); mind.why = undefined; return results;
    } catch (error) { return give(reason(error, WHAT)); }
  }
  return Object.assign(mind, { judge: (data, suite, options) => all(data, suite, options), compare: (data, suite, entry, options) => all(data, suite, options, { pull: entry }) });
}
