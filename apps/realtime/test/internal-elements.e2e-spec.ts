import { randomUUID } from 'node:crypto';
import { SignJWT } from 'jose';
import * as Y from 'yjs';
import { InMemoryDocumentStore } from '../src/persistence/in-memory-document-store.js';
import { SyncClient, startInstance, waitUntil } from './helpers.js';
import { boardUrl } from './ws-token.js';

/**
 * The business backend writes elements for the public API (#961): they are merged into the live document, as a restore is
 * (ADR 0032), so every open client sees them at once, and the board is stored before the answer.
 */
const INTERNAL_SECRET = 'test-only-internal-api-secret-0123456789abcdef';
const slowSaves = { saveDebounceMs: 60_000, saveMaxWaitMs: 60_000, evictAfterMs: 60_000 };
const MEDIA_TYPE = 'application/vnd.elysion.elements+json';

async function serviceToken(secret = INTERNAL_SECRET): Promise<string> {
  const now = Math.floor(Date.now() / 1000);
  return new SignJWT()
    .setProtectedHeader({ alg: 'HS256' })
    .setIssuer('elysion-business-backend')
    .setAudience('elysion-realtime')
    .setIssuedAt(now)
    .setExpirationTime(now + 60)
    .sign(new TextEncoder().encode(secret));
}

const httpOf = (url: string) => url.replace('ws://', 'http://').replace('/yjs', '');

async function write(
  instanceUrl: string,
  boardId: string,
  body: unknown,
  options: { authorization?: string | null; contentType?: string } = {},
): Promise<Response> {
  const authorization =
    options.authorization === undefined ? `Bearer ${await serviceToken()}` : options.authorization;
  return fetch(`${httpOf(instanceUrl)}/internal/boards/${boardId}/elements`, {
    method: 'POST',
    headers: {
      'content-type': options.contentType ?? MEDIA_TYPE,
      ...(authorization === null ? {} : { authorization }),
    },
    body: typeof body === 'string' ? body : JSON.stringify(body),
  });
}

const elementOf = (client: SyncClient, id: string) =>
  client.doc.getMap('elements').get(id) as Record<string, unknown> | undefined;

describe('Writing elements (e2e)', () => {
  it('puts the elements on every connected client at once and stores the board', async () => {
    const store = new InMemoryDocumentStore();
    const boardId = randomUUID();
    const { app, url } = await startInstance(store, slowSaves);
    const ada = new SyncClient(boardUrl(url, boardId));
    await ada.waitForOpen();
    ada.doc
      .getMap('elements')
      .set('old', { id: 'old', type: 'rectangle', version: 4, isDeleted: false, index: 'a0' });
    await new Promise((resolve) => setTimeout(resolve, 150));

    const response = await write(url, boardId, {
      mode: 'replace',
      elements: [{ id: 'new', type: 'text', text: 'From a script', x: 10, y: 20 }],
    });

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ changed: 1, deleted: 1, stored: true });
    await waitUntil(() => elementOf(ada, 'new')?.text === 'From a script');
    expect(elementOf(ada, 'new')).toMatchObject({ index: 'a1', version: 1 });
    expect(elementOf(ada, 'old')).toMatchObject({ isDeleted: true, version: 5 });
    const saved = new Y.Doc();
    Y.applyUpdate(saved, store.documents.get(boardId)!.state);
    expect(saved.getMap('elements').get('new')).toMatchObject({ text: 'From a script' });
    ada.close();
    await app.close();
  });

  it('stores the elements and the agenda of one call, read back from the document', async () => {
    const store = new InMemoryDocumentStore();
    const boardId = randomUUID();
    const { app, url } = await startInstance(store, slowSaves);

    const response = await write(url, boardId, {
      mode: 'replace',
      elements: [{ id: 'f1', type: 'frame', customData: { elysionSlot: 'Collect' } }],
      agenda: [{ id: 'i1', title: 'Collect', durationMin: 10, frameId: 'f1' }],
    });

    expect(response.status).toBe(200);
    const saved = new Y.Doc();
    Y.applyUpdate(saved, store.documents.get(boardId)!.state);
    expect(saved.getMap('elements').get('f1')).toMatchObject({
      customData: { elysionSlot: 'Collect' },
    });
    expect(saved.getMap('session').get('agenda')).toEqual({
      items: [
        {
          id: 'i1',
          title: 'Collect',
          durationMin: 10,
          frameId: 'f1',
          state: 'pending',
          spentMs: 0,
          startedAt: null,
        },
      ],
    });
    await app.close();
  });

  it('takes a body larger than the 100 kB of the JSON parser', async () => {
    const store = new InMemoryDocumentStore();
    const boardId = randomUUID();
    const { app, url } = await startInstance(store, slowSaves);
    const elements = Array.from({ length: 300 }, (_, i) => ({
      id: `n${i}`,
      type: 'text',
      text: 'x'.repeat(500),
    }));

    const response = await write(url, boardId, { mode: 'merge', elements });

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ changed: 300, deleted: 0, stored: true });
    await app.close();
  });

  it('answers 400 for a bad element, 415 for another media type, 401 without a service token, and changes nothing', async () => {
    const store = new InMemoryDocumentStore();
    const boardId = randomUUID();
    const { app, url } = await startInstance(store, slowSaves);
    const good = { mode: 'merge', elements: [{ id: 'a', type: 'rectangle' }] };

    const bad = await write(url, boardId, {
      mode: 'merge',
      elements: [{ id: 'a', type: 'iframe' }],
    });
    expect(bad.status).toBe(400);
    expect(((await bad.json()) as { message: string }).message).toContain('elements[0].type');
    expect((await write(url, boardId, '{nope')).status).toBe(400);
    expect((await write(url, boardId, { mode: 'append', elements: [] })).status).toBe(400);
    expect((await write(url, boardId, good, { contentType: 'application/json' })).status).toBe(415);
    for (const authorization of [
      null,
      'Bearer nonsense',
      `Bearer ${await serviceToken('another-secret-of-thirty-two-characters-or-more')}`,
    ]) {
      expect((await write(url, boardId, good, { authorization })).status).toBe(401);
    }
    expect(store.documents.has(boardId)).toBe(false);
    await app.close();
  });
});
