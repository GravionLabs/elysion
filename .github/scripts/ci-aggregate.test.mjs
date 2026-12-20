// The job `CI` of ci.yml is the one check of that workflow a ruleset requires (docs/adr/0030-rolling-release-branch.md):
// a job it does not need can be red, or still running, while a pull request is merged.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';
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
