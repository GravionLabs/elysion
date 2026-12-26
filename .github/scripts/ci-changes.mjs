// Which jobs of ci.yml a change needs (#1051). The job `changes` pipes the pull request's files in, one path per line
// (the old name of a rename too), and appends the output to $GITHUB_OUTPUT. A job is skipped only when this is sure:
// anything unknown (another event, an empty, failed or cut-off file list) runs everything.
import { readFileSync } from 'node:fs';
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
// A change of these can change what any job does.
const RUN_ALL = ['.github/workflows/ci.yml', '.github/scripts/ci-changes.mjs', 'pnpm-lock.yaml'];
// Directories are matched by prefix: the `**` of matchesGlob does not match a name that starts with a dot.
const isDotnet = (file) =>
  file.startsWith('apps/business-backend/') || basename(file).startsWith('Directory.');
// The root files besides the lockfile are what the Dockerfiles copy or what shapes their build context.
const IMAGE_FILES = ['package.json', 'pnpm-workspace.yaml', '.dockerignore', '.trivyignore'];
const isImage = (file) =>
  file.startsWith('apps/') || file.startsWith('packages/') || IMAGE_FILES.includes(file);

// The API lists at most 3000 files of a pull request.
const LIMIT = 3000;

const matches = (file, patterns) => patterns.some((pattern) => matchesGlob(file, pattern));

/** `workflows` is what actionlint checks: the changed workflow files, or `all`. */
export function classify(files, event = 'pull_request') {
  if (event !== 'pull_request' || files.length === 0 || files.length >= LIMIT) {
    return { code: true, dotnet: true, images: true, workflows: 'all' };
  }
  // The names go into a shell: only plain ones; any other makes actionlint check all.
  const changed = files.filter((file) => matchesGlob(file, '.github/workflows/*.{yml,yaml}'));
  const workflows = changed.every((file) => /^[\w./-]+$/.test(file)) ? changed.join(' ') : 'all';
  if (files.some((file) => RUN_ALL.includes(file))) {
    return { code: true, dotnet: true, images: true, workflows };
  }
  const relevant = files.filter(
    (file) => CODE_IN_DOCS.includes(file) || !matches(file, DOCS_AND_CONFIG),
  );
  return {
    code: relevant.length > 0,
    dotnet: relevant.some(isDotnet),
    images: relevant.some(isImage),
    workflows,
  };
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const files = readFileSync(0, 'utf8').split('\n').filter(Boolean);
  const outputs = classify(files, process.env.EVENT);
  for (const [name, value] of Object.entries(outputs)) {
    console.log(`${name}=${value}`);
  }
}
