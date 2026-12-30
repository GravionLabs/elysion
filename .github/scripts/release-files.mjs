// The files of a release of `origin`, for the tests that compare the checkout with one (#1225, #1229). It also works in a
// checkout of one commit without tags (`actions/checkout`). The commit is taken from `ls-remote`, never from `FETCH_HEAD`:
// test files run at the same time.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';

export function git(cwd, ...args) {
  return execFileSync('git', args, {
    cwd,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
    env: { ...process.env, GIT_TERMINAL_PROMPT: '0' },
    timeout: 60_000,
    maxBuffer: 64 * 1024 * 1024,
  });
}

/** The release tags `vX.Y.Z` (and the pre-releases) of `origin`: a map of the tag to its object. */
export function remoteTags(cwd) {
  const lines = git(cwd, 'ls-remote', '--tags', '--refs', 'origin', 'v*').split('\n');
  return new Map(
    lines.filter(Boolean).map((line) => {
      const [sha, ref] = line.split('\t');
      return [ref.slice('refs/tags/'.length), sha];
    }),
  );
}

/**
 * The files of the release `tag` at `sha`, fetched when the checkout does not have it. A full clone is fetched without
 * `--depth`, which would cut its history off.
 */
export function releaseFiles(cwd, tag, sha) {
  try {
    git(cwd, 'cat-file', '-e', `${sha}^{commit}`);
  } catch {
    const shallow = git(cwd, 'rev-parse', '--is-shallow-repository').trim() === 'true';
    const depth = shallow ? ['--depth=1'] : [];
    const fetch = () => git(cwd, 'fetch', ...depth, '--no-tags', 'origin', `refs/tags/${tag}`);
    try {
      fetch();
    } catch {
      // Another test file that fetches at the same moment holds git's lock on the shallow list: once more.
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 2000);
      fetch();
    }
  }
  const list = (path) =>
    git(cwd, 'ls-tree', '-r', '--name-only', sha, '--', path).split('\n').filter(Boolean);
  return {
    tag,
    list,
    has: (path) => list(path).length > 0,
    read: (path) => git(cwd, 'show', `${sha}:${path}`),
  };
}

/** What `read` gives, or nothing: then the test fails in CI and is skipped with a message elsewhere. */
export function orSkip(t, ci, what, read) {
  try {
    return read();
  } catch (error) {
    const message = `${what}: ${error.message}`;
    if (ci) assert.fail(message);
    t.skip(message);
    return undefined;
  }
}
