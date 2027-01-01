// Puts the project icon (the favicon) and the public API's OpenAPI document (docs/api/openapi.v1.json, a download on the reference page) where
// the site serves them from, and builds the canvas demo into `public/demo`. The icon has one source,
// apps/frontend/public/icon.svg (the favicon and the app icon); `apps/site/public` is git-ignored and made again before
// every build.
import { execFileSync } from 'node:child_process';
import { cpSync, mkdirSync, rmSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
mkdirSync(resolve(root, 'public'), { recursive: true });
cpSync(resolve(root, '../frontend/public/icon.svg'), resolve(root, 'public/icon.svg'));
mkdirSync(resolve(root, 'public/api'), { recursive: true });
cpSync(
  resolve(root, '../../docs/api/openapi.v1.json'),
  resolve(root, 'public/api/openapi.v1.json'),
);

// The live demo (`<base>/demo/`): the static build of the whiteboard (`build:demo` of @elysion/frontend-canvas, without
// its type check). `NODE_ENV`: under Vitest it is `test`, which would publish React's development build.
const canvas = dirname(
  createRequire(import.meta.url).resolve('@elysion/frontend-canvas/package.json'),
);
const vite = join(
  dirname(createRequire(join(canvas, 'package.json')).resolve('vite/package.json')),
  'bin/vite.js',
);
execFileSync(process.execPath, [vite, 'build', '--config', 'vite.demo.config.ts'], {
  cwd: canvas,
  env: { ...process.env, NODE_ENV: 'production' },
  stdio: ['ignore', 'ignore', 'inherit'],
});
rmSync(resolve(root, 'public/demo'), { recursive: true, force: true });
cpSync(join(canvas, 'dist-demo'), resolve(root, 'public/demo'), { recursive: true });
