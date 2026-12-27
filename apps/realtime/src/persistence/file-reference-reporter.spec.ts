import { createServer, type IncomingMessage, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { InternalTokenSigner } from '../auth/internal-token-signer.js';
import { HttpFileReferenceReporter } from './file-reference-reporter.js';

describe('HttpFileReferenceReporter', () => {
  let server: Server;
  let url: string;
  let seen: { method?: string; url?: string; auth?: string; body: string }[];
  let status: number | null;
  let answer: string;

  const reporter = (timeoutMs?: number) =>
    new HttpFileReferenceReporter(
      new InternalTokenSigner('a-test-secret-that-is-at-least-32-characters-long'),
      url,
      timeoutMs,
    );

  beforeEach(async () => {
    seen = [];
    status = 204;
    answer = '';
    server = createServer((request: IncomingMessage, response) => {
      const chunks: Buffer[] = [];
      request.on('data', (chunk: Buffer) => chunks.push(chunk));
      request.on('end', () => {
        seen.push({
          method: request.method,
          url: request.url,
          auth: request.headers.authorization,
          body: Buffer.concat(chunks).toString(),
        });
        if (status === null) return; // never answers
        response.statusCode = status;
        response.end(answer);
      });
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    url = `http://127.0.0.1:${(server.address() as AddressInfo).port}/`;
  });
  afterEach(() => {
    server.closeAllConnections();
    return new Promise<void>((resolve) => server.close(() => resolve()));
  });

  it('puts the version and the ids with a service token to the board', async () => {
    await reporter().report('my board', 7, ['file-aaaa'], ['file-bbbb']);

    expect(seen[0].method).toBe('PUT');
    expect(seen[0].url).toBe('/internal/boards/my%20board/file-references');
    expect(seen[0].auth).toMatch(/^Bearer .+/);
    expect(JSON.parse(seen[0].body)).toEqual({
      version: 7,
      fileIds: ['file-aaaa'],
      listedFileIds: ['file-bbbb'],
    });
  });

  it('throws when the backend does not take the report', async () => {
    status = 503;
    await expect(reporter().report('b', 1, [], [])).rejects.toThrow('503');
  });

  it('gives up on a backend that does not answer', async () => {
    status = null;
    await expect(reporter(50).report('b', 1, [], [])).rejects.toThrow();
  });

  it('resolves with the versions and the removable files the answer names', async () => {
    status = 200;
    answer = JSON.stringify({
      snapshotsWithoutFileList: ['s1', 's2'],
      removableFileIds: ['file-aaaa', 7],
    });
    await expect(reporter().report('b', 1, [], [])).resolves.toEqual({
      snapshotsWithoutFileList: ['s1', 's2'],
      removableFileIds: ['file-aaaa'],
    });
  });

  it('takes an answer without removable files as none', async () => {
    status = 200;
    answer = JSON.stringify({ snapshotsWithoutFileList: ['s1'] });
    await expect(reporter().report('b', 1, [], [])).resolves.toEqual({
      snapshotsWithoutFileList: ['s1'],
      removableFileIds: [],
    });
  });

  it('takes a 204 of an older backend as nothing asked for', async () => {
    await expect(reporter().report('b', 1, [], [])).resolves.toEqual({
      snapshotsWithoutFileList: [],
      removableFileIds: [],
    });
  });

  it('puts the list of a version to its route', async () => {
    await reporter().reportSnapshot('my board', 's 1', ['file-aaaa']);

    expect(seen[0].method).toBe('PUT');
    expect(seen[0].url).toBe('/internal/boards/my%20board/snapshots/s%201/file-references');
    expect(seen[0].auth).toMatch(/^Bearer .+/);
    expect(JSON.parse(seen[0].body)).toEqual({ fileIds: ['file-aaaa'] });
  });

  it('ignores a version that was deleted meanwhile', async () => {
    status = 404;
    await expect(reporter().reportSnapshot('b', 's', [])).resolves.toBeUndefined();
  });

  it('throws when the backend does not take the list of a version', async () => {
    status = 503;
    await expect(reporter().reportSnapshot('b', 's', [])).rejects.toThrow('503');
  });
});
