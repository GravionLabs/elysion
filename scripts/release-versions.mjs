// Which releases the repository has, from its tags `vX.Y.Z` (pre-releases do not count):
//
//   node scripts/release-versions.mjs last           the last stable release, e.g. 0.5.0
//   node scripts/release-versions.mjs upgrade-from   a JSON list of the releases an upgrade has to be tested from: the last
//                                                    one, and from 1.0.0 on also 1.0.0 (ADR 0037)
//
// All tags of the repository count, not only those reachable from the checkout: a release tag sits on the merge commit in
// `main`. The checkout needs them (`fetch-depth: 0` in CI).
import { execFileSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';

const STABLE = /^v(\d+)\.(\d+)\.(\d+)$/;

/** The stable versions among `tags`, without the `v`, ordered by number. */
function stableVersions(tags) {
  return tags
    .filter((tag) => STABLE.test(tag))
    .map((tag) => tag.slice(1))
    .toSorted((a, b) => a.localeCompare(b, 'en', { numeric: true }));
}

/** The highest stable version of `tags`; throws when there is none. */
export function lastRelease(tags) {
  const last = stableVersions(tags).at(-1);
  if (!last) throw new Error('no stable release tag (vX.Y.Z) found');
  return last;
}

/** The versions to test an upgrade from: 1.0.0, once it is released, and the last stable one. */
export function upgradeFrom(tags) {
  const last = lastRelease(tags);
  return last !== '1.0.0' && tags.includes('v1.0.0') ? ['1.0.0', last] : [last];
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const commands = {
    last: lastRelease,
    'upgrade-from': (tags) => JSON.stringify(upgradeFrom(tags)),
  };
  const command = commands[process.argv[2]];
  if (!command) {
    console.error('usage: node scripts/release-versions.mjs <last|upgrade-from>');
    process.exit(2);
  }
  try {
    const tags = execFileSync('git', ['tag', '--list', 'v*'], { encoding: 'utf8' });
    console.log(command(tags.split('\n').filter(Boolean)));
  } catch (error) {
    console.error(`FAILED: ${error.message}`);
    process.exit(1);
  }
}
