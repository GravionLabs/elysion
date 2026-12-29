// Which browser runs which spec (apps/e2e/playwright.config.ts, ADR 0030, amendment #1185). Playwright itself lists the
// tests, which needs neither a browser nor the stack.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';

const e2e = fileURLToPath(new URL('../../apps/e2e/', import.meta.url));
const config = readFileSync(`${e2e}playwright.config.ts`, 'utf8');
const [, list] = /const CROSS_BROWSER_SPECS = \[([^\]]*)\]/.exec(config);
const listed = [...list.matchAll(/'([^']+)'/g)].map(([, name]) => `${name}.spec.ts`).toSorted();
const specs = readdirSync(`${e2e}tests`)
  .filter((file) => file.endsWith('.spec.ts'))
  .toSorted();

/** The spec files each project runs. */
const specsByProject = (all) => {
  const out = execFileSync(
    process.execPath,
    ['node_modules/@playwright/test/cli.js', 'test', '--list', '--reporter=json'],
    { cwd: e2e, env: { ...process.env, E2E_ALL_BROWSERS: all }, maxBuffer: 32 * 1024 * 1024 },
  );
  const files = { chromium: new Set(), firefox: new Set(), webkit: new Set() };
  const walk = (suite) => {
    for (const spec of suite.specs ?? []) {
      for (const test of spec.tests) files[test.projectName].add(spec.file);
    }
    suite.suites?.forEach(walk);
  };
  JSON.parse(out).suites.forEach(walk);
  return Object.fromEntries(
    Object.entries(files).map(([project, names]) => [project, [...names].toSorted()]),
  );
};

describe('the browsers of the browser tests', () => {
  it('names only specs that exist', () => {
    assert.ok(listed.length > 0);
    for (const file of listed) assert.ok(existsSync(`${e2e}tests/${file}`), file);
  });

  it('runs all specs in Chromium and the listed ones in Firefox and WebKit', () => {
    assert.deepEqual(specsByProject(''), { chromium: specs, firefox: listed, webkit: listed });
  });

  it('runs all specs in all three when E2E_ALL_BROWSERS asks for them', () => {
    assert.deepEqual(specsByProject('true'), { chromium: specs, firefox: specs, webkit: specs });
  });
});
