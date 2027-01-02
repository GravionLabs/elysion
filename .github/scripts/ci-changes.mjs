// Which jobs of ci.yml (#1051) and container.yml (#1167) a change needs. The job `changes` of each workflow pipes the pull
// request's files in, one path per line (the old name of a rename too), and appends the output to $GITHUB_OUTPUT. The source
// of an app builds no image: every job of both workflows runs for the release pull request, after every merge into
// `release/next`. An unknown change (another event, an empty, failed or cut-off file list) runs everything.
import { existsSync, readFileSync } from 'node:fs';
import { basename, matchesGlob } from 'node:path';
import { pathToFileURL } from 'node:url';

// The files that no job behind `code`, `dotnet` or `images` reads.
const DOCS_AND_CONFIG = [
  '**/*.md',
  'docs/**',
  '.agents/**',
  '.github/renovate.json5',
  '.github/ISSUE_TEMPLATE/**',
  '.github/workflows/{issues,renovate,renovate-config,pages,release-branch,pr-checks,load,codeql}.yml',
];
// Below docs/, but read by a test of the BFF (apps/bff/src/public-api/openapi.spec.ts).
const CODE_IN_DOCS = ['docs/api/openapi.v1.json'];
// A change of these can change what any job of ci.yml does.
const RUN_ALL = ['.github/workflows/ci.yml', '.github/scripts/ci-changes.mjs'];
const LOCKFILE = 'pnpm-lock.yaml';
// Outside the backend, but read when its tests are built and run: `dotnet` and MSBuild look for them in the folders above
// (apps/business-backend/.editorconfig has `root = false`). No test reads another file outside apps/business-backend/.
const DOTNET_ROOT_FILES = ['.editorconfig', 'global.json', '[Nn]u[Gg]et.config'];
const matches = (file, patterns) => patterns.some((pattern) => matchesGlob(file, pattern));
// Directories are matched by prefix: the `**` of matchesGlob does not match a name that starts with a dot.
const isDotnet = (file) =>
  file.startsWith('apps/business-backend/') ||
  basename(file).startsWith('Directory.') ||
  matches(file, DOTNET_ROOT_FILES);

// What an image is made of besides the source of its app: the Dockerfile (it pins the base images), what shapes the build
// context, and the dependencies.
const NODE_IMAGE_FILES = [LOCKFILE, 'package.json', 'pnpm-workspace.yaml', '.dockerignore'];
/** The images of the Node apps, each with the folders its Dockerfile copies. */
export const NODE_IMAGES = {
  frontend: ['apps/frontend', 'apps/frontend-canvas', 'packages/design-tokens'],
  bff: ['apps/bff', 'packages/shared-types', 'packages/node-logging'],
  realtime: ['apps/realtime', 'packages/shared-types', 'packages/node-logging'],
};
const BACKEND_IMAGE_FILES = [
  'apps/business-backend/{Dockerfile,.dockerignore,global.json,[Nn]u[Gg]et.config,*.slnx,Directory.*}',
  'apps/business-backend/src/**/{*.csproj,Directory.*}',
];
const IMAGES = [...Object.keys(NODE_IMAGES), 'business-backend'];

/** Whether `file` is one of those the image `name` is made of, besides the source of its app. */
const shapesImage = (file, name) =>
  name in NODE_IMAGES
    ? NODE_IMAGE_FILES.includes(file) ||
      file === `apps/${name}/Dockerfile` ||
      NODE_IMAGES[name].some((folder) => file === `${folder}/package.json`)
    : matches(file, BACKEND_IMAGE_FILES);

// What the stack is made of besides the images, and what its jobs run.
const STACK_FILES = [
  'apps/frontend/{nginx.conf,security-headers.sh}',
  'apps/business-backend/src/**/Migrations/**',
  'docker-compose*.yml',
  '.env.example',
  'scripts/{restore,backup-rehearsal,demo-smoke,side-by-side,upgrade-rehearsal}.sh',
  'scripts/{board-content,dev-stack-config,fill-stack,release-versions,side-by-side,stack-client}.mjs',
  '.github/workflows/container.yml',
  // The browser test of the job `side-by-side`, which no run of the other browser tests includes.
  'apps/e2e/playwright.update.config.ts',
  'apps/e2e/update/**',
];
const STACK_FOLDERS = ['infra/backup/', 'infra/traefik/', 'infra/keycloak/'];
// Only the job `kind` reads these.
const KIND_FOLDERS = ['infra/helm/', 'infra/kind/'];
const isIn = (file, folders) => folders.some((folder) => file.startsWith(folder));
const isStack = (file) =>
  matches(file, STACK_FILES) ||
  isIn(file, STACK_FOLDERS) ||
  IMAGES.some((name) => shapesImage(file, name));

const E2E = 'apps/e2e/';
/** The browser test that starts the MCP server, and the packages that this program is made of (#1389). */
const MCP_TEST = 'tests/mcp-server.spec.ts';
const MCP_PACKAGES = ['packages/mcp-server/', 'packages/board-fields/'];

// What the built demo and its browser tests (the job `demo` of ci.yml) are made of.
const DEMO_FOLDERS = [
  'apps/frontend/',
  'apps/frontend-canvas/',
  'packages/design-tokens/',
  'apps/business-backend/src/Elysion.BusinessBackend.Api/Templates/',
];
const DEMO_TESTS = [
  'apps/e2e/demo/**',
  'apps/e2e/{playwright.demo.config.ts,package.json,tsconfig.json}',
];
// `png.ts` is what the demo tests take from those of the stack.
const DEMO_FILES = [LOCKFILE, 'apps/e2e/tests/png.ts', ...DEMO_TESTS];
const isDemo = (file) => isIn(file, DEMO_FOLDERS) || matches(file, DEMO_FILES);

/**
 * The browser tests to run in Chromium: the changed specs and the one of a changed MCP server, separated by a space, `all`
 * when something they share changed, or nothing.
 */
function browserTests(files, exists) {
  const specs = new Set();
  for (const file of files) {
    if (isIn(file, MCP_PACKAGES) && exists(E2E + MCP_TEST)) specs.add(MCP_TEST);
    // The tests of the built demo are no tests of the stack.
    if (!file.startsWith(E2E) || file.startsWith(`${E2E}demo/`)) continue;
    if (file === `${E2E}playwright.demo.config.ts`) continue;
    const spec = /^(tests\/[\w.-]+\.spec\.ts)(-snapshots\/.+)?$/.exec(file.slice(E2E.length))?.[1];
    if (!spec) return 'all';
    // A deleted spec has nothing to run.
    if (exists(E2E + spec)) specs.add(spec);
  }
  return [...specs].join(' ');
}

// The API lists at most 3000 files of a pull request.
const LIMIT = 3000;

/**
 * `workflows` is what actionlint checks: the changed workflow files, or `all`. `images` are those to scan. `stack` runs every
 * job of container.yml, `kind` that job, `browser` the named browser tests, `demo` the browser tests of the built demo.
 * @param {string[]} files
 * @param {{ event?: string, base?: string, exists?: (path: string) => boolean }} [options] `base` is the branch a pull
 *   request goes into; both workflows pass it, because everything runs before a release
 */
export function classify(files, { event = 'pull_request', base, exists = existsSync } = {}) {
  if (event !== 'pull_request' || base === 'main' || files.length === 0 || files.length >= LIMIT) {
    return {
      code: true,
      dotnet: true,
      images: IMAGES,
      workflows: 'all',
      stack: true,
      kind: true,
      browser: '',
      demo: true,
    };
  }
  // The names go into a shell: only plain ones; any other makes actionlint check all.
  const changed = files.filter((file) => matchesGlob(file, '.github/workflows/*.{yml,yaml}'));
  const workflows = changed.every((file) => /^[\w./-]+$/.test(file)) ? changed.join(' ') : 'all';

  const relevant = files.filter(
    (file) => CODE_IN_DOCS.includes(file) || !matches(file, DOCS_AND_CONFIG),
  );
  const all = files.some((file) => RUN_ALL.includes(file));
  const lockfile = files.includes(LOCKFILE);
  const stack = relevant.some(isStack);
  return {
    code: relevant.length > 0,
    dotnet: all || lockfile || relevant.some(isDotnet),
    images: IMAGES.filter(
      (name) => all || relevant.some((file) => file === '.trivyignore' || shapesImage(file, name)),
    ),
    workflows,
    stack,
    kind: stack || relevant.some((file) => isIn(file, KIND_FOLDERS)),
    // The jobs of the whole stack run every browser test.
    browser: stack ? '' : browserTests(relevant, exists),
    demo: all || relevant.some(isDemo),
  };
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const files = readFileSync(0, 'utf8').split('\n').filter(Boolean);
  const outputs = classify(files, { event: process.env.EVENT, base: process.env.BASE });
  for (const [name, value] of Object.entries(outputs)) {
    console.log(`${name}=${Array.isArray(value) ? JSON.stringify(value) : value}`);
  }
}
