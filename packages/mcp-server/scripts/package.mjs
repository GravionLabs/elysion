// Makes the file a release attaches (ADR 0042, "Distribution"): `elysion-mcp-<version>.tgz`, an npm package with the program and
// all its dependencies in one file, their licenses and nothing to install.
//
//   node scripts/package.mjs [version] [out-folder]     (default: the version of package.json, into release/)
//
// The libraries of the workspace have to be built: `pnpm run package` does that first.
import { execFileSync } from 'node:child_process';
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { build } from 'esbuild';

const PACKAGE = fileURLToPath(new URL('../', import.meta.url));
const REPOSITORY = join(PACKAGE, '../../');
/** Texts for code that a dependency has copied into its own files, so that it is not installed here. */
const COPIED_LICENSES = join(PACKAGE, 'third-party-licenses');
const OWN_LICENSES = ['LICENSE-APACHE', 'LICENSE-MIT'];
const THIRD_PARTY = 'THIRD-PARTY-LICENSES.txt';
const LICENSE_FILE = /^(licen[cs]e|copying|notice)/i;
const byName = (a, b) => a.localeCompare(b);
const VERSION = /^\d+\.\d+\.\d+(-[0-9A-Za-z.-]+)?$/;

/**
 * The `package.json` of the file: the public name, the version of the release and no dependency.
 * @param {{ description: string, license: string, type: string, engines: object }} source that of the workspace package
 * @param {string} version
 */
export function manifestOf({ description, license, type, engines }, version) {
  if (!VERSION.test(version)) throw new Error(`Not a version: ${version}`);
  return {
    name: 'elysion-mcp',
    version,
    description,
    license,
    type,
    engines,
    bin: { 'elysion-mcp': 'dist/main.js' },
    files: ['dist', THIRD_PARTY, ...OWN_LICENSES],
  };
}

/** The name of the package a path in a `node_modules` belongs to, and the path of its folder. */
function packageOf(path) {
  const match = /^(.*node_modules\/((?:@[^/]+\/)?[^/]+))\//.exec(path);
  return match ? { folder: match[1], name: match[2] } : undefined;
}

/**
 * The packages of others in the bundle: those installed, by their folder, and those a dependency has copied into its
 * files, which its build marks with a `#region` comment.
 * @param {string[]} inputs the files of the bundle
 * @param {(path: string) => string} read
 */
export function bundledPackages(inputs, read) {
  const installed = new Map();
  const copied = new Set();
  for (const input of inputs) {
    const own = packageOf(input);
    if (!own) continue;
    installed.set(own.name, own.folder);
    for (const [, path] of read(input).matchAll(/^\/\/\s*#region (\S*node_modules\/\S+)/gm)) {
      const inner = packageOf(path);
      if (inner) copied.add(inner.name);
    }
  }
  return { installed, copied: [...copied].filter((name) => !installed.has(name)).sort(byName) };
}

function licenseOf(name, folder) {
  const files = readdirSync(folder).filter((file) => LICENSE_FILE.test(file));
  if (files.length === 0) throw new Error(`No license file in the package ${name}`);
  const { version } = JSON.parse(readFileSync(join(folder, 'package.json'), 'utf8'));
  return section(
    `${name} ${version}`,
    files.sort(byName).map((file) => join(folder, file)),
  );
}

function copiedLicenseOf(name) {
  const file = join(COPIED_LICENSES, `${name.replace('/', '+')}.txt`);
  if (!existsSync(file)) {
    throw new Error(`A dependency contains code of ${name}: put its license into ${file}`);
  }
  return section(name, [file]);
}

const section = (title, files) =>
  [
    `${'='.repeat(80)}\n${title}\n${'='.repeat(80)}`,
    ...files.map((file) => readFileSync(file, 'utf8').trim()),
  ].join('\n\n');

/**
 * @param {string} version
 * @param {string} out folder of the file
 * @returns {Promise<string>} the path of the file
 */
export async function makePackage(version, out) {
  const source = JSON.parse(readFileSync(join(PACKAGE, 'package.json'), 'utf8'));
  const manifest = manifestOf(source, version);
  const staging = mkdtempSync(join(tmpdir(), 'elysion-mcp-'));
  try {
    const { metafile } = await build({
      absWorkingDir: PACKAGE,
      entryPoints: ['src/main.ts'],
      outfile: join(staging, 'dist/main.js'),
      bundle: true,
      platform: 'node',
      format: 'esm',
      target: 'node22',
      metafile: true,
      logLevel: 'warning',
    });
    const [output] = Object.values(metafile.outputs);
    const inputs = Object.entries(output.inputs)
      .filter(([, { bytesInOutput }]) => bytesInOutput > 0)
      .map(([path]) => path);
    const { installed, copied } = bundledPackages(inputs, (path) =>
      readFileSync(resolve(PACKAGE, path), 'utf8'),
    );
    const licenses = [
      ...[...installed]
        .sort(([a], [b]) => byName(a, b))
        .map(([name, folder]) => licenseOf(name, resolve(PACKAGE, folder))),
      ...copied.map(copiedLicenseOf),
    ];
    writeFileSync(join(staging, THIRD_PARTY), `${licenses.join('\n\n')}\n`);
    for (const file of OWN_LICENSES) copyFileSync(join(REPOSITORY, file), join(staging, file));
    writeFileSync(join(staging, 'package.json'), `${JSON.stringify(manifest, null, 2)}\n`);

    mkdirSync(out, { recursive: true });
    execFileSync('npm', ['pack', '--pack-destination', resolve(out)], {
      cwd: staging,
      stdio: ['ignore', 'ignore', 'inherit'],
    });
    return join(resolve(out), `${manifest.name}-${version}.tgz`);
  } finally {
    rmSync(staging, { recursive: true, force: true });
  }
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const { version } = JSON.parse(readFileSync(join(PACKAGE, 'package.json'), 'utf8'));
  const [asked = version, out = join(PACKAGE, 'release')] = process.argv.slice(2);
  console.log(await makePackage(asked, out));
}
