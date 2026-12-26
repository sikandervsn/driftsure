// What programs of the project get to see, and what stays with us.

/** The surroundings for programs of the project. Left out: our settings, because the key for GitHub is among them; the keys GitHub gives only to add-ons (its signed pass, its stores);
 *  and the files through which a program could change the steps after us or our own answer. */
export const own = (env = process.env) => Object.fromEntries(Object.entries(env).filter(([k]) => !/^(INPUT_.*|ACTIONS_(ID_TOKEN_REQUEST|RUNTIME|CACHE|RESULTS)_.*|GITHUB_(ENV|PATH|OUTPUT|STATE))$/i.test(k)));

/** Settings that give git the key for one server, without writing it anywhere. First git has to forget the one that actions/checkout may have stored: GitHub refuses two at once. */
export function pass(url, token) {
  if (!token) return {};
  const key = `http.${new URL(url).origin}/.extraheader`;
  return { GIT_CONFIG_COUNT: '2', GIT_CONFIG_KEY_0: key, GIT_CONFIG_VALUE_0: '', GIT_CONFIG_KEY_1: key, GIT_CONFIG_VALUE_1: `AUTHORIZATION: basic ${Buffer.from(`x-access-token:${token}`).toString('base64')}` };
}
