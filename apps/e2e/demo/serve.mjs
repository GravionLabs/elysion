// Serves the built demo (apps/frontend/dist/demo) below a sub-path, as a static host does: files only, no service.
// `node demo/serve.mjs <port>`; started by playwright.demo.config.ts.
import { createReadStream } from 'node:fs';
import { stat } from 'node:fs/promises';
import { createServer } from 'node:http';
import { extname, join, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('../../frontend/dist/demo/', import.meta.url));
/** Where the demo lies on the server: not at its root, so that an absolute address in the build shows. */
const BASE = '/elysion/demo/';
const TYPES = {
  '.css': 'text/css',
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript',
  '.mjs': 'text/javascript',
  '.json': 'application/json',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.wasm': 'application/wasm',
  '.woff2': 'font/woff2',
  '.txt': 'text/plain; charset=utf-8',
};

await stat(join(ROOT, 'index.html')).catch(() => {
  console.error('No built demo: run `pnpm --filter @elysion/frontend build:demo` first.');
  process.exit(1);
});

createServer(async (request, response) => {
  const { pathname } = new URL(request.url, 'http://localhost');
  if (pathname.startsWith(BASE)) {
    const path = decodeURIComponent(pathname.slice(BASE.length));
    const file = resolve(ROOT, path, path === '' || path.endsWith('/') ? 'index.html' : '');
    if (file.startsWith(ROOT.endsWith(sep) ? ROOT : ROOT + sep)) {
      const found = await stat(file).catch(() => null);
      if (found?.isFile()) {
        response.writeHead(200, {
          'content-type': TYPES[extname(file)] ?? 'application/octet-stream',
        });
        createReadStream(file).pipe(response);
        return;
      }
    }
  }
  response.writeHead(404).end();
}).listen(Number(process.argv[2]), '127.0.0.1');
