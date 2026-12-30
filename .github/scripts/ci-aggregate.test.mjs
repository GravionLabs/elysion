// The job `CI` of ci.yml is the one check of that workflow a ruleset requires (docs/adr/0030-rolling-release-branch.md):
// a job it does not need can be red, or still running, while a pull request is merged. The job `Stack` is the same for
// container.yml.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import {
  chmodSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { delimiter, dirname, join } from 'node:path';
import { after, before, describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';
import { runInNewContext } from 'node:vm';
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

  it('reports on every pull request into main and a release branch', () => {
    assert.deepEqual(workflow.on.pull_request, { branches: ['main', 'release/**'] });
  });

  // A release branch has its release pull request into main: a push run would run everything twice for the same commit.
  it('runs on a push to main only', () => {
    assert.deepEqual(workflow.on.push, { branches: ['main'] });
  });
});

// A merge into release/next is a push to the release pull request. Cancelling its run at every merge lets no run end; GitHub
// keeps one running and one waiting run per group, the newest (#1180).
describe('the concurrency of ci.yml and container.yml', () => {
  const repository = 'GravionLabs/elysion';

  /** Evaluates `cancel-in-progress` for an event; the operators of the expressions used here mean the same in JavaScript. */
  const cancels = (
    { concurrency },
    event,
    headRef = '',
    headRepository = repository,
    inputs = {},
  ) => {
    const [, expression] = /^\$\{\{(.*)\}\}$/s.exec(String(concurrency['cancel-in-progress']));
    const github = {
      event_name: event,
      head_ref: headRef,
      repository,
      event: { pull_request: { head: { repo: { full_name: headRepository } } } },
    };
    return runInNewContext(expression, { github, inputs });
  };

  for (const [file, group] of [
    ['ci.yml', 'ci-${{ github.ref }}'],
    ['container.yml', "container-${{ github.ref }}${{ inputs.release && '-release' || '' }}"],
  ]) {
    const parsed = parse(readFileSync(new URL(`../workflows/${file}`, import.meta.url), 'utf8'));

    it(`${file} lets the run of the release pull request end, and cancels that of every other`, () => {
      assert.equal(parsed.concurrency.group, group);
      assert.equal(cancels(parsed, 'pull_request', 'release/next'), false);
      assert.equal(cancels(parsed, 'pull_request', 'agent/1-x'), true);
      assert.equal(cancels(parsed, 'pull_request', 'release/next', 'someone/elysion'), true);
    });
  }

  it('container.yml does not cancel the run before a release', () => {
    const container = parse(
      readFileSync(new URL('../workflows/container.yml', import.meta.url), 'utf8'),
    );
    assert.equal(cancels(container, 'push', '', repository, { release: true }), false);
  });

  it('ci.yml cancels no push to main and no run by hand', () => {
    assert.equal(cancels(workflow, 'push'), false);
    assert.equal(cancels(workflow, 'workflow_dispatch'), false);
  });
});

describe('container.yml', () => {
  const root = fileURLToPath(new URL('../../', import.meta.url));
  const container = parse(readFileSync(join(root, '.github/workflows/container.yml'), 'utf8'));
  const { stack, report } = container.jobs;
  const stackJobs = Object.keys(container.jobs).filter(
    (id) => !['changes', 'stack', 'report'].includes(id),
  );
  const temp = mkdtempSync(join(tmpdir(), 'elysion-container-'));
  after(() => rmSync(temp, { recursive: true, force: true }));

  /** Runs the script of a step, with `bin` as the first folder of the PATH, and gives back what it wrote to the output. */
  const run = (step, env, cwd = root) => {
    const output = join(temp, 'output');
    writeFileSync(output, '');
    execFileSync('bash', ['-e', '-c', step.run], {
      cwd,
      env: {
        PATH: [join(temp, 'bin'), process.env.PATH].join(delimiter),
        RUNNER_TEMP: temp,
        GITHUB_OUTPUT: output,
        ...env,
      },
    });
    return readFileSync(output, 'utf8');
  };
  /** Puts a command into `bin` that writes its arguments, one call per line, to the file `calls` and runs `script`. */
  const fake = (name, script = '') => {
    mkdirSync(join(temp, 'bin'), { recursive: true });
    writeFileSync(join(temp, 'calls'), '');
    writeFileSync(
      join(temp, 'bin', name),
      `#!/bin/sh\necho "$@" | tr '\\n' ' ' >> "${join(temp, 'calls')}"\necho >> "${join(temp, 'calls')}"\n${script}\n`,
    );
    chmodSync(join(temp, 'bin', name), 0o755);
  };
  const calls = () =>
    readFileSync(join(temp, 'calls'), 'utf8')
      .split('\n')
      .map((line) => line.trim())
      .filter(Boolean);

  it('has the aggregate job Stack: it needs every other job, always runs, fails on a failed or cancelled one', () => {
    assert.equal(stack.name, 'Stack');
    assert.deepEqual(stack.needs.toSorted(), ['changes', ...stackJobs].toSorted());
    assert.equal(stack.if, 'always()');
    assert.deepEqual(
      stack.steps.map((step) => [step.if, step.run]),
      [["contains(needs.*.result, 'failure') || contains(needs.*.result, 'cancelled')", 'exit 1']],
    );
  });

  it('reports on every pull request, and a job runs only on the output of changes that is for it', () => {
    assert.deepEqual(container.on.pull_request, { branches: ['main', 'release/**'] });
    const conditions = {
      demo: "needs.changes.outputs.stack == 'true' || needs.changes.outputs.browser != ''",
      kind: "needs.changes.outputs.kind == 'true'",
      upgrade: "needs.changes.outputs.stack == 'true'",
      'side-by-side': "needs.changes.outputs.stack == 'true'",
    };
    assert.deepEqual(stackJobs.toSorted(), Object.keys(conditions).toSorted());
    for (const [id, condition] of Object.entries(conditions)) {
      assert.equal(container.jobs[id].needs, 'changes', id);
      assert.equal(container.jobs[id].if, condition, id);
    }
    for (const output of ['stack', 'kind', 'browser']) {
      assert.equal(
        container.jobs.changes.outputs[output],
        `\${{ steps.diff.outputs.${output} }}`,
        output,
      );
    }
  });

  describe('the step that decides', () => {
    const step = container.jobs.changes.steps.find(({ id }) => id === 'diff');
    const repo = join(temp, 'repo');
    const git = (...args) =>
      execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', ...args], { cwd: repo });
    const write = (file, content = `${file}\n`) => {
      mkdirSync(dirname(join(repo, file)), { recursive: true });
      writeFileSync(join(repo, file), content);
    };

    /** What the step puts out for a pull request that changes `file`. */
    const decide = (file, { event = 'pull_request', base = 'release/next' } = {}) => {
      git('checkout', '-q', '-B', 'change', 'base');
      write(file);
      git('add', '-A');
      git('commit', '-q', '-m', 'change');
      git('checkout', '-q', '-B', 'merge', 'base');
      git('merge', '-q', '--no-ff', '-m', 'merge', 'change');
      return outputs({ EVENT: event, BASE: base });
    };
    const outputs = (env) => {
      const lines = run(step, env, repo).trim().split('\n');
      const {
        stack: whole,
        kind,
        browser,
      } = Object.fromEntries(
        lines.map((line) => [line.slice(0, line.indexOf('=')), line.slice(line.indexOf('=') + 1)]),
      );
      return [whole, kind, browser];
    };

    before(() => {
      mkdirSync(repo);
      git('init', '-q', '-b', 'base');
      const script = '.github/scripts/ci-changes.mjs';
      write(script, readFileSync(join(root, script), 'utf8'));
      git('add', '-A');
      git('commit', '-q', '-m', 'base');
    });

    it('starts nothing for a stylesheet, a service or a document', () => {
      for (const file of ['apps/frontend/src/a.scss', 'apps/bff/src/main.ts', 'docs/apps/x.md']) {
        assert.deepEqual(decide(file), ['false', 'false', ''], file);
      }
    });

    it('starts everything for a Dockerfile, a migration, the lockfile', () => {
      for (const file of [
        'apps/bff/Dockerfile',
        'apps/business-backend/src/Api/Data/Migrations/1_X.cs',
        'pnpm-lock.yaml',
      ]) {
        assert.deepEqual(decide(file), ['true', 'true', ''], file);
      }
    });

    it('names the changed browser test', () => {
      assert.deepEqual(decide('apps/e2e/tests/io.spec.ts'), ['false', 'false', 'tests/io.spec.ts']);
    });

    it('starts everything into main, by hand, and when the comparison fails', () => {
      const whole = ['true', 'true', ''];
      assert.deepEqual(decide('docs/roadmap.md', { base: 'main' }), whole);
      assert.deepEqual(decide('docs/roadmap.md', { event: 'workflow_dispatch', base: '' }), whole);
      git('checkout', '-q', 'base'); // the first commit: there is no HEAD^1
      assert.deepEqual(outputs({ EVENT: 'pull_request', BASE: 'release/next' }), whole);
    });
  });

  describe('the job upgrade', () => {
    const { upgrade, changes } = container.jobs;
    const step = changes.steps.find(({ id }) => id === 'versions');

    it('rehearses the upgrade once for each release, and a red one does not stop the others', () => {
      assert.deepEqual(upgrade.strategy, {
        'fail-fast': false,
        matrix: { version: '${{ fromJSON(needs.changes.outputs.upgrade-from) }}' },
      });
      assert.deepEqual(
        upgrade.steps.map(({ run: script }) => script).filter((script) => /scripts\//.test(script)),
        ['bash scripts/upgrade-rehearsal.sh ${{ matrix.version }}'],
      );
    });

    it('prints the logs of the services of the project the script runs as when it fails', () => {
      assert.equal(upgrade.env.COMPOSE_PROJECT_NAME, 'elysion');
      const logs = upgrade.steps.at(-1);
      assert.equal(logs.if, 'failure()');
      assert.match(logs.run, /^docker compose logs /);
    });

    it('gets the releases from changes, which has all tags and asks only when the stack starts', () => {
      assert.equal(changes.steps[0].with['fetch-depth'], 0);
      assert.equal(step.if, "steps.diff.outputs.stack == 'true'");
      assert.equal(changes.outputs['upgrade-from'], '${{ steps.versions.outputs.upgrade-from }}');
    });

    it('gets them as a JSON list, and the step fails when there is no release', () => {
      const repo = join(temp, 'releases');
      const git = (...args) =>
        execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', ...args], { cwd: repo });
      mkdirSync(join(repo, 'scripts'), { recursive: true });
      const script = 'scripts/release-versions.mjs';
      writeFileSync(join(repo, script), readFileSync(join(root, script)));
      git('init', '-q');
      git('commit', '-q', '--allow-empty', '-m', 'base');

      assert.throws(() => run(step, {}, repo), /no stable release tag/);
      git('tag', 'v0.5.0');
      assert.equal(run(step, {}, repo), 'upgrade-from=["0.5.0"]\n');
    });
  });

  describe('the job side-by-side', () => {
    const job = container.jobs['side-by-side'];

    it('runs the last release without and with the tab, the second time over the volumes of the first', () => {
      const repo = join(temp, 'side-by-side');
      const git = (...args) =>
        execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', ...args], { cwd: repo });
      mkdirSync(join(repo, 'scripts'), { recursive: true });
      const script = 'scripts/release-versions.mjs';
      writeFileSync(join(repo, script), readFileSync(join(root, script)));
      writeFileSync(join(repo, 'scripts/side-by-side.sh'), 'echo "$@" >> "$GITHUB_OUTPUT"\n');
      git('init', '-q');
      git('commit', '-q', '--allow-empty', '-m', 'base');
      const steps = job.steps.filter((step) => /side-by-side\.sh/.test(step.run ?? ''));

      assert.throws(() => run(steps[0], {}, repo), /no stable release tag/);
      git('tag', 'v0.4.0');
      git('tag', 'v0.5.0');
      assert.deepEqual(
        steps.map((step) => run(step, {}, repo)),
        ['0.5.0\n', '0.5.0 --tab --force\n'],
      );
      assert.equal(job.steps[0].with['fetch-depth'], 0);
    });

    it('prints the logs of all services and uploads the report of the browser test when it fails', () => {
      const upload = job.steps.find(({ uses }) => uses?.startsWith('actions/upload-artifact@'));
      assert.equal(upload.if, 'failure()');
      assert.equal(upload.with.path, 'apps/e2e/playwright-report');
      const names = Object.values(container.jobs)
        .flatMap(({ steps = [] }) => steps)
        .filter(({ uses }) => uses?.startsWith('actions/upload-artifact@'))
        .map((step) => step.with.name);
      assert.equal(new Set(names).size, names.length, 'two jobs upload an artifact of one name');

      const logs = job.steps.at(-1);
      assert.equal(logs.if, 'failure()');
      assert.match(logs.run, /-f docker-compose\.versions\.yml --profile two-realtimes logs /);
      const versions = readFileSync(join(root, 'docker-compose.versions.yml'), 'utf8');
      for (const [, name] of versions.matchAll(/\$\{(\w+_VERSION):\?\}/g)) {
        assert.ok(logs.env[name], name);
      }
    });
  });

  describe('the run before a release', () => {
    const { browsers, version, images, release } = jobs;

    it('is called by ci.yml on a push to main, and version, images and release wait for it', () => {
      assert.equal(browsers.uses, './.github/workflows/container.yml');
      assert.equal(browsers.if, version.if);
      assert.deepEqual(browsers.with, { release: true });
      assert.equal(container.on.workflow_call.inputs.release.default, false);
      assert.ok(version.needs.includes('browsers'));
      assert.ok([images.needs].flat().includes('version'));
      assert.ok(release.needs.includes('images'));
      for (const job of [version, images, release]) assert.doesNotMatch(job.if ?? '', /always|!/);
    });

    it('grants what the jobs of container.yml ask for, or GitHub refuses to start ci.yml', () => {
      for (const job of Object.values(container.jobs)) {
        for (const [scope, access] of Object.entries(job.permissions ?? {})) {
          assert.ok(['write', access].includes(browsers.permissions[scope]), scope);
        }
      }
    });

    it('starts the browser tests alone', () => {
      const step = container.jobs.changes.steps.find(({ id }) => id === 'diff');

      assert.equal(step.env.RELEASE, '${{ inputs.release }}');
      assert.equal(run(step, { RELEASE: 'true' }), 'stack=false\nkind=false\nbrowser=all\n');
    });

    it('is the only run that asks for every browser test', () => {
      assert.equal(
        container.jobs.demo.env.E2E_ALL_BROWSERS,
        "${{ inputs.release && 'true' || '' }}",
      );
      const folder = join(root, '.github/workflows');
      const mentions = readdirSync(folder).flatMap((file) =>
        readFileSync(join(folder, file), 'utf8')
          .split('\n')
          .filter((line) => /E2E_ALL_BROWSERS:|^\s+release: true/.test(line))
          .map((line) => `${file}: ${line.trim()}`),
      );
      assert.deepEqual(mentions.toSorted(), [
        'ci.yml: release: true',
        "container.yml: E2E_ALL_BROWSERS: ${{ inputs.release && 'true' || '' }}",
      ]);
    });
  });

  describe('the browser tests', () => {
    const step = container.jobs.demo.steps.find(({ name }) => name === 'Browser tests');
    const testRun = (whole, tests, all = '') => {
      fake('pnpm');
      run(step, { WHOLE_STACK: whole, BROWSER_TESTS: tests, E2E_ALL_BROWSERS: all });
      return calls();
    };

    it('run in every browser for the whole stack, otherwise the named ones in Chromium', () => {
      assert.deepEqual(testRun('true', ''), ['test:browser']);
      assert.deepEqual(testRun('false', 'all'), ['test:browser --project=chromium']);
      assert.deepEqual(testRun('false', 'tests/a.spec.ts tests/b.spec.ts'), [
        'test:browser --project=chromium tests/a.spec.ts tests/b.spec.ts',
      ]);
    });

    it('run all in every browser before a release, which installs the three', () => {
      assert.deepEqual(testRun('false', 'all', 'true'), ['test:browser']);
      const install = container.jobs.demo.steps.find(
        ({ name }) => name === 'Install the browser tests',
      );
      fake('pnpm');
      run(install, { WHOLE_STACK: 'false', E2E_ALL_BROWSERS: 'true' });
      assert.match(calls().at(-1), /playwright install --with-deps chromium firefox webkit$/);
    });
  });

  describe('the issue for a red release/next', () => {
    const [step] = report.steps;
    /** The calls of `gh` after the one that looks for the issue, which finds `issue`. */
    const reported = (result, issue = '') => {
      fake('gh', `[ "$2" != list ] || echo "${issue}"`);
      const needs = {
        changes: { result: 'success' },
        demo: { result },
        kind: { result: 'skipped' },
        stack: { result: result === 'success' ? 'success' : 'failure' },
      };
      run(step, {
        RESULT: needs.stack.result,
        JOBS: JSON.stringify(needs),
        COMMIT: 'abc123',
        RUN_URL: 'https://run',
        TITLE: step.env.TITLE,
      });
      return calls().slice(1);
    };

    it('is for the release pull request of this repository, not for a cancelled run', () => {
      assert.deepEqual(report.needs.toSorted(), ['stack', ...stack.needs].toSorted());
      assert.deepEqual(report.permissions, { issues: 'write' });
      for (const condition of [
        '!cancelled()',
        "github.event_name == 'pull_request'",
        "github.base_ref == 'main'",
        "github.head_ref == 'release/next'",
        'github.event.pull_request.head.repo.full_name == github.repository',
      ]) {
        assert.ok(report.if.split(/\s*&&\s*/).includes(condition), condition);
      }
    });

    it('is opened by a red run, also one that ran into its timeout, and names the red jobs', () => {
      for (const result of ['failure', 'cancelled']) {
        const [create, ...more] = reported(result);
        assert.match(create, /^issue create --title \[Bug\] .* --label bug --label area:infra /);
        assert.match(create, /at abc123: https:\/\/run\s+Red jobs: `demo`/);
        assert.deepEqual(more, []);
      }
    });

    it('gets a comment while it stays red', () => {
      assert.deepEqual(reported('failure', '7'), [
        'issue comment 7 --body Still red at abc123 (`demo`): https://run',
      ]);
    });

    it('is closed by a green run, which does nothing without one', () => {
      assert.deepEqual(reported('success', '7'), [
        'issue comment 7 --body Green again at abc123: https://run',
        'issue close 7',
      ]);
      assert.deepEqual(reported('success'), []);
    });
  });
});
