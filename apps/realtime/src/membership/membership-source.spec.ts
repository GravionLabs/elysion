import { createServer, type IncomingMessage, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { InternalTokenSigner } from '../auth/internal-token-signer.js';
import { HttpMembershipSource } from './membership-source.js';

describe('HttpMembershipSource', () => {
  let server: Server;
  let source: HttpMembershipSource;
  let seen: { method?: string; url?: string; auth?: string; body: string }[];
  let status: number;
  let answer: string;

  beforeEach(async () => {
    seen = [];
    status = 200;
    answer = '{"roles":[]}';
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
        response.end(answer);
      });
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    source = new HttpMembershipSource(
      new InternalTokenSigner('a-test-secret-that-is-at-least-32-characters-long'),
      `http://127.0.0.1:${(server.address() as AddressInfo).port}/`,
    );
  });
  afterEach(() => new Promise<void>((resolve) => server.close(() => resolve())));

  it('asks about everybody in one call with a service token and reads their roles', async () => {
    answer =
      '{"roles":[{"subject":"ann","role":"Owner"},{"subject":"ed","role":"Viewer"},{"subject":"gone","role":null}]}';

    const roles = await source.rolesOf('my board', ['ann', 'ed', 'gone']);

    expect([...roles]).toEqual([
      ['ann', 'owner'],
      ['ed', 'viewer'],
      ['gone', null],
    ]);
    expect(seen).toHaveLength(1);
    expect(seen[0].method).toBe('POST');
    expect(seen[0].url).toBe('/internal/boards/my%20board/access');
    expect(seen[0].auth).toMatch(/^Bearer .+/);
    expect(JSON.parse(seen[0].body)).toEqual({ subjects: ['ann', 'ed', 'gone'] });
  });

  it.each([404, 405, 204, 401, 503])(
    'takes a %i for a failed call, not for "no role"',
    async (code) => {
      status = code;

      await expect(source.rolesOf('b', ['ed'])).rejects.toThrow(`answered ${code}`);
    },
  );

  it('leaves out who has no role in the answer or one it does not know', async () => {
    answer =
      '{"roles":[null,{"role":null},{"subject":"unset"},{"subject":"new","role":"Commenter"},{"subject":"ed","role":"Editor"}]}';

    expect([...(await source.rolesOf('b', ['unset', 'new', 'ed']))]).toEqual([['ed', 'editor']]);
  });

  it.each(['{}', 'null', '{"roles":{}}'])('rejects an answer without a list: %s', async (body) => {
    answer = body;

    await expect(source.rolesOf('b', ['ed'])).rejects.toThrow('without a list of roles');
  });

  it('presents the same token for the boards of a round', async () => {
    await Promise.all([source.rolesOf('a', ['ed']), source.rolesOf('b', ['ed'])]);

    expect(seen).toHaveLength(2);
    expect(seen[0].auth).toBe(seen[1].auth);
  });
});
