// The job `CI` of ci.yml is the one check of that workflow a ruleset requires (docs/adr/0030-rolling-release-branch.md):
// a job it does not need can be red, or still running, while a pull request is merged. The job `Stack` is the same for
// container.yml.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { after, before, describe, it } from 'node:test';
import { parse } from 'yaml';

const workflow = parse(readFileSync(new URL('../workflows/ci.yml', import.meta.url), 'utf8'));
const { jobs } = workflow;
const needsOf = (id) => [jobs[id].needs ?? []].flat();

// The release jobs: their `if` limits them to a push, and a job that needs one of them is skipped with it.
const pushOnly = (id) =>
  /github\.event_name == 'push' &&/.test(jobs[id].if ?? '') || needsOf(id).some(pushOnly);

describe('the aggregate job CI of ci.yml', () => {
  it('needs every job that runs on a pull request', () => {
    const onPullRequest = Object.keys(jobs).filter((id) => id !== 'ci' && !pushOnly(id));

    assert.deepEqual(needsOf('ci').toSorted(), onPullRequest.toSorted());
  });

  it('is named CI, always runs and fails on a failed or cancelled job', () => {
    assert.equal(jobs.ci.name, 'CI');
    assert.equal(jobs.ci.if, 'always()');
    assert.deepEqual(
      jobs.ci.steps.map((step) => [step.if, step.run]),
      [["contains(needs.*.result, 'failure') || contains(needs.*.result, 'cancelled')", 'exit 1']],
    );
  });

  it('reports on a pull request into a release branch and on a push to it', () => {
    assert.ok(workflow.on.pull_request.branches.includes('release/**'));
    assert.ok(workflow.on.push.branches.includes('release/**'));
  });
});

describe('the aggregate job Stack of container.yml', () => {
  const container = parse(
    readFileSync(new URL('../workflows/container.yml', import.meta.url), 'utf8'),
  );
  const stackJobs = Object.keys(container.jobs).filter((id) => !['changes', 'stack'].includes(id));

  it('needs every other job, always runs and fails on a failed or cancelled job', () => {
    const { stack } = container.jobs;

    assert.equal(stack.name, 'Stack');
    assert.deepEqual(stack.needs.toSorted(), ['changes', ...stackJobs].toSorted());
    assert.equal(stack.if, 'always()');
    assert.deepEqual(
      stack.steps.map((step) => [step.if, step.run]),
      [["contains(needs.*.result, 'failure') || contains(needs.*.result, 'cancelled')", 'exit 1']],
    );
  });

  it('reports on every pull request, and the jobs of the stack run only when it changed', () => {
    assert.deepEqual(container.on.pull_request, { branches: ['main', 'release/**'] });
    assert.ok(stackJobs.length > 0);
    for (const id of stackJobs) {
      assert.equal(container.jobs[id].needs, 'changes', id);
      assert.equal(container.jobs[id].if, "needs.changes.outputs.stack == 'true'", id);
    }
  });

  describe('the step that decides', () => {
    const step = container.jobs.changes.steps.find(({ id }) => id === 'diff');
    const repo = mkdtempSync(join(tmpdir(), 'elysion-stack-changes-'));
    const git = (...args) =>
      execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', ...args], { cwd: repo });
    const write = (file) => {
      mkdirSync(dirname(join(repo, file)), { recursive: true });
      writeFileSync(join(repo, file), `${file}\n`);
    };

    /** What the step puts out for a pull request that changes `file`. */
    const decide = (file, event = 'pull_request') => {
      git('checkout', '-q', '-B', 'change', 'base');
      write(file);
      git('add', '-A');
      git('commit', '-q', '-m', 'change');
      git('checkout', '-q', '-B', 'merge', 'base');
      git('merge', '-q', '--no-ff', '-m', 'merge', 'change');
      const output = join(repo, '.git', 'output');
      writeFileSync(output, '');
      execFileSync('bash', ['-e', '-c', step.run], {
        cwd: repo,
        env: {
          PATH: process.env.PATH,
          EVENT: event,
          STACK_PATHS: step.env.STACK_PATHS,
          GITHUB_OUTPUT: output,
        },
      });
      return readFileSync(output, 'utf8').trim();
    };

    before(() => {
      git('init', '-q', '-b', 'base');
      write('README.md');
      git('add', '-A');
      git('commit', '-q', '-m', 'base');
    });
    after(() => rmSync(repo, { recursive: true, force: true }));

    it('runs the stack for its files', () => {
      for (const file of ['apps/bff/src/main.ts', 'docker-compose.dev.yml', '.env.example']) {
        assert.equal(decide(file), 'stack=true', file);
      }
    });

    it('skips it for other files', () => {
      for (const file of ['docs/roadmap.md', 'infra/docker-compose.yml', 'docs/apps/x.md']) {
        assert.equal(decide(file), 'stack=false', file);
      }
    });

    it('runs it when started by hand', () => {
      assert.equal(decide('docs/roadmap.md', 'workflow_dispatch'), 'stack=true');
    });
  });
});
