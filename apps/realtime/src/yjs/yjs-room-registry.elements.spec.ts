import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as Y from 'yjs';
import type { WebSocket } from 'ws';
import { InMemoryDocumentStore } from '../persistence/in-memory-document-store.js';
import { inertDocumentRelay } from '../testing/fake-document-relay.js';
import type { PresenceRelay } from '../presence/presence-relay.js';
import { ElementsRejectedError } from './write-elements.js';
import { YjsRoomRegistry } from './yjs-room-registry.js';

const OPTIONS = {
  saveDebounceMs: 1_000,
  saveMaxWaitMs: 5_000,
  retryBaseMs: 500,
  retryMaxMs: 4_000,
  evictAfterMs: 10_000,
};

const presence = {
  unsubscribe: vi.fn().mockResolvedValue(undefined),
  recordState: vi.fn().mockResolvedValue(undefined),
  removeState: vi.fn().mockResolvedValue(undefined),
  publish: vi.fn().mockResolvedValue(undefined),
  subscribe: vi.fn().mockResolvedValue(undefined),
  snapshot: vi.fn().mockResolvedValue([]),
} as unknown as PresenceRelay;

function stored(store: InMemoryDocumentStore, boardId: string): Y.Map<unknown> {
  const doc = new Y.Doc();
  Y.applyUpdate(doc, store.documents.get(boardId)!.state);
  return doc.getMap('elements');
}

function fakeSocket() {
  const sent: Uint8Array[] = [];
  const socket = { OPEN: 1, readyState: 1, send: (data: Uint8Array) => sent.push(data) };
  return { sent, socket: socket as unknown as WebSocket };
}

describe('YjsRoomRegistry writeElements (#961)', () => {
  let store: InMemoryDocumentStore;

  beforeEach(() => {
    vi.useFakeTimers();
    store = new InMemoryDocumentStore();
  });
  afterEach(() => vi.useRealTimers());

  it('writes into a board nobody has open, stores it and unloads it after the grace period', async () => {
    const registry = new YjsRoomRegistry(presence, store, inertDocumentRelay(), OPTIONS);

    const result = await registry.writeElements('b', 'merge', [
      { id: 'a', type: 'rectangle', x: 10 },
    ]);

    expect(result).toEqual({ changed: 1, deleted: 0, stored: true });
    expect((stored(store, 'b').get('a') as { x: number }).x).toBe(10);
    await vi.advanceTimersByTimeAsync(OPTIONS.evictAfterMs + 1);
    expect(registry.stats().rooms).toBe(0);
  });

  it('sends the change to the clients of the board as an ordinary update', async () => {
    const registry = new YjsRoomRegistry(presence, store, inertDocumentRelay(), OPTIONS);
    const room = await registry.getOrLoad('b');
    const { sent, socket } = fakeSocket();
    room.clients.add(socket);

    await registry.writeElements('b', 'merge', [{ id: 'a', type: 'ellipse' }]);

    expect(sent.length).toBe(1);
    expect(room.doc.getMap('elements').has('a')).toBe(true);
    expect(store.documents.has('b')).toBe(true);
  });

  it('sends the elements and the agenda of one call as one update, and stores both', async () => {
    const registry = new YjsRoomRegistry(presence, store, inertDocumentRelay(), OPTIONS);
    const room = await registry.getOrLoad('b');
    const { sent, socket } = fakeSocket();
    room.clients.add(socket);

    await registry.writeElements(
      'b',
      'merge',
      [{ id: 'f', type: 'frame' }],
      [{ id: 'i', title: 'Collect', durationMin: 5, frameId: 'f' }],
    );

    expect(sent.length).toBe(1);
    const doc = new Y.Doc();
    Y.applyUpdate(doc, store.documents.get('b')!.state);
    expect(doc.getMap('elements').has('f')).toBe(true);
    expect(doc.getMap('session').get('agenda')).toMatchObject({
      items: [{ id: 'i', frameId: 'f', state: 'pending' }],
    });
  });

  it('says that the board is not stored when the store fails', async () => {
    const registry = new YjsRoomRegistry(presence, store, inertDocumentRelay(), OPTIONS);
    vi.spyOn(store, 'save').mockRejectedValue(new Error('down'));

    const result = await registry.writeElements('b', 'merge', [{ id: 'a', type: 'ellipse' }]);

    expect(result).toEqual({ changed: 1, deleted: 0, stored: false });
  });

  it('changes nothing when the write is not valid', async () => {
    const registry = new YjsRoomRegistry(presence, store, inertDocumentRelay(), OPTIONS);

    await expect(
      registry.writeElements('b', 'merge', [{ id: 'a', type: 'rectangle' }, { id: '' }]),
    ).rejects.toBeInstanceOf(ElementsRejectedError);

    const room = await registry.getOrLoad('b');
    expect(room.doc.getMap('elements').size).toBe(0);
    expect(store.documents.has('b')).toBe(false);
  });

  it('refuses an update over the limit of a client, and a board that would grow over its limit', async () => {
    const big = Array.from({ length: 50 }, (_, i) => ({
      id: `e${i}`,
      type: 'text',
      text: 'x'.repeat(100),
    }));
    const small = new YjsRoomRegistry(presence, store, inertDocumentRelay(), {
      ...OPTIONS,
      maxUpdateBytes: 1_000,
    });
    await expect(small.writeElements('b', 'merge', big)).rejects.toMatchObject({
      reason: 'limit',
    });

    const full = new YjsRoomRegistry(presence, store, inertDocumentRelay(), {
      ...OPTIONS,
      maxDocumentBytes: 1_000,
    });
    await expect(full.writeElements('c', 'merge', big)).rejects.toThrow(/larger than 1000 bytes/);
    expect((await full.getOrLoad('c')).doc.getMap('elements').size).toBe(0);
  });
});
