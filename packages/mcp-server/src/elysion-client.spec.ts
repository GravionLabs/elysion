import { createServer, type RequestListener } from 'node:http';
import type { AddressInfo } from 'node:net';
import { describe, expect, it, onTestFinished, vi } from 'vitest';
import { createElysionClient, ElysionError } from './elysion-client.js';

const TOKEN = 'elp_secret';
const SETTINGS = { origin: 'https://elysion.example.com', token: TOKEN };

const clientWith = (answer: () => Promise<Response>) => {
  const fetch = vi.fn<typeof globalThis.fetch>(answer);
  return { fetch, client: createElysionClient(SETTINGS, fetch) };
};
const answering = (status: number, body: unknown, headers: Record<string, string> = {}) =>
  clientWith(() =>
    Promise.resolve(new Response(body === null ? null : JSON.stringify(body), { status, headers })),
  );

async function messageOf(promise: Promise<unknown>): Promise<string> {
  const error: unknown = await promise.then(
    () => undefined,
    (reason: unknown) => reason,
  );
  expect(error).toBeInstanceOf(ElysionError);
  const { message, cause } = error as ElysionError;
  expect(message).not.toContain(TOKEN);
  expect(cause).toBeUndefined();
  return message;
}

/** A server on localhost; gives its origin. */
async function listen(listener: RequestListener): Promise<string> {
  const server = createServer(listener);
  await new Promise<void>((resolve) => server.listen(0, 'localhost', resolve));
  onTestFinished(() => {
    server.closeAllConnections();
    server.close();
  });
  return `http://localhost:${(server.address() as AddressInfo).port}`;
}

describe('the client of Elysion', () => {
  it('asks the public API with the token, the page and the filter', async () => {
    const board = { id: 'b1', name: 'Retro', createdAt: '2026-10-31T09:15:00Z', roomId: null };
    const { client, fetch } = answering(200, { items: [{ ...board, later: 1 }], next: 'n2' });

    expect(await client.listBoards({ limit: 50, cursor: 'a&b', roomId: 'r1' })).toEqual({
      items: [board],
      next: 'n2',
    });
    const [url, init] = fetch.mock.calls[0];
    expect(url).toEqual(
      new URL('https://elysion.example.com/public/v1/boards?limit=50&cursor=a%26b&roomId=r1'),
    );
    expect(new Headers(init?.headers).get('Authorization')).toBe(`Bearer ${TOKEN}`);
  });

  it('leaves out of the address what was not given', async () => {
    const { client, fetch } = answering(200, { items: [], next: null });
    await client.listTemplates({ limit: 50 });
    expect(fetch.mock.calls[0][0]).toEqual(
      new URL('https://elysion.example.com/public/v1/templates?limit=50'),
    );
  });

  it.each([
    [400, {}, /refused the input/],
    [401, {}, /expired/],
    [403, {}, /lacks the scope "boards:read"/],
    [403, { code: 'account-deactivated' }, /was deactivated/],
    [404, {}, /no such board/],
    [418, {}, /status 418/],
    [503, {}, /cannot answer at the moment \(status 503\)/],
  ])('explains the status %i %j', async (status, body, message) => {
    const { client } = answering(status, { detail: TOKEN, ...body });
    expect(await messageOf(client.readElements('b1'))).toMatch(message);
  });

  it('says how long to wait at the rate limit', async () => {
    const limited = (headers: Record<string, string>) =>
      messageOf(answering(429, {}, headers).client.listRooms({ limit: 50 }));
    expect(await limited({ 'Retry-After': '17', 'RateLimit-Reset': '20' })).toMatch(/Wait 17 s/);
    expect(await limited({ 'RateLimit-Reset': '20' })).toMatch(/Wait 20 s/);
    expect(await limited({})).toMatch(/Wait 60 s/);
  });

  it('refuses an answer that is not of the public API', async () => {
    const page = clientWith(() => Promise.resolve(new Response('<!doctype html>')));
    expect(await messageOf(page.client.listRooms({ limit: 50 }))).toMatch(
      /not one of the public API/,
    );
    const other = answering(200, { items: [{ id: 1 }] });
    expect(await messageOf(other.client.listRooms({ limit: 50 }))).toMatch(
      /not one of the public API/,
    );
  });

  it('says that there is no connection, without the message of the error', async () => {
    const cause = Object.assign(new Error(TOKEN), { code: 'ECONNREFUSED' });
    const { client } = clientWith(() => Promise.reject(new TypeError(TOKEN, { cause })));
    expect(await messageOf(client.me())).toMatch(/cannot be reached \(ECONNREFUSED\)/);
  });

  it('sends nothing to the target of a redirect', async () => {
    const asked = vi.fn();
    const other = await listen((request, response) => {
      asked(request.url);
      response.end('{}');
    });
    const origin = await listen((request, response) => {
      response.writeHead(302, { Location: `${other}${request.url}?secret` }).end();
    });
    const client = createElysionClient({ origin, token: TOKEN }, fetch);

    const message = await messageOf(client.me());
    expect(message).toContain(`redirects to another address (${other}).`);
    expect(asked).not.toHaveBeenCalled();
  });

  it.each(['the answer', 'the rest of the answer'])('waits only so long for %s', async (what) => {
    const origin = await listen((_request, response) => {
      if (what !== 'the answer') response.writeHead(200).write('{');
    });
    const client = createElysionClient({ origin, token: TOKEN }, fetch, 100);
    const messages = await Promise.all(
      [
        client.me(),
        client.listBoards({ limit: 1 }),
        client.listRooms({ limit: 1 }),
        client.listTemplates({ limit: 1 }),
        client.readElements('b1'),
      ].map(messageOf),
    );
    expect(new Set(messages)).toEqual(
      new Set(['Elysion did not answer within 0.1 seconds. Try again later.']),
    );
  });

  it('makes a board and gives its address in the app', async () => {
    const board = { id: 'b1', name: 'Retro', createdAt: '2026-10-31T09:15:00Z', roomId: null };
    const { client, fetch } = answering(201, board);
    expect(await client.createBoard({ name: 'Retro', language: 'de' })).toEqual({
      ...board,
      url: 'https://elysion.example.com/board/b1',
    });
    const [url, init] = fetch.mock.calls[0];
    expect(url).toEqual(new URL('https://elysion.example.com/public/v1/boards'));
    expect(init?.method).toBe('POST');
    expect(init?.body).toBe('{"name":"Retro","language":"de"}');
    expect(new Headers(init?.headers).get('Content-Type')).toBe('application/json');
  });

  it('writes elements as one change of the board, and deletes none', async () => {
    const { client, fetch } = answering(200, { changed: 1, deleted: 0 });
    await client.writeElements('b1', [{ id: 'e1', x: 1 }]);
    const [url, init] = fetch.mock.calls[0];
    expect(url).toEqual(new URL('https://elysion.example.com/public/v1/boards/b1/elements'));
    expect(init?.method).toBe('PATCH');
    expect(init?.body).toBe('{"elements":[{"id":"e1","x":1}]}');

    await expect(client.writeElements('b1', [{ id: 'e1', isDeleted: true }])).rejects.toThrow(
      'tried to delete',
    );
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it.each([
    [400, {}, /refused the input/],
    [403, {}, /not an editor or owner of the room/],
    [403, { code: 'account-deactivated' }, /was deactivated/],
    [404, {}, /no such template or room/],
    [409, {}, /as many boards as one person may/],
    [422, {}, /cannot become a board/],
    [503, {}, /No board was made: .* Try again later/],
    [502, {}, /not certain whether the board was made/],
  ])('explains the status %i %j of a new board', async (status, body, message) => {
    const { client } = answering(status, { detail: TOKEN, ...body });
    expect(await messageOf(client.createBoard({ name: 'Retro' }))).toMatch(message);
  });

  it.each([
    [403, /lacks the scope "boards:write", or the person may only look/],
    [404, /no such board/],
    [413, /too much for one call/],
    [422, /larger than a board may be/],
    [503, /not certain whether the board was changed/],
  ])('explains the status %i of a write', async (status, message) => {
    const { client } = answering(status, { detail: TOKEN });
    expect(await messageOf(client.writeElements('b1', []))).toMatch(message);
  });

  it('says that a write without an answer can have happened', async () => {
    const { client } = clientWith(() => Promise.reject(new TypeError('fetch failed')));
    expect(await messageOf(client.writeElements('b1', []))).toMatch(
      /cannot be reached.*read_board/,
    );
    expect(await messageOf(client.createBoard({ name: 'x' }))).toMatch(
      /cannot be reached.*list_boards/,
    );
  });
});
