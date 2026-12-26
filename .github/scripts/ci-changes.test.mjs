// Which jobs of ci.yml a pull request runs (#1051). The file lists are those of real pull requests.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { chmodSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { delimiter, join } from 'node:path';
import { after, describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';
import { parse } from 'yaml';
import { classify } from './ci-changes.mjs';

const PULL_REQUESTS = {
  1041: ['.github/workflows/issues.yml'],
  1034: [
    'apps/business-backend/AGENTS.md',
    'apps/e2e/AGENTS.md',
    'apps/frontend-canvas/AGENTS.md',
    'docs/agents-md-refs/backend-data.md',
    'docs/agents-md-refs/backend-endpoints.md',
    'docs/agents-md-refs/canvas-collaboration.md',
    'docs/agents-md-refs/canvas-element-contract.md',
    'docs/agents-md-refs/canvas-pdf-import.md',
    'docs/agents-md-refs/e2e-browsers.md',
    'docs/agents-md-refs/e2e-stack-requirements.md',
    'docs/agents-md-refs/e2e-suites.md',
  ],
  1045: [
    '.github/renovate.json5',
    '.github/workflows/renovate.yml',
    'docs/adr/0024-renovate-for-dependency-updates.md',
  ],
  1025: [
    'apps/frontend/src/app/board-list/board-list.scss',
    'apps/frontend/src/app/invite/invite.scss',
  ],
  1038: ['apps/business-backend/Directory.Packages.props'],
};

const jobsFor = (files, event) => {
  const { code, dotnet, images } = classify(files, event);
  return { code, dotnet, images };
};
const NONE = { code: false, dotnet: false, images: false };
const ALL = { code: true, dotnet: true, images: true };

describe('classify', () => {
  it('runs no build, coverage or scan for docs and config only', () => {
    for (const pr of [1041, 1034, 1045]) {
      assert.deepEqual(jobsFor(PULL_REQUESTS[pr]), NONE, `#${pr}`);
    }
    for (const file of ['.agents/config.json', '.github/ISSUE_TEMPLATE/bug.yml', 'README.md']) {
      assert.deepEqual(jobsFor([file]), NONE, file);
    }
  });

  it('runs the code and image jobs, not .NET, for a frontend change', () => {
    assert.deepEqual(jobsFor(PULL_REQUESTS[1025]), { code: true, dotnet: false, images: true });
  });

  it('runs the .NET jobs for the backend and a Directory.* file', () => {
    assert.deepEqual(jobsFor(PULL_REQUESTS[1038]), ALL);
    assert.equal(classify(['Directory.Build.props']).dotnet, true);
  });

  it('counts the dotfiles of an app or a package', () => {
    for (const file of [
      'apps/business-backend/.dockerignore',
      'apps/business-backend/.editorconfig',
    ]) {
      assert.deepEqual(jobsFor([file]), ALL, file);
    }
    assert.equal(classify(['packages/shared-types/.gitignore']).images, true);
  });

  it('runs everything for ci.yml, the lockfile and the classifier itself', () => {
    for (const file of [
      '.github/workflows/ci.yml',
      'pnpm-lock.yaml',
      '.github/scripts/ci-changes.mjs',
    ]) {
      assert.deepEqual(jobsFor(['README.md', file]), ALL, file);
    }
  });

  it('counts as code: root manifests, another workflow, the committed OpenAPI document', () => {
    for (const file of [
      'package.json',
      'pnpm-workspace.yaml',
      '.github/workflows/container.yml',
      'docs/api/openapi.v1.json',
      'infra/helm/elysion/values.yaml',
    ]) {
      assert.equal(classify([file]).code, true, file);
    }
  });

  it('scans the images for what goes into their build', () => {
    for (const file of ['packages/shared-types/src/index.ts', '.trivyignore', 'package.json']) {
      assert.equal(classify([file]).images, true, file);
    }
  });

  it('runs everything when the list is empty, cut off, or the event is no pull request', () => {
    assert.deepEqual(jobsFor([]), ALL);
    assert.deepEqual(jobsFor(Array(3000).fill('README.md')), ALL);
    for (const event of ['push', 'workflow_dispatch']) {
      assert.deepEqual(jobsFor(['README.md'], event), ALL, event);
    }
  });

  it('names the changed workflows for actionlint', () => {
    assert.equal(classify(PULL_REQUESTS[1045]).workflows, '.github/workflows/renovate.yml');
    assert.equal(classify(['README.md']).workflows, '');
    assert.equal(classify(['.github/workflows/$(id).yml']).workflows, 'all');
    assert.equal(classify([]).workflows, 'all');
  });
});

describe('ci.yml', () => {
  const root = fileURLToPath(new URL('../../', import.meta.url));
  const { jobs } = parse(readFileSync(join(root, '.github/workflows/ci.yml'), 'utf8'));
  const temp = mkdtempSync(join(tmpdir(), 'elysion-ci-changes-'));
  after(() => rmSync(temp, { recursive: true, force: true }));

  /** What the step of the job `changes` puts out when `gh` runs `gh`. */
  const step = (gh, event = 'pull_request') => {
    writeFileSync(join(temp, 'gh'), `#!/bin/sh\n${gh}\n`);
    chmodSync(join(temp, 'gh'), 0o755);
    const output = join(temp, 'output');
    writeFileSync(output, '');
    execFileSync('bash', ['-e', '-c', jobs.changes.steps.find(({ id }) => id === 'filter').run], {
      cwd: root,
      env: {
        PATH: [temp, process.env.PATH].join(delimiter),
        EVENT: event,
        REPO: 'o/r',
        PR: '1',
        RUNNER_TEMP: temp,
        GITHUB_OUTPUT: output,
      },
    });
    return readFileSync(output, 'utf8');
  };
  const all = 'code=true\ndotnet=true\nimages=true\nworkflows=all\n';

  it('classifies the listed files', () => {
    assert.equal(step('echo README.md'), 'code=false\ndotnet=false\nimages=false\nworkflows=\n');
  });

  it('runs everything when the listing is empty or fails, also after a first page, and on a push', () => {
    assert.equal(step('exit 0'), all);
    assert.equal(step('echo README.md; exit 1'), all);
    assert.equal(step('echo README.md', 'push'), all);
  });

  it('skips a job only on the output of changes that is for it', () => {
    const conditions = {
      verify: 'code',
      e2e: 'code',
      'dotnet-coverage': 'dotnet',
      scan: 'images',
    };
    for (const [id, output] of Object.entries(conditions)) {
      assert.equal(jobs[id].needs, 'changes', id);
      assert.equal(jobs[id].if, `needs.changes.outputs.${output} != 'false'`, id);
    }
    assert.equal(jobs.checks.if, undefined);
    assert.equal(jobs.audit.if, undefined);
  });

  it('releases only after changes and every check, so a skipped one stops the release', () => {
    assert.deepEqual(jobs.version.needs, jobs.ci.needs);
    assert.doesNotMatch(jobs.version.if, /always\(\)|cancelled\(\)|failure\(\)/);
  });
});
