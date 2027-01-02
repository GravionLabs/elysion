// The selection of the gate `pnpm check:changed` (scripts/check-changed.mjs, #1124): a selection that is too narrow skips
// checks without a sign, so it is held to recorded file lists, against the workspace of this repository.
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { delimiter, dirname, join } from 'node:path';
import { after, describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';
import { readWorkspace, steps } from '../../scripts/check-changed.mjs';
import { select } from '../../scripts/check-changed-rules.mjs';

const root = fileURLToPath(new URL('../../', import.meta.url));
const workspace = readWorkspace(root);
const all = workspace.map((pkg) => pkg.name);
const of = (...paths) =>
  select(
    paths.map((path) => ({ path })),
    workspace,
  );
const named = (...short) => short.map((name) => `@elysion/${name}`).toSorted();
const packagesOf = (selection) => selection.packages.toSorted();

describe('the selection of check:changed', () => {
  it('#1025, two style sheets of the frontend: the frontend, its readers, without .NET', () => {
    const selection = of(
      'apps/frontend/src/app/board-list/board-list.scss',
      'apps/frontend/src/app/invite/invite.scss',
    );

    assert.equal(selection.everything, undefined);
    assert.equal(selection.dotnet, false);
    assert.deepEqual(packagesOf(selection), named('e2e', 'frontend', 'site'));
  });

  it('#1034, AGENTS.md files and docs: only the site, which shows the docs', () => {
    const selection = of(
      'apps/business-backend/AGENTS.md',
      'apps/e2e/AGENTS.md',
      'apps/frontend-canvas/AGENTS.md',
      'docs/specs/business-backend.md',
    );

    assert.equal(selection.everything, undefined);
    assert.equal(selection.dotnet, false);
    assert.deepEqual(packagesOf(selection), named('site'));
  });

  it('#1038, a package version of the backend: .NET and no workspace package', () => {
    const selection = of('apps/business-backend/Directory.Packages.props');

    assert.equal(selection.everything, undefined);
    assert.equal(selection.dotnet, true);
    assert.deepEqual(selection.packages, []);
  });

  it('#1041, a workflow: everything', () => {
    const selection = of('.github/workflows/issues.yml');

    assert.match(selection.everything, /workflow/);
    assert.equal(selection.dotnet, true);
    assert.deepEqual(selection.packages, all);
    assert.deepEqual(selection.leftOut, []);
  });

  for (const [library, users] of [
    ['shared-types', named('shared-types', 'bff', 'realtime')],
    ['node-logging', named('node-logging', 'bff', 'realtime')],
    ['design-tokens', named('design-tokens', 'e2e', 'frontend', 'frontend-canvas', 'site')],
  ]) {
    it(`checks the users of packages/${library}, after it built the libraries`, () => {
      const selection = of(`packages/${library}/src/index.ts`);

      assert.deepEqual(packagesOf(selection), users);
      assert.ok(selection.libraries.includes(`@elysion/${library}`));
    });
  }

  it('builds the libraries a changed app reads', () => {
    assert.deepEqual(
      of('apps/bff/src/main.ts').libraries.toSorted(),
      named('node-logging', 'shared-types'),
    );
  });

  it('knows what is read from outside a package without a declared dependency', () => {
    assert.deepEqual(
      packagesOf(of('apps/frontend-canvas/src/main.tsx')),
      named('e2e', 'frontend', 'frontend-canvas', 'site'),
    );
    assert.deepEqual(packagesOf(of('docs/api/openapi.v1.json')), named('bff', 'site'));
    assert.deepEqual(
      packagesOf(of('apps/frontend/public/icon.svg')),
      named('e2e', 'frontend', 'site'),
    );
    assert.deepEqual(
      packagesOf(of('scripts/dev-stack-config.mjs')),
      named('e2e', 'frontend', 'site'),
    );
  });

  it('runs the readers of the workshop templates, and .NET, when one changes', () => {
    const selection = of(
      'apps/business-backend/src/Elysion.BusinessBackend.Api/Templates/workshops/de/big-retro.excalidraw',
    );

    assert.equal(selection.everything, undefined);
    assert.equal(selection.dotnet, true);
    // The tests of board-fields, which the MCP server and so the browser tests use, and of the realtime service and the
    // demo of the app read them.
    assert.deepEqual(
      packagesOf(selection),
      named('board-fields', 'e2e', 'frontend', 'mcp-server', 'realtime', 'site'),
    );
  });

  it('runs the frontend and the realtime service with .NET for a built-in template, which they read', () => {
    const selection = of(
      'apps/business-backend/src/Elysion.BusinessBackend.Api/Templates/welcome.excalidraw',
    );

    assert.equal(selection.dotnet, true);
    assert.deepEqual(packagesOf(selection), named('e2e', 'frontend', 'realtime', 'site'));
  });

  it('runs the site, which builds the demo of the app, when the app changes', () => {
    assert.deepEqual(
      packagesOf(of('apps/frontend/src/demo/main.ts')),
      named('e2e', 'frontend', 'site'),
    );
  });

  it('runs the readers of the stored board documents when one changes', () => {
    assert.deepEqual(
      packagesOf(of('apps/frontend-canvas/src/fixtures/stored-documents/001.json')),
      named('bff', 'e2e', 'frontend', 'frontend-canvas', 'realtime', 'site'),
    );
  });

  it('builds the site when a file is gone: the docs may link to it', () => {
    const selection = select([{ path: 'infra/kind/deploy.sh', deleted: true }], workspace);

    assert.deepEqual(packagesOf(selection), named('site'));
  });

  for (const path of [
    'pnpm-lock.yaml',
    'package.json',
    'pnpm-workspace.yaml',
    '.oxlintrc.json',
    '.editorconfig',
    'docker-compose.yml',
    '.github/workflows/ci.yml',
    '.agents/config.json',
    'scripts/check-changed.mjs',
    'scripts/check-changed-rules.mjs',
    '.github/scripts/check-changed.test.mjs',
    'apps/unknown-app/src/main.ts',
    'tools/thing.py',
  ]) {
    it(`runs everything for ${path}`, () => {
      const selection = of('apps/frontend/src/main.ts', path);

      assert.ok(selection.everything?.includes(path));
      assert.equal(selection.dotnet, true);
      assert.deepEqual(selection.packages, all);
    });
  }

  it('runs everything without a base and without a changed file', () => {
    for (const changes of [undefined, []]) {
      const selection = select(changes, workspace);

      assert.ok(selection.everything);
      assert.equal(selection.dotnet, true);
      assert.deepEqual(selection.packages, all);
    }
  });

  it('names what it leaves out and why', () => {
    const { leftOut } = of('apps/frontend/src/main.ts');

    assert.deepEqual(
      leftOut.map(({ name }) => name).toSorted(),
      [
        ...all.filter(
          (name) => !['@elysion/e2e', '@elysion/frontend', '@elysion/site'].includes(name),
        ),
        '.NET',
      ].toSorted(),
    );
    assert.ok(leftOut.every(({ reason }) => reason.startsWith('nothing changed in ')));
  });

  it('turns a selection into the pnpm runs, the libraries first', () => {
    const names = (selection) => steps(selection).map((step) => step.name);

    assert.deepEqual(names(of('README.md')), ['format', 'repository tests']);
    assert.deepEqual(names(of('apps/bff/src/main.ts')), [
      'format',
      'repository tests',
      'libraries',
      'lint',
      'test',
      'build',
    ]);
    assert.deepEqual(names(of('apps/business-backend/src/Program.cs')), [
      'format',
      'repository tests',
      'lint:dotnet',
      'test:dotnet',
      'build:dotnet',
    ]);
  });
});

describe('the gate pnpm check:changed', () => {
  const temp = mkdtempSync(join(tmpdir(), 'elysion-gate-'));
  after(() => rmSync(temp, { recursive: true, force: true }));

  // Without what a surrounding git hook or delivery loop sets.
  const env = Object.fromEntries(
    Object.entries(process.env).filter(([key]) => !/^(GIT_|DELIVER_BASE$)/.test(key)),
  );

  /** A repository with two packages and a `pnpm` that records its arguments, and fails for `FAIL_ON`. */
  function repository(name) {
    const dir = join(temp, name);
    const repo = join(dir, 'repo');
    const log = join(dir, 'pnpm.log');
    const write = (path, content) => {
      mkdirSync(dirname(join(repo, path)), { recursive: true });
      writeFileSync(join(repo, path), content);
    };
    const git = (...args) =>
      execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', ...args], {
        cwd: repo,
        env,
      });
    write('pnpm-workspace.yaml', "packages:\n  - 'apps/*'\n");
    for (const app of ['one', 'two']) {
      write(`apps/${app}/package.json`, JSON.stringify({ name: app }));
      write(`apps/${app}/a.ts`, 'export {};\n');
    }
    git('init', '-q', '-b', 'main');
    git('add', '-A');
    git('commit', '-qm', 'base');
    mkdirSync(join(dir, 'bin'));
    writeFileSync(
      join(dir, 'bin/pnpm'),
      '#!/bin/sh\necho "$*" >> "$PNPM_LOG"\ncase "$*" in *"${FAIL_ON:-never}"*) echo boom; exit 1;; esac\n',
    );
    chmodSync(join(dir, 'bin/pnpm'), 0o755);
    const gate = (args = ['--base=main'], extra = {}) => {
      writeFileSync(log, '');
      const result = spawnSync(
        process.execPath,
        [join(root, 'scripts/check-changed.mjs'), ...args],
        {
          cwd: repo,
          encoding: 'utf8',
          env: {
            ...env,
            PATH: `${join(dir, 'bin')}${delimiter}${env.PATH}`,
            PNPM_LOG: log,
            ...extra,
          },
        },
      );
      return { status: result.status, out: result.stdout, ran: readFileSync(log, 'utf8') };
    };
    return { write, git, gate };
  }

  const posixOnly = { skip: process.platform === 'win32' };

  it('runs the changed package, committed or not, and says what it leaves out', posixOnly, () => {
    const { write, gate } = repository('changed');
    write('apps/one/new.ts', 'export {};\n');

    const { status, out, ran } = gate();

    assert.equal(status, 0, out);
    assert.match(ran, /^run format:check$/m);
    assert.match(ran, /--filter one --if-present run test$/m);
    assert.doesNotMatch(ran, /--filter two|dotnet/);
    assert.match(out, /left out: two \(nothing changed in apps\/two/);
    assert.match(out, /left out: \.NET/);
  });

  it('counts both sides of a rename', posixOnly, () => {
    const { git, gate } = repository('renamed');
    git('mv', 'apps/one/a.ts', 'apps/two/b.ts');
    git('commit', '-qm', 'move');

    const { ran } = gate(['--base=main~1']);

    assert.match(ran, /--filter one --filter two --if-present run lint$/m);
  });

  it('builds the site for a deleted file, as git reports it', posixOnly, () => {
    const { write, git, gate } = repository('deleted');
    write('apps/site/package.json', JSON.stringify({ name: '@elysion/site' }));
    write('infra/gone.sh', 'true\n');
    git('add', '-A');
    git('commit', '-qm', 'site');
    git('rm', '-q', 'infra/gone.sh');

    const { ran } = gate(['--base=HEAD']);

    assert.match(ran, /--filter @elysion\/site --if-present run build$/m);
    assert.doesNotMatch(ran, /--filter one/);
  });

  it('compares with DELIVER_BASE, else with main, and takes no unknown argument', posixOnly, () => {
    const { write, git, gate } = repository('default-base');
    git('switch', '-qc', 'work');
    write('apps/one/a.ts', 'export const a = 1;\n');
    git('commit', '-qam', 'change');

    assert.match(gate([]).out, /1 changed file\(s\) against main$/m);
    assert.match(
      gate(['--no-cache'], { DELIVER_BASE: 'work' }).out,
      /0 changed file\(s\) against work$/m,
    );
    const unknown = gate(['--bsae=main']);
    assert.equal(unknown.status, 2);
    assert.equal(unknown.ran, '');
  });

  it('runs everything when the base is missing', posixOnly, () => {
    const { gate } = repository('no-base');

    const { status, out, ran } = gate(['--base=origin/nowhere']);

    assert.equal(status, 0, out);
    assert.match(out, /runs everything: no base/);
    assert.match(ran, /--filter one --filter two --if-present run build$/m);
    assert.match(ran, /^run test:dotnet$/m);
  });

  it('prints a failed step in full, runs the others and does not cache it', posixOnly, () => {
    const { write, gate } = repository('failing');
    write('apps/one/a.ts', 'export const a = 1;\n');

    for (let run = 0; run < 2; run++) {
      const { status, out, ran } = gate(['--base=main'], { FAIL_ON: 'run lint' });

      assert.equal(status, 1);
      assert.match(out, /check:changed lint: FAILED \(exit 1\) ===\nboom/);
      assert.match(out, /check:changed failed: lint$/m);
      assert.match(ran, /run build$/m);
    }
  });

  it('keeps a pass until a file changes or --no-cache asks', posixOnly, () => {
    const { write, gate } = repository('cached');
    write('apps/one/a.ts', 'export const a = 1;\n');
    gate();

    const again = gate();
    assert.match(again.out, /ok \(cached pass\)/);
    assert.equal(again.ran, '');

    assert.notEqual(gate(['--base=main', '--no-cache']).ran, '');

    write('apps/one/a.ts', 'export const a = 2;\n');
    assert.notEqual(gate().ran, '');
  });

  it('runs the checks of .agents/config.json', posixOnly, () => {
    const { write, gate } = repository('checks');
    write('.agents/config.json', JSON.stringify({ checks: [{ name: 'own', command: 'exit 1' }] }));

    const { status, out } = gate();

    assert.equal(status, 1);
    assert.match(out, /check:changed failed: check own$/m);
  });
});
