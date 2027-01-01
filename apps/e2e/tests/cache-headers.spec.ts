import { expect, test } from '@playwright/test';

/**
 * After an update a reload loads the running release (#1344): the browser asks the server before it uses its copy of a file.
 * Without `Cache-Control` it may keep one with a fixed name, such as the canvas bundle, and never ask.
 */
const FILES = [
  '/',
  '/index.html',
  '/boards/any', // answered with index.html
  '/canvas/elysion-canvas.js?revalidate', // as canvas-element-loader.ts asks for it
  '/canvas/pdfjs/pdf.worker.js',
];

for (const path of FILES) {
  test(`${path} is revalidated before it is used again`, async ({ request }) => {
    const first = await request.get(path);
    expect(first.status()).toBe(200);
    expect(first.headers()['cache-control']).toBe('no-cache');

    const again = await request.get(path, { headers: { 'If-None-Match': first.headers().etag } });
    expect(again.status()).toBe(304);
    expect(again.headers()['cache-control']).toBe('no-cache');
  });
}

test('the sign-in settings are still not stored at all', async ({ request }) => {
  const settings = await request.get('/auth-config.json');
  expect(settings.headers()['cache-control']).toBe('no-store');
});
