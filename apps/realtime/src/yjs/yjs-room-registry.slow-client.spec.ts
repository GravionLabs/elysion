import { describe, expect, it, vi } from 'vitest';
import type { WebSocket } from 'ws';
import type { PresenceRelay } from '../presence/presence-relay.js';
import { InMemoryDocumentStore } from '../persistence/in-memory-document-store.js';
import { inertDocumentRelay } from '../testing/fake-document-relay.js';
import { ClientSender } from './client-sender.js';
import { YjsRoomRegistry } from './yjs-room-registry.js';

function fakeSocket(bufferedAmount: number) {
  const socket = {
    OPEN: 1,
    readyState: 1,
    bufferedAmount,
    send: vi.fn(),
    close: vi.fn(() => {
      socket.readyState = 2;
    }),
  };
  return socket;
}

describe('YjsRoomRegistry with a client that does not keep up', () => {
  it('closes it at the first update and sends every update to the others', async () => {
    const registry = new YjsRoomRegistry(
      {} as PresenceRelay,
      new InMemoryDocumentStore(),
      inertDocumentRelay(),
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      new ClientSender(undefined, {
        pingIntervalMs: 0,
        maxBufferedBytes: 100,
        presenceMessagesPerSecond: 0,
        documentMessagesPerSecond: 0,
        lowestClientProtocol: 1,
      }),
    );
    const room = await registry.getOrLoad('board');
    // The slow one first: what happens to it must not end the loop.
    const slow = fakeSocket(101);
    const normal = fakeSocket(0);
    room.clients.add(slow as unknown as WebSocket);
    room.clients.add(normal as unknown as WebSocket);

    room.doc.getMap('board').set('a', 1);
    room.doc.getMap('board').set('b', 2);

    expect(slow.send).not.toHaveBeenCalled();
    expect(slow.close).toHaveBeenCalledExactlyOnceWith(1013, expect.any(String));
    expect(normal.send).toHaveBeenCalledTimes(2);
    expect(normal.close).not.toHaveBeenCalled();
    expect(room.doc.getMap('board').toJSON()).toEqual({ a: 1, b: 2 });
  });
});
