// Asks our service for the verdict. Only counts are sent: how often each question was right in each night, and what the nights cost. No question, no answer,
// no name. The history stays in your repository. Whatever happens to the service, the night is stored and the next one catches up.
import { post, reason } from '../post.js';
import { cells } from './book.js';
import { NAME } from './name.js';
import { join, pack, split, unpack } from './wire.js';

const WHAT = 'the answers', sum = (list) => list.reduce((s, x) => s + x, 0);

export function brain({ env, fetch, log }) {
  const ask = post({ env, fetch, way: '/v1/night', what: WHAT, good: (said) => said.state && Array.isArray(said.list) });
  return {
    async watch(book) {
      try { return unpack(book, join(await Promise.all(split(pack(book)).map(ask)))); } catch (error) {
        const why = reason(error, WHAT), t = book.nights.length - 1, all = cells(book, t); log(`::warning title=${NAME}::${why} The job goes on.`);
        return { v: { state: 'not judged', news: false, why, tonight: { right: sum(all.map((c) => c.k)), of: sum(all.map((c) => c.n)), silent: book.nights[t].silent, fresh: 0 } }, list: [] };
      }
    },
  };
}
