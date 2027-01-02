// What a changed file reaches (#1124): the path rules of `pnpm check:changed`, as pure functions, for the gate and for any
// other consumer (the CI side is #1051). Only a path named here is narrowed: an unknown one runs everything.
// Tested by .github/scripts/check-changed.test.mjs.
import { posix } from 'node:path';

const FRONTEND = '@elysion/frontend';
const SITE = '@elysion/site';

/** Files a package reads from outside its own folder that its package.json does not declare. */
const READ_BY = [
  // `prebuild` of the frontend builds the canvas element and copies it into the app.
  { path: /^apps\/frontend-canvas\//, packages: [FRONTEND] },
  // The demo of the frontend takes the scenes of the built-in templates, and its tests read them (#1350).
  {
    path: /^apps\/business-backend\/src\/Elysion\.BusinessBackend\.Api\/Templates\//,
    packages: [FRONTEND],
  },
  // A test of the realtime service writes every template to a board (#1386).
  {
    path: /^apps\/business-backend\/src\/Elysion\.BusinessBackend\.Api\/Templates\//,
    packages: ['@elysion/realtime'],
  },
  // The realtime service's and the BFF's tests read the stored board documents (#1226).
  {
    path: /^apps\/frontend-canvas\/src\/fixtures\/stored-documents\//,
    packages: ['@elysion/realtime', '@elysion/bff'],
  },
  // The browser tests of the demo run the built demo (#1356): the frontend, the canvas, the tokens and the templates.
  {
    path: /^(apps\/frontend(-canvas)?|packages\/design-tokens)\/|^apps\/business-backend\/src\/Elysion\.BusinessBackend\.Api\/Templates\//,
    packages: ['@elysion/e2e'],
  },
  // The tests of board-fields read every workshop template (#1387).
  {
    path: /^apps\/business-backend\/src\/Elysion\.BusinessBackend\.Api\/Templates\/workshops\//,
    packages: ['@elysion/board-fields'],
  },
  // The packed MCP server has the licenses of the repository, and its test looks for them (#1391).
  { path: /^LICENSE-(APACHE|MIT)$/, packages: ['@elysion/mcp-server'] },
  // apps/frontend/proxy.conf.mjs and apps/e2e/tests/stack.ts import the dev stack's settings.
  { path: /^scripts\/dev-stack-config\.(mjs|d\.mts)$/, packages: [FRONTEND, '@elysion/e2e'] },
  // The site shows the docs in place and copies the icon; the BFF's tests compare the committed OpenAPI document.
  { path: /^docs\//, packages: [SITE] },
  // The site builds the demo of the app and copies its icon.
  { path: /^apps\/frontend\//, packages: [SITE] },
  { path: /^docs\/api\/openapi\.v1\.json$/, packages: ['@elysion/bff'] },
];

/** The root `package.json`, lockfile and configuration files, the workflows and the selection itself. */
const EVERYTHING = [
  { path: /^pnpm-lock\.yaml$/, reason: 'the lockfile changed' },
  { path: /^\.github\/workflows\//, reason: 'a workflow changed' },
  {
    path: /^(scripts\/check-changed[^/]*|\.github\/scripts\/check-changed[^/]*|\.agents\/config\.json)$/,
    reason: 'the selection of the gate changed',
  },
];

/** Documentation inside an app or package: no build or test reads it. */
const APP_DOCS = /^(apps|packages)\/[^/]+\/(AGENTS|README)\.md$/;

/** Paths that only the repository-wide steps (format check, `test:repo`) read. */
const REPOSITORY_ONLY = [
  /^docs\//,
  /^[^/]+\.md$/,
  /^LICENSE-[^/]+$/,
  /^infra\//,
  /^scripts\//,
  /^\.github\/(scripts|ISSUE_TEMPLATE)\//,
  /^\.github\/renovate\.json5$/,
  /^\.(agents|claude)\//,
];

/**
 * What one changed path reaches.
 * @param {string} path relative to the repository root, with `/`
 * @param {{ name: string, dir: string }[]} workspace
 * @returns {{ everything?: string, dotnet?: boolean, packages: string[] }} `everything` is the reason to run all
 */
export function classify(path, workspace) {
  const full = EVERYTHING.find((rule) => rule.path.test(path));
  if (full) return { everything: `${full.reason} (${path})`, packages: [] };
  if (APP_DOCS.test(path)) return { packages: [] };

  const names = new Set(workspace.map((pkg) => pkg.name));
  const extra = READ_BY.filter((rule) => rule.path.test(path))
    .flatMap((rule) => rule.packages)
    .filter((name) => names.has(name));
  const owner = workspace.find((pkg) => path.startsWith(`${pkg.dir}/`));
  if (owner) return { packages: [owner.name, ...extra] };
  if (path.startsWith('apps/business-backend/')) return { dotnet: true, packages: extra };
  if (extra.length > 0 || REPOSITORY_ONLY.some((rule) => rule.test(path))) {
    return { packages: extra };
  }
  const root = posix.dirname(path) === '.';
  return {
    everything: `${root ? 'root configuration changed' : 'no rule for this path'} (${path})`,
    packages: [],
  };
}

/** `name` and every package that depends on it, directly or through others. */
function withDependents(names, workspace) {
  const reached = new Set(names);
  for (let size = -1; size !== reached.size;) {
    size = reached.size;
    for (const pkg of workspace) {
      if (pkg.dependencies.some((dependency) => reached.has(dependency))) reached.add(pkg.name);
    }
  }
  return reached;
}

/** The workspace packages under `packages/` that the selected ones need built, themselves included. */
function librariesOf(selected, workspace) {
  const byName = new Map(workspace.map((pkg) => [pkg.name, pkg]));
  const needed = new Set();
  const visit = (name) => {
    const pkg = byName.get(name);
    if (!pkg || needed.has(name)) return;
    needed.add(name);
    pkg.dependencies.forEach(visit);
  };
  selected.forEach(visit);
  return [...needed].filter((name) => byName.get(name).dir.startsWith('packages/'));
}

/**
 * The selection for a change.
 * @param {{ path: string, deleted?: boolean }[] | undefined} changes `undefined`: the change is unknown (no base)
 * @param {{ name: string, dir: string, dependencies: string[] }[]} workspace
 * @returns {{ everything: string | undefined, dotnet: boolean, packages: string[], libraries: string[],
 *   leftOut: { name: string, reason: string }[] }}
 */
export function select(changes, workspace) {
  let everything;
  let dotnet = false;
  const hit = new Set();
  if (changes === undefined) everything = 'no base to compare with';
  else if (changes.length === 0) everything = 'no changed file found';
  for (const { path, deleted } of changes ?? []) {
    const reach = classify(path, workspace);
    everything ??= reach.everything;
    dotnet ||= reach.dotnet === true;
    reach.packages.forEach((name) => hit.add(name));
    // A link of the docs to a file that is gone fails the site's build.
    if (deleted && workspace.some((pkg) => pkg.name === SITE)) hit.add(SITE);
  }

  // The undeclared readers of a dependent count too (a library of the canvas reaches the frontend).
  let reached = withDependents(hit, workspace);
  for (const pkg of workspace.filter((candidate) => reached.has(candidate.name))) {
    for (const rule of READ_BY) {
      if (rule.path.test(`${pkg.dir}/`)) rule.packages.forEach((name) => reached.add(name));
    }
  }
  reached = withDependents(reached, workspace);

  const packages = workspace
    .map((pkg) => pkg.name)
    .filter((name) => everything !== undefined || reached.has(name));
  const leftOut = workspace
    .filter((pkg) => !packages.includes(pkg.name))
    .map((pkg) => ({
      name: pkg.name,
      reason: `nothing changed in ${pkg.dir} or in what it reads`,
    }));
  if (everything === undefined && !dotnet) {
    leftOut.push({ name: '.NET', reason: 'nothing changed in apps/business-backend' });
  }
  return {
    everything,
    dotnet: dotnet || everything !== undefined,
    packages,
    libraries: librariesOf(packages, workspace),
    leftOut,
  };
}
