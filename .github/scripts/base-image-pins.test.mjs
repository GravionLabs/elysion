// Every base image of a Dockerfile is pinned by digest next to a readable version tag (#1098, ADR 0024).
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const dockerfiles = execFileSync('git', ['ls-files', '*Dockerfile*'], {
  cwd: root,
  encoding: 'utf8',
})
  .split('\n')
  .filter(Boolean);

/** The images of the `FROM` lines that are pulled from a registry, without the stages built on top of one. */
function baseImages(dockerfile) {
  const stages = new Set();
  const images = [];
  for (const line of readFileSync(join(root, dockerfile), 'utf8').split('\n')) {
    const from = /^\s*FROM\s+(?:--\S+\s+)*(\S+)(?:\s+AS\s+(\S+))?/i.exec(line);
    if (!from) continue;
    const [, image, stage] = from;
    if (!stages.has(image)) images.push(image);
    if (stage) stages.add(stage);
  }
  return images;
}

test('every Dockerfile has a base image to check', () => {
  assert.ok(dockerfiles.length >= 5, `found only ${dockerfiles.join(', ')}`);
  for (const dockerfile of dockerfiles)
    assert.notEqual(baseImages(dockerfile).length, 0, dockerfile);
});

test('every base image has a version tag and a digest', () => {
  for (const dockerfile of dockerfiles) {
    for (const image of baseImages(dockerfile)) {
      // A version, not a floating name such as `alpine` or `latest`, which moves to any newer release.
      assert.match(image, /:\d[\w.-]*@sha256:[0-9a-f]{64}$/, `${dockerfile}: ${image}`);
    }
  }
});
