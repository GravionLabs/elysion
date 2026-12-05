import { createServer, type IncomingMessage, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { InternalTokenSigner } from '../auth/internal-token-signer.js';
import { HttpCommentEventReporter } from './comment-event-reporter.js';

const event = {
  type: 'comment.created' as const,
  threadId: 't',
  commentId: 'm',
  authorId: 'alice',
  at: '2026-01-01T00:00:00.000Z',
};

describe('HttpCommentEventReporter', () => {
  let server: Server;
  let reporter: HttpCommentEventReporter;
  let seen: { method?: string; url?: string; auth?: string; body: string }[];
  let status: number;

  beforeEach(async () => {
    seen = [];
    status = 204;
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
        response.statusCode = status;
        response.end();
      });
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    reporter = new HttpCommentEventReporter(
      new InternalTokenSigner('a-test-secret-that-is-at-least-32-characters-long'),
      `http://127.0.0.1:${(server.address() as AddressInfo).port}/`,
    );
  });
  afterEach(() => new Promise<void>((resolve) => server.close(() => resolve())));

  it('posts the events with a service token to the board', async () => {
    await reporter.report('my board', [event]);

    expect(seen[0].method).toBe('POST');
    expect(seen[0].url).toBe('/internal/boards/my%20board/comment-events');
    expect(seen[0].auth).toMatch(/^Bearer .+/);
    expect(JSON.parse(seen[0].body)).toEqual({ events: [event] });
  });

  it('throws when the backend does not take them, so they are reported again', async () => {
    status = 503;
    await expect(reporter.report('b', [event])).rejects.toThrow('503');
  });
});
