// The gate `pnpm check:changed` (#1124): the format check and the repository's scripts' tests, then lint, tests and build of
// what the change against the base reaches (scripts/check-changed-rules.mjs). CI and `pnpm format:check && pnpm lint &&
// pnpm test && pnpm build` still check everything. After the template of GravionLabs/skills for the gate.
//
// Usage: pnpm check:changed [--base=<ref>] [--no-cache]
// Base: --base, else $DELIVER_BASE, else `deliver.base` of .agents/config.json, else origin/release/next, else origin/HEAD,
// else main. Without one, everything runs. A failed step prints its output; the `checks` of .agents/config.json run too.
// A pass is cached under <git-common-dir>/check-changed/. GATE_MAX_WORKERS limits the packages run at once.
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { availableParallelism } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { parse } from 'yaml';
import { select } from './check-changed-rules.mjs';

const git = (...args) => {
  const r = spawnSync('git', args, { encoding: 'utf8', maxBuffer: 1 << 28 });
  return { ok: r.status === 0, out: r.stdout ?? '' };
};
const commit = (ref) => git('rev-parse', '--verify', '--quiet', `${ref}^{commit}`);
const config = () =>
  existsSync('.agents/config.json') ? JSON.parse(readFileSync('.agents/config.json', 'utf8')) : {};

/** The workspace packages of pnpm-workspace.yaml, each with the workspace packages it declares. */
export function readWorkspace(root) {
  const read = (path) => readFileSync(join(root, path), 'utf8');
  const dirs = parse(read('pnpm-workspace.yaml')).packages.flatMap((pattern) => {
    if (!pattern.endsWith('/*')) return [pattern];
    const parent = pattern.slice(0, -2);
    return readdirSync(join(root, parent)).map((entry) => `${parent}/${entry}`);
  });
  const manifests = dirs
    .filter((dir) => existsSync(join(root, dir, 'package.json')))
    .map((dir) => ({ dir, manifest: JSON.parse(read(`${dir}/package.json`)) }));
  const names = new Set(manifests.map(({ manifest }) => manifest.name));
  return manifests.map(({ dir, manifest }) => ({
    name: manifest.name,
    dir,
    dependencies: Object.keys({
      ...manifest.dependencies,
      ...manifest.devDependencies,
      ...manifest.optionalDependencies,
      ...manifest.peerDependencies,
    }).filter((name) => names.has(name)),
  }));
}

/** The ref to compare with, or undefined: then everything runs. */
function baseRef(flag) {
  // A bare branch name means the remote one: the local branch is missing or stale.
  const remoteFirst = (ref) => (commit(`refs/remotes/origin/${ref}`).ok ? `origin/${ref}` : ref);
  const named = flag ?? (process.env.DELIVER_BASE?.trim() || config().deliver?.base || undefined);
  if (named !== undefined) {
    const ref = flag === undefined ? remoteFirst(named) : named;
    return commit(ref).ok ? ref : undefined;
  }
  return [
    'origin/release/next',
    'origin/HEAD',
    'origin/main',
    'origin/master',
    'main',
    'master',
  ].find((ref) => commit(ref).ok);
}

/** Every file that differs from the merge base, committed or not, deleted ones and both names of a rename included. */
function changedFiles(base) {
  const mergeBase = git('merge-base', base, 'HEAD');
  if (!mergeBase.ok) return undefined;
  const from = mergeBase.out.trim();
  const diff = git('diff', '--name-status', '--no-renames', '-z', from);
  const untracked = git('ls-files', '--others', '--exclude-standard', '-z');
  if (!diff.ok || !untracked.ok) return undefined;
  const fields = diff.out.split('\0').filter(Boolean);
  const changes = [];
  for (let i = 0; i < fields.length; i += 2) {
    changes.push({ path: fields[i + 1], deleted: fields[i] === 'D' });
  }
  for (const path of untracked.out.split('\0').filter(Boolean)) {
    changes.push({ path, deleted: false });
  }
  return { mergeBase: from, changes };
}

function workers() {
  const n = Number(process.env.GATE_MAX_WORKERS);
  if (Number.isInteger(n) && n >= 1) return n;
  return Math.max(1, Math.min(4, Math.floor(availableParallelism() / 2)));
}

/** The steps of a selection, each a name and the arguments of one `pnpm` run. */
export function steps(selection) {
  const run = (script, packages) => [
    `--workspace-concurrency=${workers()}`,
    ...packages.flatMap((name) => ['--filter', name]),
    '--if-present',
    'run',
    script,
  ];
  const out = [
    { name: 'format', args: ['run', 'format:check'] },
    { name: 'repository tests', args: ['run', 'test:repo'] },
  ];
  // Before the lint: the users of a library read its built `dist`.
  if (selection.libraries.length > 0) {
    out.push({ name: 'libraries', args: run('build', selection.libraries) });
  }
  if (selection.packages.length > 0) {
    for (const script of ['lint', 'test', 'build']) {
      out.push({ name: script, args: run(script, selection.packages) });
    }
  }
  if (selection.dotnet) {
    for (const script of ['lint:dotnet', 'test:dotnet', 'build:dotnet']) {
      out.push({ name: script, args: ['run', script] });
    }
  }
  return out;
}

/** What runs, and what is left out and why. */
function report(base, changes, selection) {
  const lines = [
    base
      ? `check:changed: ${changes?.length ?? 'unknown'} changed file(s) against ${base}`
      : 'check:changed: no base found',
    'runs: format check, repository tests (always)',
  ];
  if (selection.everything) lines.push(`runs everything: ${selection.everything}`);
  if (selection.packages.length > 0) lines.push(`runs: ${selection.packages.join(', ')}`);
  if (selection.dotnet) lines.push('runs: .NET (lint, test, build)');
  for (const { name, reason } of selection.leftOut) lines.push(`left out: ${name} (${reason})`);
  return lines.join('\n');
}

// Content of the changed files, names of the deleted ones, base commit, merge base and the steps: the state of the tree.
function cacheFile(base, mergeBase, changes, stepList) {
  const hash = createHash('sha256');
  hash.update(`${commit(base).out}\0${mergeBase}\0${JSON.stringify(stepList)}\0`);
  try {
    for (const { path, deleted } of changes.toSorted((a, b) => a.path.localeCompare(b.path))) {
      hash.update(`${path}\0${deleted}\0`);
      if (!deleted) hash.update(readFileSync(path)).update('\0');
    }
  } catch {
    return undefined; // a path that cannot be read (a folder of its own repository): check again every time
  }
  const dir = git('rev-parse', '--git-common-dir');
  return dir.ok ? join(resolve(dir.out.trim()), 'check-changed', hash.digest('hex')) : undefined;
}

/** Runs one command and, when it fails, prints all of its output. */
function passes(name, command, args, shell) {
  const r = spawnSync(command, args, { encoding: 'utf8', shell, maxBuffer: 1 << 28 });
  if (r.status === 0) return true;
  const output = `${r.stdout ?? ''}${r.stderr ?? ''}${r.error ? r.error.message : ''}`;
  console.log(
    `=== check:changed ${name}: FAILED (exit ${r.status ?? r.signal}) ===\n${output.trimEnd()}`,
  );
  return false;
}

function main(argv) {
  const unknown = argv.filter((arg) => arg !== '--no-cache' && !arg.startsWith('--base='));
  if (unknown.length > 0) {
    console.error(`check-changed: unknown argument ${unknown.join(' ')}`);
    return 2;
  }
  const top = git('rev-parse', '--show-toplevel');
  if (!top.ok) {
    console.error('check-changed: not in a git repository');
    return 2;
  }
  process.chdir(top.out.trim());

  const base = baseRef(argv.find((arg) => arg.startsWith('--base='))?.slice('--base='.length));
  const changed = base === undefined ? undefined : changedFiles(base);
  const selection = select(changed?.changes, readWorkspace('.'));
  const checks = config().checks ?? [];
  console.log(report(base, changed?.changes, selection));

  const list = steps(selection);
  const cache =
    changed && !argv.includes('--no-cache')
      ? cacheFile(base, changed.mergeBase, changed.changes, [list.map((s) => s.name), checks])
      : undefined;
  if (cache && existsSync(cache)) {
    console.log('check:changed: ok (cached pass)');
    return 0;
  }

  // Every step runs, so that one run names every failure.
  const failed = list
    .filter((s) => !passes(s.name, 'pnpm', s.args, process.platform === 'win32'))
    .map((s) => s.name);
  for (const check of checks) {
    const name = `check ${check.name ?? [check.command].flat()[0]}`;
    if (![check.command].flat().every((command) => passes(name, command, [], true))) {
      failed.push(name);
    }
  }
  if (failed.length > 0) {
    console.log(`check:changed failed: ${failed.join(', ')}`);
    return 1;
  }
  if (cache) {
    try {
      mkdirSync(dirname(cache), { recursive: true });
      writeFileSync(cache, `${new Date().toISOString()}\n`);
    } catch {
      // an unwritable cache only costs the next run
    }
  }
  console.log('check:changed: ok');
  return 0;
}

if (import.meta.main) process.exitCode = main(process.argv.slice(2));
