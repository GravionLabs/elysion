// Which releases the upgrade test starts from (scripts/release-versions.mjs).
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';
import { lastRelease, upgradeFrom } from '../../scripts/release-versions.mjs';

const TODAY = ['v0.5.0', 'v0.5.0-beta.120', 'v0.5.0-beta.173'];

describe('lastRelease and upgradeFrom', () => {
  it("starts from the one stable release of today's tags", () => {
    assert.equal(lastRelease(TODAY), '0.5.0');
    assert.deepEqual(upgradeFrom(TODAY), ['0.5.0']);
  });

  it('counts no pre-release and fails without a stable tag', () => {
    for (const tags of [[], ['v1.0.0-beta.1', 'v0.5.0-rc.1', 'other']]) {
      assert.throws(() => lastRelease(tags), /no stable release tag/);
      assert.throws(() => upgradeFrom(tags), /no stable release tag/);
    }
  });

  it('names 1.0.0 once when it is the last release', () => {
    assert.deepEqual(upgradeFrom(['v0.5.0', 'v1.0.0', 'v1.1.0-beta.1']), ['1.0.0']);
  });

  it('starts from 1.0.0 and the last release of a later 1.x', () => {
    assert.deepEqual(upgradeFrom(['v1.3.2', 'v0.5.0', 'v1.0.0', 'v1.2.0']), ['1.0.0', '1.3.2']);
  });

  it('orders by number, not as text', () => {
    assert.equal(lastRelease(['v1.10.0', 'v1.9.0', 'v1.2.10', 'v1.2.9']), '1.10.0');
    assert.equal(lastRelease(['v1.2.10', 'v1.2.9']), '1.2.10');
  });
});

describe('release-versions.mjs', () => {
  const script = fileURLToPath(new URL('../../scripts/release-versions.mjs', import.meta.url));
  const repo = mkdtempSync(join(tmpdir(), 'elysion-release-versions-'));
  after(() => rmSync(repo, { recursive: true, force: true }));
  // Without the GIT_* variables: in a git hook they point at this repository, not the one made here.
  const env = Object.fromEntries(
    Object.entries(process.env).filter(([name]) => !name.startsWith('GIT_')),
  );
  const git = (...args) =>
    execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', ...args], {
      cwd: repo,
      env,
    });
  const run = (command) =>
    spawnSync(process.execPath, [script, command], { cwd: repo, env, encoding: 'utf8' });

  it('reads all tags, also those the checkout cannot reach, and fails with a message', () => {
    git('init', '--quiet');
    git('commit', '--quiet', '--allow-empty', '-m', 'one');
    const none = run('last');
    assert.equal(none.status, 1);
    assert.match(none.stderr, /no stable release tag/);

    git('commit', '--quiet', '--allow-empty', '-m', 'two');
    git('tag', 'v0.5.0');
    git('checkout', '--quiet', 'HEAD~1');
    assert.equal(run('last').stdout, '0.5.0\n');
    assert.equal(run('upgrade-from').stdout, '["0.5.0"]\n');
    assert.equal(run('nonsense').status, 2);
  });
});
