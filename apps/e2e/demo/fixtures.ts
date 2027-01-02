import { type BrowserContext, type Page, test as base, expect } from '@playwright/test';

/**
 * What no test of the demo may do (ADR 0041): call something the demo backend does not know, throw an uncaught error, or
 * reach for another origin, the API, the realtime service or the login configuration. Collected per browser context and
 * checked when the test ends.
 */
function watch(context: BrowserContext, origin: string, problems: string[]): void {
  const forbidden = (address: string): boolean => {
    const url = new URL(address);
    if (url.protocol === 'data:' || url.protocol === 'blob:') return false;
    return (
      url.host !== new URL(origin).host ||
      /\/(api|yjs)(\/|$)|\/auth-config\.json$/.test(url.pathname)
    );
  };
  context.on('console', (message) => {
    // `ERROR` is Angular's error handler: it takes what the app does not catch, which then is no error of the page any more.
    if (message.type() === 'error' && /^(demo-backend:|ERROR\b)/.test(message.text())) {
      problems.push(message.text());
    }
  });
  context.on('weberror', (error) => problems.push(`uncaught: ${error.error().message}`));
  context.on('request', (request) => {
    // The address without its query: a query can carry a token.
    if (forbidden(request.url())) {
      problems.push(`request: ${request.method()} ${request.url().split('?')[0]}`);
    }
  });
  const sockets = (page: Page) =>
    page.on('websocket', (socket) => problems.push(`websocket: ${socket.url().split('?')[0]}`));
  context.on('page', sockets);
  context.pages().forEach(sockets);
}

export const test = base.extend({
  context: async ({ context, baseURL }, use) => {
    const problems: string[] = [];
    watch(context, baseURL ?? '', problems);
    await use(context);
    expect(problems, 'the demo must answer everything itself and stay free of errors').toEqual([]);
  },
});

export { expect };
