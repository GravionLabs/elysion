import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { BackendReadiness, CHECK_CACHE_MS } from './readiness.js';

describe('BackendReadiness', () => {
  let server: Server;
  let url: string;
  let paths: string[];
  let answer: (request: IncomingMessage, response: ServerResponse) => void;

  beforeEach(async () => {
    paths = [];
    answer = (_request, response) => response.end('ok');
    server = createServer((request, response) => {
      paths.push(request.url ?? '');
      answer(request, response);
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });

  afterEach(async () => {
    vi.useRealTimers();
    server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
  });

  it('is ready when the liveness of the business backend answers', async () => {
    await expect(new BackendReadiness(`${url}/`).check()).resolves.toBe(true);
    expect(paths).toEqual(['/health']);
  });

  it('is not ready when the backend answers with an error', async () => {
    answer = (_request, response) => response.writeHead(503).end();
    await expect(new BackendReadiness(url).check()).resolves.toBe(false);
  });

  it('is not ready when nothing listens', async () => {
    await expect(new BackendReadiness('http://127.0.0.1:1').check()).resolves.toBe(false);
  });

  it('gives up after its timeout on a backend that does not answer', async () => {
    answer = () => undefined;
    await expect(new BackendReadiness(url, { timeoutMs: 100 }).check()).resolves.toBe(false);
  });

  it('shares one call between probes and keeps the result for a few seconds', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    const readiness = new BackendReadiness(url);
    await Promise.all([readiness.check(), readiness.check(), readiness.check()]);
    answer = (_request, response) => response.writeHead(500).end();
    vi.advanceTimersByTime(CHECK_CACHE_MS - 1);
    await expect(readiness.check()).resolves.toBe(true);
    expect(paths).toHaveLength(1);

    vi.advanceTimersByTime(1);
    await expect(readiness.check()).resolves.toBe(false);
    expect(paths).toHaveLength(2);
  });
});
