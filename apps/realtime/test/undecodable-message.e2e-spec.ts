import type { AddressInfo } from 'node:net';
import { WebSocket } from 'ws';
import { InMemoryDocumentStore } from '../src/persistence/in-memory-document-store.js';
import { startInstance, SyncClient, waitUntil } from './helpers.js';
import { boardUrl } from './ws-token.js';

/** docs/specs/realtime.md, "Limits of a connection": a message that cannot be decoded ends only its own connection. */
describe('a message that cannot be decoded (e2e)', () => {
  let app: Awaited<ReturnType<typeof startInstance>>['app'];
  let url: string;
  const unhandled: unknown[] = [];
  const onUnhandled = (reason: unknown) => unhandled.push(reason);

  beforeAll(async () => {
    process.on('unhandledRejection', onUnhandled);
    ({ app, url } = await startInstance(new InMemoryDocumentStore()));
  });

  afterAll(async () => {
    process.off('unhandledRejection', onUnhandled);
    await app.close();
  });

  const messages: [string, number[]][] = [
    ['an empty message', []],
    ['a type without its end', [0x80]],
    ['a sync message without content', [0]],
    ['a cut-off update', [0, 2, 200, 1, 1]],
    ['a cut-off awareness message', [1, 50, 1]],
    ['an awareness message with broken content', [1, 3, 5, 1, 1]],
  ];

  it.each(
    messages.flatMap(([name, bytes]) =>
      (['editor', 'viewer'] as const).map((role) => ({ name, bytes, role })),
    ),
  )('$name of a $role closes that connection with 1007 and no other', async ({ bytes, role }) => {
    const origin = `http://127.0.0.1:${(app.getHttpServer().address() as AddressInfo).port}`;
    const other = new SyncClient(boardUrl(url, 'board', { sub: 'other' }));
    let otherClosed = false;
    void other.closed.then(() => (otherClosed = true));
    await other.waitForOpen();

    const sender = new WebSocket(boardUrl(url, 'board', { sub: 'sender', role }));
    const closed = new Promise<number>((resolve) => sender.once('close', resolve));
    await new Promise((resolve) => sender.once('open', resolve));
    sender.send(Uint8Array.from(bytes));
    // Behind it in the queue: handled neither before nor after the close.
    sender.send(Uint8Array.from(bytes));

    expect(await closed).toBe(1007);
    expect(unhandled).toEqual([]);

    const reader = new SyncClient(boardUrl(url, 'board', { sub: 'reader' }));
    await reader.waitForOpen();
    const key = `${role}-${bytes.join('-')}`;
    other.doc.getMap('elements').set(key, true);
    await waitUntil(() => reader.doc.getMap('elements').has(key));
    expect(otherClosed).toBe(false);
    expect((await fetch(`${origin}/health`)).status).toBe(200);
    other.close();
    reader.close();
  });
});
