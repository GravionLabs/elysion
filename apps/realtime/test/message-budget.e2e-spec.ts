import type { AddressInfo } from 'node:net';
import * as Y from 'yjs';
import { InMemoryDocumentStore } from '../src/persistence/in-memory-document-store.js';
import { startInstance, SyncClient, waitUntil } from './helpers.js';
import { boardUrl } from './ws-token.js';

/** docs/specs/realtime.md, "Limits of a connection": a client closed for its rate loses no edit. */
describe('a client over its message budget (e2e)', () => {
  let app: Awaited<ReturnType<typeof startInstance>>['app'];
  let url: string;

  beforeAll(async () => {
    ({ app, url } = await startInstance(
      new InMemoryDocumentStore(),
      {},
      undefined,
      undefined,
      undefined,
      // Ten messages at once, far less than the edits below.
      { documentMessagesPerSecond: 1 },
    ));
  });

  afterAll(async () => {
    await app.close();
  });

  it('is closed with 1013 and brings everything to the board when it connects again', async () => {
    const origin = `http://127.0.0.1:${(app.getHttpServer().address() as AddressInfo).port}`;
    const connect = async (sub: string) => {
      const client = new SyncClient(boardUrl(url, 'busy', { sub }));
      await client.waitForOpen();
      return client;
    };
    const writer = await connect('writer');
    const edits = Array.from({ length: 30 }, (_, i) => `edit-${i}`);
    for (const edit of edits) writer.doc.getMap('elements').set(edit, edit);

    expect(await writer.closed).toBe(1013);
    const metrics = await (await fetch(`${origin}/metrics`)).text();
    expect(metrics).toContain('elysion_realtime_connections_closed_total{reason="rate"} 1\n');

    const again = new SyncClient(boardUrl(url, 'busy', { sub: 'writer' }));
    Y.applyUpdate(again.doc, Y.encodeStateAsUpdate(writer.doc));
    const reader = await connect('reader');
    await waitUntil(() => reader.doc.getMap('elements').size === edits.length);

    expect([...reader.doc.getMap('elements').keys()].toSorted()).toEqual(edits.toSorted());
    again.close();
    reader.close();
  });
});
