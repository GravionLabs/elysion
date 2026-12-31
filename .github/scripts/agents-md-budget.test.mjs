import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';

// An AGENTS.md is read in every session that works in its folder (#1028): the root one has a budget, a nested one a small one.
const ROOT_BUDGET = 8000;
const NESTED_BUDGET = 2000;
// The reference files that were deleted: what an agent needs is in the AGENTS.md of the folder it holds for.
const REFS = 'docs/agents-md-refs';
// Not instructions of this repository: test data, templates and the skills, which bring their own.
const NOT_OURS = /(^|\/)(fixtures|templates|skills)\//;

const root = fileURLToPath(new URL('../../', import.meta.url));

/** Every AGENTS.md of the checkout that git tracks or would add. */
const agentsFiles = execFileSync(
  'git',
  ['ls-files', '--cached', '--others', '--exclude-standard', '--', 'AGENTS.md', '**/AGENTS.md'],
  { cwd: root, encoding: 'utf8' },
)
  .split('\n')
  .filter((path) => path && !NOT_OURS.test(path) && existsSync(join(root, path)));

describe('AGENTS.md (#1028)', () => {
  it('finds the root file and the nested ones', () => {
    assert.ok(agentsFiles.includes('AGENTS.md'));
    assert.ok(agentsFiles.length > 1, agentsFiles.join(', '));
  });

  for (const path of agentsFiles) {
    const budget = path === 'AGENTS.md' ? ROOT_BUDGET : NESTED_BUDGET;
    it(`${path} has at most ${budget} characters`, () => {
      const { length } = readFileSync(join(root, path), 'utf8');
      assert.ok(
        length <= budget,
        `${path} has ${length} characters, ${length - budget} over: keep only what a session damages something without and no check reports`,
      );
    });
  }

  it(`has no ${REFS}/`, () => {
    assert.ok(!existsSync(join(root, REFS)), `${REFS}/ exists: its files were deleted on purpose`);
  });
});
