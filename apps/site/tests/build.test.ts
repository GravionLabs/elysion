import { execFile } from 'node:child_process';
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { promisify } from 'node:util';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { EXCLUDED, pageId } from '../src/lib/pages.mts';

const site = resolve(import.meta.dirname, '..');
const docs = resolve(site, '../../docs');
const astro = join(
  dirname(createRequire(import.meta.url).resolve('astro/package.json')),
  'bin/astro.mjs',
);

/** The pages of the public site: links from outside lead to them, so none may move or vanish. */
const built = readdirSync(docs, { recursive: true, encoding: 'utf8' })
  .map((file) => file.replaceAll('\\', '/'))
  .filter(
    (file) => /\.mdx?$/.test(file) && !EXCLUDED.some((folder) => file.startsWith(`${folder}/`)),
  )
  .map((file) => `${pageId(file)}.html`);

describe('the built site', () => {
  const out = mkdtempSync(join(tmpdir(), 'elysion-site-build-'));
  const html = (page: string) => readFileSync(join(out, page), 'utf8');

  beforeAll(async () => {
    // `public/` is git-ignored: a fresh checkout has neither the icon nor the OpenAPI document the pages link to.
    await promisify(execFile)(process.execPath, [join(site, 'scripts/prepare.mjs')]);
    await promisify(execFile)(process.execPath, [astro, 'build', '--outDir', out], {
      cwd: site,
      // Vitest sets `BASE_URL=/`, which the theme's navigation would take for the base.
      env: { ...process.env, BASE_URL: undefined, SITE_BASE: '/elysion/' },
      maxBuffer: 64 * 1024 * 1024,
    });
  }, 480_000);

  afterAll(() => rmSync(out, { recursive: true, force: true }));

  it('has every page of the documents and a 404 page, at the address of the VitePress site', () => {
    expect(built.length).toBeGreaterThan(50);
    for (const page of [...built, '404.html']) expect(existsSync(join(out, page)), page).toBe(true);
    expect(existsSync(join(out, 'brand/README.html'))).toBe(false);
  });

  it('builds below the base, with the search index and the edit link', () => {
    expect(html('self-hosting.html')).toContain('href="/elysion/roadmap"');
    expect(html('self-hosting.html')).toContain(
      'href="https://github.com/GravionLabs/elysion/edit/main/docs/self-hosting.md"',
    );
    expect(existsSync(join(out, 'pagefind/pagefind.js'))).toBe(true);
  });

  it('contains the demo of the app in both languages, with its assets and links to it', () => {
    // The page above the two copies leads to one of them, and links to both without JavaScript.
    expect(html('demo/index.html')).toContain('href="en/"');
    expect(html('demo/index.html')).toContain('href="de/"');
    for (const language of ['en', 'de']) {
      const page = html(`demo/${language}/index.html`);
      expect(page).toContain(`<html lang="${language}"`);
      expect(page).toContain('<base href="./"');
      const assets = [...page.matchAll(/<(?:script|link)\b[^>]*?\s(?:src|href)="([^"]+)"/g)].map(
        (match) => match[1] ?? '',
      );
      expect(assets.some((asset) => asset.endsWith('.js'))).toBe(true);
      // The canvas is loaded by the app, not by the page.
      for (const asset of [...assets, 'canvas/elysion-canvas.js']) {
        // Relative, so that the demo works below any base.
        expect(asset).not.toMatch(/^(\/|https?:)/);
        expect(existsSync(join(out, 'demo', language, asset)), asset).toBe(true);
      }
    }
    for (const page of ['index.html', 'self-hosting.html', 'user-guide.html']) {
      expect(html(page), page).toContain('href="/elysion/demo/"');
    }
  });

  it('has the home page with its hero and feature cards', () => {
    const home = html('index.html');
    expect(home).toContain('A collaborative whiteboard you can self-host');
    expect(home).toContain('Boards, rooms and templates');
    expect(home).toContain('href="/elysion/self-hosting"');
  });

  it('renders the API reference and serves the OpenAPI document it comes from', () => {
    expect(html('api/reference.html')).toContain('class="operation');
    expect(html('api/reference.html')).toContain('href="/elysion/api/openapi.v1.json"');
    expect(existsSync(join(out, 'api/openapi.v1.json'))).toBe(true);
  });
});
