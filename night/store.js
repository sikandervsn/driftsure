// Where the history lives: in a JSON file, or in a branch of the repository. The branch is changed without ever touching the files that are checked out.
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export class File {
  constructor(name) { this.name = path.resolve(name); this.script = false; }
  load() { return existsSync(this.name) ? readFileSync(this.name, 'utf8') : null; }
  save(text) { mkdirSync(path.dirname(this.name), { recursive: true }); writeFileSync(this.name, text); return true; }
  close() {}
}

const BOT = ['github-actions[bot]', '41898282+github-actions[bot]@users.noreply.github.com'];

export class Branch {
  /** url: the repository. token: allows writing. push false: the new state is only put into the local branch of `home`, somebody else pushes it.
   *  look: nothing will be stored (a pull request). Then `home` need not be a repository: the code may be checked out into a subfolder. */
  constructor({ url, branch, file, token, push, home, look, fetch = true }) {
    const inside = !push && spawnSync('git', ['-c', 'safe.directory=*', 'rev-parse', '--git-dir'], { cwd: home }).status === 0;
    if (!push && !inside && !look) throw new Error('Without "auto-push: true" the history is only put into the branch of the repository in the main folder, but there is none: is your code checked out into a subfolder? Please set "auto-push: true".');
    Object.assign(this, { url, branch, file, push, fetch: fetch || (!push && !inside), script: true });
    this.own = mkdtempSync(path.join(os.tmpdir(), 'scarp-'));
    this.apart = !inside;                                                                // work in a copy of our own
    this.dir = inside ? home : path.join(this.own, 'copy.git');
    this.env = { ...process.env, GIT_TERMINAL_PROMPT: '0', GIT_AUTHOR_NAME: BOT[0], GIT_AUTHOR_EMAIL: BOT[1], GIT_COMMITTER_NAME: BOT[0], GIT_COMMITTER_EMAIL: BOT[1] };
    if (token) {                                                                         // first forget the one that actions/checkout stored: GitHub refuses two at once
      const key = `http.${new URL(url).origin}/.extraheader`;
      Object.assign(this.env, { GIT_CONFIG_COUNT: '2', GIT_CONFIG_KEY_0: key, GIT_CONFIG_VALUE_0: '', GIT_CONFIG_KEY_1: key, GIT_CONFIG_VALUE_1: `AUTHORIZATION: basic ${Buffer.from(`x-access-token:${token}`).toString('base64')}` });
    }
    if (this.apart) this.git(['init', '--quiet', '--bare', this.dir], { dir: this.own });
  }

  start(args, { input, env, dir = this.dir } = {}) {
    const r = spawnSync('git', ['-c', 'safe.directory=*', '-c', 'core.autocrlf=false', ...args], { cwd: dir, input, env: { ...this.env, ...env }, encoding: 'utf8', maxBuffer: 2 ** 30 });
    if (r.error) throw r.error;
    return r;
  }

  /** The output of git; with `may`: null instead of an error. */
  git(args, { may, ...more } = {}) {
    const r = this.start(args, more);
    if (r.status === 0) return r.stdout;
    if (may) return null;
    throw new Error(`git ${args[0]} did not work: ${r.stderr.trim().split('\n').slice(-3).join(' ')}`);
  }

  load() {
    const from = `refs/heads/${this.branch}`, seen = `refs/scarp/${this.branch}`;
    if (this.fetch) {
      const there = this.git(['ls-remote', '--heads', this.url, from]).trim();
      if (there) this.git(['fetch', '--quiet', '--no-tags', ...(this.apart ? ['--depth=1'] : []), this.url, `+${from}:${seen}`]);
      this.parent = there ? this.git(['rev-parse', seen]).trim() : null;
    } else this.parent = this.git(['rev-parse', '--verify', '--quiet', from], { may: true })?.trim() || null;
    if (!this.parent && this.branch === 'gh-pages') {                                    // GitHub may publish a branch of this name as a website: that is for people to decide
      throw new Error('The branch "gh-pages" does not exist yet. GitHub can publish it as a website, so please create it yourself, or choose another name with "gh-pages-branch".');
    }
    return this.parent && this.git(['show', `${this.parent}:${this.file}`], { may: true });
  }

  /** false: another job was faster or is just writing. Then load again; `why` says what git answered. */
  save(text, message) {
    const env = { GIT_INDEX_FILE: path.join(this.own, 'index') }, blob = this.git(['hash-object', '-w', '--stdin'], { input: text }).trim();
    rmSync(env.GIT_INDEX_FILE, { force: true });
    if (this.parent) this.git(['read-tree', this.parent], { env });
    this.git(['update-index', '--add', '--cacheinfo', `100644,${blob},${this.file}`], { env });
    const tree = this.git(['write-tree'], { env }).trim(), commit = this.git(['commit-tree', tree, ...(this.parent ? ['-p', this.parent] : []), '-m', message]).trim();
    if (!this.push) return this.git(['update-ref', `refs/heads/${this.branch}`, commit]) !== null;
    const { status, stderr } = this.start(['push', '--quiet', this.url, `${commit}:refs/heads/${this.branch}`]);
    this.why = stderr.trim().split('\n').slice(-3).join(' ');
    if (status !== 0 && /\b40[134]\b|not granted|denied|protected branch|hook declined|could not read Username/i.test(stderr)) {
      throw new Error(`The history could not be pushed to the branch "${this.branch}". The job needs "permissions: contents: write", and the branch must not be protected. Git says: ${this.why}`);
    }
    return status === 0;
  }

  close() { rmSync(this.own, { recursive: true, force: true }); }
}
