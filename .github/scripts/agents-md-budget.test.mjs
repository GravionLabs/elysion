import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';

// The budget of the `agents-md` skill of GravionLabs/skills (#1028): an AGENTS.md is read in every session.
const BUDGET = 8000;
const REFS = 'docs/agents-md-refs';

const root = fileURLToPath(new URL('../../', import.meta.url));
const read = (path) => readFileSync(join(root, path), 'utf8');

const agentsFiles = [
  'AGENTS.md',
  ...readdirSync(join(root, 'apps'))
    .map((app) => `apps/${app}/AGENTS.md`)
    .filter((path) => existsSync(join(root, path))),
];

describe('AGENTS.md (#1028)', () => {
  for (const path of agentsFiles) {
    it(`${path} has at most ${BUDGET} characters`, () => {
      const { length } = read(path);
      assert.ok(
        length <= BUDGET,
        `${path} has ${length} characters, ${length - BUDGET} over: move what only some tasks need to ${REFS}/<topic>.md`,
      );
    });
  }

  it(`names every file under ${REFS}/`, () => {
    const text = agentsFiles.map(read).join('\n');
    const unnamed = readdirSync(join(root, REFS), { recursive: true, withFileTypes: true })
      .filter((entry) => entry.isFile())
      .map((entry) => join(entry.parentPath, entry.name).slice(root.length))
      .filter((path) => !text.includes(path));
    assert.deepEqual(
      unnamed,
      [],
      `no AGENTS.md names these files: add "before <task>, read <file>"`,
    );
  });
});
