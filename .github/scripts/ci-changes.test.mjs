// Which jobs of ci.yml (#1051) and container.yml (#1167) a pull request runs. The file lists are those of real pull requests.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { chmodSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { delimiter, join } from 'node:path';
import { after, describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';
import { parse } from 'yaml';
import { classify, NODE_IMAGES } from './ci-changes.mjs';

const PULL_REQUESTS = {
  1041: ['.github/workflows/issues.yml'],
  1034: [
    'apps/business-backend/AGENTS.md',
    'apps/e2e/AGENTS.md',
    'apps/frontend-canvas/AGENTS.md',
    'docs/specs/business-backend.md',
    'docs/specs/frontend.md',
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

const IMAGES = ['frontend', 'bff', 'realtime', 'business-backend'];
const NODE = ['frontend', 'bff', 'realtime'];
const MIGRATION =
  'apps/business-backend/src/Elysion.BusinessBackend.Api/Data/Migrations/20261227000000_AddX.cs';

const jobsFor = (files, options) => {
  const { code, dotnet, images } = classify(files, options);
  return { code, dotnet, images };
};
const NONE = { code: false, dotnet: false, images: [] };
const ALL = { code: true, dotnet: true, images: IMAGES };

/** What container.yml runs; every spec exists unless `options` says otherwise. */
const stackFor = (files, options) => {
  const { stack, kind, browser } = classify(files, { exists: () => true, ...options });
  return { stack, kind, browser };
};
const NO_STACK = { stack: false, kind: false, browser: '' };
const WHOLE_STACK = { stack: true, kind: true, browser: '' };

describe('classify', () => {
  it('runs no build, coverage or scan for docs and config only', () => {
    for (const pr of [1041, 1034, 1045]) {
      assert.deepEqual(jobsFor(PULL_REQUESTS[pr]), NONE, `#${pr}`);
    }
    for (const file of ['.agents/config.json', '.github/ISSUE_TEMPLATE/bug.yml', 'README.md']) {
      assert.deepEqual(jobsFor([file]), NONE, file);
    }
  });

  it('runs the code jobs, not .NET or a scan, for a frontend change', () => {
    assert.deepEqual(jobsFor(PULL_REQUESTS[1025]), { code: true, dotnet: false, images: [] });
  });

  it('runs the .NET jobs for the backend and a Directory.* file', () => {
    assert.deepEqual(jobsFor(PULL_REQUESTS[1038]), { ...ALL, images: ['business-backend'] });
    assert.equal(classify(['Directory.Build.props']).dotnet, true);
  });

  it('runs the .NET suite for the root files that dotnet reads, not for those of another app', () => {
    for (const file of ['.editorconfig', 'global.json', 'NuGet.config', 'nuget.config']) {
      assert.equal(classify([file]).dotnet, true, file);
    }
    assert.equal(classify(['apps/frontend/.editorconfig']).dotnet, false);
  });

  it('counts the dotfiles of an app or a package', () => {
    assert.equal(classify(['apps/business-backend/.editorconfig']).dotnet, true);
    assert.deepEqual(classify(['apps/business-backend/.dockerignore']).images, [
      'business-backend',
    ]);
    assert.equal(classify(['packages/shared-types/.gitignore']).code, true);
  });

  it('runs everything for ci.yml and the classifier itself, and no .NET scan for the lockfile', () => {
    for (const file of ['.github/workflows/ci.yml', '.github/scripts/ci-changes.mjs']) {
      assert.deepEqual(jobsFor(['README.md', file]), ALL, file);
    }
    assert.deepEqual(jobsFor(['README.md', 'pnpm-lock.yaml']), { ...ALL, images: NODE });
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

  it('scans only the images whose Dockerfile or dependencies changed', () => {
    const scans = {
      'apps/realtime/Dockerfile': ['realtime'],
      'apps/business-backend/Dockerfile': ['business-backend'],
      'apps/business-backend/src/Elysion.BusinessBackend.Api/Elysion.BusinessBackend.Api.csproj': [
        'business-backend',
      ],
      'apps/frontend-canvas/package.json': ['frontend'],
      'packages/shared-types/package.json': ['bff', 'realtime'],
      'pnpm-workspace.yaml': NODE,
      'package.json': NODE,
      '.trivyignore': IMAGES,
      'infra/backup/Dockerfile': [],
      'apps/load/package.json': [],
      'packages/shared-types/src/index.ts': [],
      [MIGRATION]: [],
    };
    for (const [file, images] of Object.entries(scans)) {
      assert.deepEqual(classify([file]).images, images, file);
    }
  });

  it('knows the folders that the Dockerfile of each Node image copies', () => {
    for (const [name, folders] of Object.entries(NODE_IMAGES)) {
      const dockerfile = readFileSync(
        new URL(`../../apps/${name}/Dockerfile`, import.meta.url),
        'utf8',
      );
      const copied = [...dockerfile.matchAll(/^COPY ((?:apps|packages)\/[\w-]+) /gm)];
      assert.deepEqual(copied.map(([, folder]) => folder).toSorted(), folders.toSorted(), name);
    }
  });

  it('builds no image and starts no stack for the source of an app', () => {
    for (const files of [
      PULL_REQUESTS[1025],
      PULL_REQUESTS[1034],
      ['apps/frontend-canvas/src/canvas.tsx', 'packages/design-tokens/src/tokens.css'],
      ['apps/bff/src/main.ts', 'packages/shared-types/src/index.ts'],
      ['apps/realtime/src/yjs/protocol.ts'],
      ['apps/business-backend/src/Elysion.BusinessBackend.Api/Program.cs'],
      ['infra/keycloak/README.md', 'docs/roadmap.md', 'infra/observability/alerts.yml'],
    ]) {
      assert.deepEqual(stackFor(files), NO_STACK, files[0]);
      assert.deepEqual(classify(files).images, [], files[0]);
    }
  });

  it('runs the whole stack for what the images and the stack are made of', () => {
    for (const file of [
      'apps/bff/Dockerfile',
      'apps/frontend/nginx.conf',
      'apps/frontend/security-headers.sh',
      'apps/business-backend/Directory.Packages.props',
      MIGRATION,
      'pnpm-lock.yaml',
      'pnpm-workspace.yaml',
      'package.json',
      'docker-compose.yml',
      'docker-compose.dev.yml',
      '.env.example',
      'infra/backup/Dockerfile',
      'infra/traefik/traefik.yml',
      'infra/keycloak/realm-elysion.json',
      'scripts/restore.sh',
      'scripts/backup-rehearsal.sh',
      'scripts/demo-smoke.sh',
      'scripts/upgrade-rehearsal.sh',
      'scripts/side-by-side.sh',
      'apps/e2e/playwright.update.config.ts',
      'apps/e2e/update/open-tab.spec.ts',
      'scripts/side-by-side.mjs',
      'docker-compose.versions.yml',
      'scripts/release-versions.mjs',
      'scripts/dev-stack-config.mjs',
      'scripts/fill-stack.mjs',
      'scripts/stack-client.mjs',
      'scripts/board-content.mjs',
      '.github/workflows/container.yml',
    ]) {
      // Its jobs run every browser test, so the changed one is not named.
      const files = ['apps/bff/src/main.ts', 'apps/e2e/tests/io.spec.ts', file];
      assert.deepEqual(stackFor(files), WHOLE_STACK, file);
    }
  });

  it('runs only the kind job for the chart and the kind setup', () => {
    for (const file of ['infra/helm/elysion/templates/bff.yaml', 'infra/kind/deploy.sh']) {
      assert.deepEqual(stackFor([file]), { ...NO_STACK, kind: true }, file);
    }
    assert.deepEqual(stackFor(['infra/helm/elysion/README.md']), NO_STACK);
  });

  it('runs the changed browser tests, and all of them when they share what changed', () => {
    const browser = (files, options) => stackFor(files, options).browser;
    const ui = 'apps/frontend/src/app/app.ts';
    assert.equal(
      browser([
        ui,
        'apps/e2e/tests/io.spec.ts',
        'apps/e2e/tests/visual.spec.ts-snapshots/a.png',
        'apps/e2e/tests/visual.spec.ts',
      ]),
      'tests/io.spec.ts tests/visual.spec.ts',
    );
    for (const file of [
      'tests/helpers.ts',
      'fixtures/sample.excalidraw',
      'playwright.config.ts',
      'tests/$(id).spec.ts',
    ]) {
      assert.equal(browser(['apps/e2e/tests/io.spec.ts', `apps/e2e/${file}`]), 'all', file);
    }
    for (const file of ['mcp-server/src/main.ts', 'board-fields/src/plan-fill.ts']) {
      assert.equal(browser([`packages/${file}`]), 'tests/mcp-server.spec.ts', file);
    }
    assert.equal(browser(['apps/e2e/AGENTS.md']), '');
    assert.equal(browser(['apps/e2e/tests/gone.spec.ts'], { exists: () => false }), '');
  });

  it('runs the whole stack for every pull request into main', () => {
    assert.deepEqual(stackFor(['README.md'], { base: 'main' }), WHOLE_STACK);
    assert.deepEqual(stackFor(['README.md'], { base: 'release/next' }), NO_STACK);
  });

  it('runs everything when the list is empty, cut off, or the event is no pull request', () => {
    assert.deepEqual(jobsFor([]), ALL);
    assert.deepEqual(stackFor([]), WHOLE_STACK);
    assert.deepEqual(jobsFor(Array(3000).fill('README.md')), ALL);
    for (const event of ['push', 'workflow_dispatch']) {
      assert.deepEqual(jobsFor(['README.md'], { event }), ALL, event);
      assert.deepEqual(stackFor(['README.md'], { event }), WHOLE_STACK, event);
    }
  });

  it('runs the browser tests of the demo for what the demo is built of, and for these tests', () => {
    for (const file of [
      'apps/frontend/src/demo/main.ts',
      'apps/frontend-canvas/src/CanvasApp.tsx',
      'packages/design-tokens/src/tokens.css',
      'apps/business-backend/src/Elysion.BusinessBackend.Api/Templates/welcome.excalidraw',
      'pnpm-lock.yaml',
      'apps/e2e/demo/boards.spec.ts',
      'apps/e2e/playwright.demo.config.ts',
      'apps/e2e/package.json',
      'apps/e2e/tests/png.ts',
      '.github/workflows/ci.yml',
    ]) {
      assert.equal(classify([file]).demo, true, file);
    }
    for (const file of [
      'apps/frontend/AGENTS.md',
      'apps/bff/src/main.ts',
      'apps/business-backend/src/Elysion.BusinessBackend.Api/Program.cs',
      'apps/e2e/tests/io.spec.ts',
    ]) {
      assert.equal(classify([file]).demo, false, file);
    }
    assert.equal(classify(['README.md'], { base: 'main' }).demo, true);
    assert.equal(classify([]).demo, true);
  });

  it('counts no test of the demo as a browser test of the stack', () => {
    const { browser } = classify(
      ['apps/e2e/demo/fixtures.ts', 'apps/e2e/playwright.demo.config.ts'],
      { exists: () => true },
    );
    assert.equal(browser, '');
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
  const step = (gh, { event = 'pull_request', base = 'release/next' } = {}) => {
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
        BASE: base,
        RUNNER_TEMP: temp,
        GITHUB_OUTPUT: output,
      },
    });
    return readFileSync(output, 'utf8');
  };
  const all =
    'code=true\ndotnet=true\nimages=["frontend","bff","realtime","business-backend"]\nworkflows=all\n' +
    'stack=true\nkind=true\nbrowser=\ndemo=true\n';

  it('classifies the listed files', () => {
    assert.equal(
      step('echo README.md'),
      'code=false\ndotnet=false\nimages=[]\nworkflows=\nstack=false\nkind=false\nbrowser=\ndemo=false\n',
    );
  });

  it('runs everything when the listing is empty or fails, also after a first page, and on a push', () => {
    assert.equal(step('exit 0'), all);
    assert.equal(step('echo README.md; exit 1'), all);
    assert.equal(step('echo README.md', { event: 'push', base: '' }), all);
  });

  it('runs every job and scans all four images for a pull request into main', () => {
    const { env } = jobs.changes.steps.find(({ id }) => id === 'filter');
    assert.equal(env.BASE, '${{ github.base_ref }}');
    assert.equal(step('echo README.md', { base: 'main' }), all);
  });

  it('skips a job only on the output of changes that is for it', () => {
    const conditions = {
      verify: "code != 'false'",
      e2e: "code != 'false'",
      'dotnet-coverage': "dotnet != 'false'",
      demo: "demo != 'false'",
      scan: "images != '[]'",
    };
    for (const [id, condition] of Object.entries(conditions)) {
      assert.equal(jobs[id].needs, 'changes', id);
      assert.equal(jobs[id].if, `needs.changes.outputs.${condition}`, id);
    }
    assert.equal(jobs.checks.if, undefined);
    assert.equal(jobs.audit.if, undefined);
  });

  it('scans the images that changes names, and all four without its output', () => {
    assert.equal(
      jobs.scan.strategy.matrix.image,
      `\${{ fromJSON(needs.changes.outputs.images || '${JSON.stringify(IMAGES)}') }}`,
    );
  });

  /** The commands of `command`, each `pnpm <script>` of the root package.json replaced by what it runs. */
  const { scripts } = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));
  const commands = (command) =>
    command.split(/&&|\n/).flatMap((part) => {
      const script = scripts[/^pnpm (?:run )?([\w:-]+)$/.exec(part.trim())?.[1]];
      return script ? commands(script) : [part.trim()];
    });
  const commandsOf = (job) => (job.steps ?? []).flatMap(({ run }) => commands(run ?? ''));
  const DOTNET_SUITE = /\bdotnet test\b|run-dotnet\.mjs test\b/;

  it('runs the .NET suite in exactly one job', () => {
    const running = Object.keys(jobs).filter((id) =>
      commandsOf(jobs[id]).some((command) => DOTNET_SUITE.test(command)),
    );
    assert.deepEqual(running, ['dotnet-coverage']);
  });

  it('keeps every other test, the lint and the build in verify, and everything in pnpm test', () => {
    const verify = commandsOf(jobs.verify);
    for (const script of ['test:repo', 'lint:dotnet', 'build:dotnet']) {
      assert.ok(verify.includes(scripts[script]), script);
    }
    assert.ok(verify.includes('pnpm -r --if-present run test'));
    const local = commands('pnpm test');
    assert.ok(local.some((command) => DOTNET_SUITE.test(command)));
    assert.ok(local.includes(scripts['test:repo']));
    assert.ok(local.includes('pnpm -r --if-present run test'));
  });

  it('uploads the coverage of a red .NET run, and lets that run fail the job', () => {
    const job = jobs['dotnet-coverage'];
    const upload = job.steps.find(({ uses }) => uses?.startsWith('actions/upload-artifact@'));
    assert.equal(upload.if, '${{ !cancelled() }}');
    assert.ok([job, ...job.steps].every((part) => part['continue-on-error'] === undefined));
    assert.ok(jobs.ci.needs.includes('dotnet-coverage'));
  });

  it('releases only after changes and every check, so a skipped one stops the release', () => {
    // And after all browser tests, which run before a release only (#1185).
    assert.deepEqual(jobs.version.needs, [...jobs.ci.needs, 'browsers']);
    assert.doesNotMatch(jobs.version.if, /always\(\)|cancelled\(\)|failure\(\)/);
  });
});
