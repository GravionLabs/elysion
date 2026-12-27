import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as decoding from 'lib0/decoding';
import * as Y from 'yjs';
import type { WebSocket } from 'ws';
import {
  DocumentStore,
  type SaveReason,
  type SaveResult,
  type StoredDocument,
} from '../persistence/document-store.js';
import { DocumentRejectedError } from '../persistence/document-store.js';
import { InMemoryDocumentStore } from '../persistence/in-memory-document-store.js';
import { inertDocumentRelay } from '../testing/fake-document-relay.js';
import type { PresenceRelay } from '../presence/presence-relay.js';
import { SaveMetrics } from '../metrics/save-metrics.js';
import { MESSAGE_SAVE_STATE } from './protocol.js';
import { YjsRoomRegistry } from './yjs-room-registry.js';

const OPTIONS = {
  saveDebounceMs: 1_000,
  saveMaxWaitMs: 5_000,
  retryBaseMs: 500,
  retryMaxMs: 4_000,
  evictAfterMs: 10_000,
};

function fakePresence(): PresenceRelay {
  return {
    unsubscribe: vi.fn().mockResolvedValue(undefined),
    recordState: vi.fn().mockResolvedValue(undefined),
    removeState: vi.fn().mockResolvedValue(undefined),
    publish: vi.fn().mockResolvedValue(undefined),
    subscribe: vi.fn().mockResolvedValue(undefined),
    snapshot: vi.fn().mockResolvedValue([]),
  } as unknown as PresenceRelay;
}

/** A document with `entries` in its `elements` map, encoded like a client's state. */
function stateOf(entries: Record<string, string>): Uint8Array {
  const doc = new Y.Doc();
  for (const [key, value] of Object.entries(entries)) doc.getMap('elements').set(key, value);
  return Y.encodeStateAsUpdate(doc);
}

function elementsOf(doc: Y.Doc): Record<string, unknown> {
  return doc.getMap('elements').toJSON();
}

/** A store whose calls can be scripted and inspected. */
class ScriptedStore extends DocumentStore {
  loads: string[] = [];
  saves: { boardId: string; state: Uint8Array; baseVersion: string | null }[] = [];
  deletes: string[] = [];
  loadResult: () => Promise<StoredDocument | null> = async () => null;
  saveResult: () => Promise<SaveResult> = async () => ({
    saved: true,
    version: String(this.saves.length),
  });

  async load(boardId: string) {
    this.loads.push(boardId);
    return this.loadResult();
  }
  async save(boardId: string, state: Uint8Array, baseVersion: string | null, _reason?: SaveReason) {
    this.saves.push({ boardId, state, baseVersion });
    return this.saveResult();
  }
  async delete(boardId: string) {
    this.deletes.push(boardId);
  }
}

describe('YjsRoomRegistry persistence', () => {
  let store: ScriptedStore;
  let registry: YjsRoomRegistry;

  beforeEach(() => {
    vi.useFakeTimers();
    store = new ScriptedStore();
    registry = new YjsRoomRegistry(fakePresence(), store, inertDocumentRelay(), OPTIONS);
  });
  afterEach(() => vi.useRealTimers());

  describe('loading', () => {
    it('gives a room the stored state before it is returned', async () => {
      store.loadResult = async () => ({ state: stateOf({ a: 'stored' }), version: '3' });

      const room = await registry.getOrLoad('board-1');

      expect(elementsOf(room.doc)).toEqual({ a: 'stored' });
      expect(store.loads).toEqual(['board-1']);
    });

    it('starts an empty room for a board without a stored document', async () => {
      const room = await registry.getOrLoad('new-board');

      expect(elementsOf(room.doc)).toEqual({});
    });

    it('loads once when several connections open a board at the same time', async () => {
      store.loadResult = () => new Promise((resolve) => setTimeout(() => resolve(null), 50));

      const rooms = Promise.all([
        registry.getOrLoad('b'),
        registry.getOrLoad('b'),
        registry.getOrLoad('b'),
      ]);
      await vi.advanceTimersByTimeAsync(60);
      const [first, second, third] = await rooms;

      expect(store.loads).toEqual(['b']);
      expect(second).toBe(first);
      expect(third).toBe(first);
    });

    it('rejects when the store cannot be reached, and tries again on the next connection', async () => {
      store.loadResult = async () => {
        throw new Error('backend down');
      };
      await expect(registry.getOrLoad('b')).rejects.toThrow('backend down');

      store.loadResult = async () => ({ state: stateOf({ a: 'back' }), version: '1' });
      const room = await registry.getOrLoad('b');

      expect(elementsOf(room.doc)).toEqual({ a: 'back' });
      expect(store.loads).toHaveLength(2);
    });

    it('does not save what it just loaded', async () => {
      store.loadResult = async () => ({ state: stateOf({ a: 'stored' }), version: '3' });
      await registry.getOrLoad('b');

      await vi.advanceTimersByTimeAsync(60_000);

      expect(store.saves).toHaveLength(0);
    });
  });

  describe('saving', () => {
    it('saveNow stores a changed room at once, does nothing for an unchanged or unknown one', async () => {
      const room = await registry.getOrLoad('b');
      room.doc.getMap('elements').set('a', '1');

      await registry.saveNow('b');

      expect(store.saves).toHaveLength(1);
      const saved = new Y.Doc();
      Y.applyUpdate(saved, store.saves[0].state);
      expect(elementsOf(saved)).toEqual({ a: '1' });
      await registry.saveNow('b'); // nothing changed since
      await registry.saveNow('not-open');
      expect(store.saves).toHaveLength(1);
      await vi.advanceTimersByTimeAsync(60_000); // the debounce timer was cancelled by the save
      expect(store.saves).toHaveLength(1);
    });

    it('saveNow answers true when stored or nothing is unsaved, false when the store failed', async () => {
      const room = await registry.getOrLoad('b');
      expect(await registry.saveNow('b')).toBe(true); // nothing changed
      expect(await registry.saveNow('not-open')).toBe(true);
      room.doc.getMap('elements').set('a', '1');
      store.saveResult = async () => {
        throw new Error('backend down');
      };

      expect(await registry.saveNow('b')).toBe(false);

      store.saveResult = async () => ({ saved: true, version: '2' });
      expect(await registry.saveNow('b')).toBe(true); // the retry-pending state is saved now
    });

    it('saveNow answers false when a save that is already running gives up', async () => {
      const room = await registry.getOrLoad('b');
      room.doc.getMap('elements').set('a', '1');
      let fail: (error: Error) => void = () => undefined;
      store.saveResult = () =>
        new Promise<SaveResult>((_, reject) => {
          fail = reject;
        });
      const running = registry.saveNow('b');
      await vi.advanceTimersByTimeAsync(0);
      const concurrent = registry.saveNow('b'); // waits for the save in flight
      await vi.advanceTimersByTimeAsync(0);

      fail(new DocumentRejectedError(404, 'Document store answered 404, expected 204'));

      expect(await running).toBe(false);
      expect(await concurrent).toBe(false);
    });

    it('saves a changed room once, a debounce after its last change, based on the loaded version', async () => {
      store.loadResult = async () => ({ state: stateOf({ a: '1' }), version: '7' });
      const room = await registry.getOrLoad('b');

      room.doc.getMap('elements').set('b', '2');
      await vi.advanceTimersByTimeAsync(600);
      room.doc.getMap('elements').set('c', '3'); // restarts the debounce
      await vi.advanceTimersByTimeAsync(600);
      expect(store.saves).toHaveLength(0);
      await vi.advanceTimersByTimeAsync(500);

      expect(store.saves).toHaveLength(1);
      expect(store.saves[0].baseVersion).toBe('7');
      const saved = new Y.Doc();
      Y.applyUpdate(saved, store.saves[0].state);
      expect(elementsOf(saved)).toEqual({ a: '1', b: '2', c: '3' });
    });

    it('saves at the latest after the maximum wait while changes keep coming', async () => {
      const room = await registry.getOrLoad('b');

      for (let i = 0; i < 12; i++) {
        room.doc.getMap('elements').set(`k${i}`, 'v');
        await vi.advanceTimersByTimeAsync(500); // never quiet for a full debounce
      }

      expect(store.saves.length).toBeGreaterThanOrEqual(1);
    });

    it('saves a board without a stored document with no base version, then builds on the saved one', async () => {
      const room = await registry.getOrLoad('b');

      room.doc.getMap('elements').set('a', '1');
      await vi.advanceTimersByTimeAsync(1_100);
      room.doc.getMap('elements').set('b', '2');
      await vi.advanceTimersByTimeAsync(1_100);

      expect(store.saves.map((save) => save.baseVersion)).toEqual([null, '1']);
    });

    it('merges what another instance saved first and saves the union', async () => {
      const room = await registry.getOrLoad('b');
      let attempt = 0;
      store.saveResult = async () =>
        ++attempt === 1
          ? {
              saved: false,
              current: { state: stateOf({ other: 'from another instance' }), version: '5' },
            }
          : { saved: true, version: '6' };

      room.doc.getMap('elements').set('mine', 'local');
      await vi.advanceTimersByTimeAsync(1_100);

      expect(store.saves.map((save) => save.baseVersion)).toEqual([null, '5']);
      expect(elementsOf(room.doc)).toEqual({ mine: 'local', other: 'from another instance' });
      const saved = new Y.Doc();
      Y.applyUpdate(saved, store.saves[1].state);
      expect(elementsOf(saved)).toEqual({ mine: 'local', other: 'from another instance' });
    });

    it('retries a failed save with a growing delay and keeps the room until it works', async () => {
      const room = await registry.getOrLoad('b');
      let attempt = 0;
      store.saveResult = async () => {
        if (++attempt <= 2) throw new Error('backend down');
        return { saved: true, version: '1' };
      };

      room.doc.getMap('elements').set('a', '1');
      await vi.advanceTimersByTimeAsync(1_100); // first attempt fails
      expect(store.saves).toHaveLength(1);
      await vi.advanceTimersByTimeAsync(500); // retry after retryBaseMs fails
      expect(store.saves).toHaveLength(2);
      await vi.advanceTimersByTimeAsync(800); // not yet: the delay doubled to 1000 ms
      expect(store.saves).toHaveLength(2);
      await vi.advanceTimersByTimeAsync(300);

      expect(store.saves).toHaveLength(3);
      expect(await registry.getOrLoad('b')).toBe(room);
    });

    describe('telling the clients that the save keeps failing (#1091)', () => {
      const client = () =>
        ({ readyState: 1, OPEN: 1, send: vi.fn(), close: vi.fn() }) as unknown as WebSocket;
      const states = (socket: WebSocket): unknown[] =>
        vi
          .mocked(socket.send)
          .mock.calls.map(([data]) => decoding.createDecoder(data as Uint8Array))
          .filter((decoder) => decoding.readVarUint(decoder) === MESSAGE_SAVE_STATE)
          .map((decoder) => JSON.parse(decoding.readVarString(decoder)) as unknown);

      /** A room with one client whose first `failures` save attempts fail; attempt `n` starts with {@link attempt}. */
      async function failing(failures: number) {
        const room = await registry.getOrLoad('b');
        const socket = client();
        room.clients.add(socket);
        let attempts = 0;
        store.saveResult = async () => {
          if (++attempts <= failures) throw new Error('backend down');
          return { saved: true, version: String(attempts) };
        };
        room.doc.getMap('elements').set('a', '1');
        return { room, socket };
      }
      // The debounce, then retries after 500, 1000, 2000 and 4000 ms.
      const FIRST = 1_000;
      const RETRY = [500, 1_000, 2_000, 4_000];
      const attempts = async (count: number) => {
        await vi.advanceTimersByTimeAsync(FIRST);
        for (const delay of RETRY.slice(0, count - 1)) await vi.advanceTimersByTimeAsync(delay);
      };

      it('tells nothing before the third attempt in a row, then once', async () => {
        const { socket } = await failing(Infinity);

        await attempts(2);
        expect(store.saves).toHaveLength(2);
        expect(states(socket)).toEqual([]);
        await vi.advanceTimersByTimeAsync(1_000);
        expect(store.saves).toHaveLength(3);
        expect(states(socket)).toEqual([{ failing: true }]);
        await vi.advanceTimersByTimeAsync(2_000);
        await vi.advanceTimersByTimeAsync(4_000);

        expect(store.saves).toHaveLength(5);
        expect(states(socket)).toEqual([{ failing: true }]);
      });

      it('tells once that saving works again', async () => {
        const { room, socket } = await failing(3);

        await attempts(4);
        expect(states(socket)).toEqual([{ failing: true }, { failing: false }]);
        room.doc.getMap('elements').set('a', '2');
        await vi.advanceTimersByTimeAsync(1_000);

        expect(states(socket)).toEqual([{ failing: true }, { failing: false }]);
        expect(room.saveFailing).toBe(false);
      });

      it.each([1, 2])(
        'tells nothing when %i failed attempts are followed by a success',
        async (n) => {
          const { socket } = await failing(n);

          await attempts(n + 1);

          expect(store.saves).toHaveLength(n + 1);
          expect(states(socket)).toEqual([]);
        },
      );

      it('keeps the count and the next attempt when the message cannot be sent', async () => {
        const { socket } = await failing(Infinity);
        vi.mocked(socket.send).mockImplementation((data) => {
          const decoder = decoding.createDecoder(data as Uint8Array);
          if (decoding.readVarUint(decoder) === MESSAGE_SAVE_STATE) throw new Error('socket broke');
        });

        await attempts(4);

        expect(store.saves).toHaveLength(4);
      });
    });

    it('counts saves, failed saves and the size of the saved state', async () => {
      const metrics = new SaveMetrics();
      registry = new YjsRoomRegistry(fakePresence(), store, inertDocumentRelay(), OPTIONS, metrics);
      const room = await registry.getOrLoad('b');
      let attempt = 0;
      store.saveResult = async () => {
        if (++attempt === 1) throw new Error('backend down');
        return { saved: true, version: '1' };
      };

      room.doc.getMap('elements').set('a', '1');
      await vi.advanceTimersByTimeAsync(1_100); // fails
      await vi.advanceTimersByTimeAsync(1_100); // retried, works

      const text = await metrics.registry.metrics();
      expect(text).toContain('elysion_realtime_document_save_failures_total 1');
      expect(text).toContain('elysion_realtime_document_saves_total 1');
      expect(text).toContain('elysion_realtime_document_size_bytes_count 1');
    });

    it('flush saves a changed room immediately and does nothing for an unchanged one', async () => {
      const room = await registry.getOrLoad('b');
      await registry.flush(room);
      expect(store.saves).toHaveLength(0);

      room.doc.getMap('elements').set('a', '1');
      await registry.flush(room);

      expect(store.saves).toHaveLength(1);
      await vi.advanceTimersByTimeAsync(10_000);
      expect(store.saves).toHaveLength(1); // the debounce timer was cancelled
    });

    it('saves unsaved rooms when the module is destroyed', async () => {
      const room = await registry.getOrLoad('b');
      room.doc.getMap('elements').set('a', '1');

      await registry.onModuleDestroy();

      expect(store.saves).toHaveLength(1);
    });
  });

  describe('unloading idle rooms', () => {
    const connect = (room: { clients: Set<WebSocket> }) => {
      const socket = { readyState: 1, OPEN: 1, send: vi.fn() } as unknown as WebSocket;
      room.clients.add(socket);
      return () => room.clients.delete(socket);
    };

    it('saves a room whose last client left and unloads it after the grace period', async () => {
      const presence = fakePresence();
      registry = new YjsRoomRegistry(presence, store, inertDocumentRelay(), OPTIONS);
      const room = await registry.getOrLoad('b');
      const leave = connect(room);
      room.doc.getMap('elements').set('a', '1');
      leave();

      await registry.release(room);
      expect(store.saves).toHaveLength(1); // saved at once
      await vi.advanceTimersByTimeAsync(9_000);
      expect(presence.unsubscribe).not.toHaveBeenCalled(); // still inside the grace period
      await vi.advanceTimersByTimeAsync(1_500);

      expect(presence.unsubscribe).toHaveBeenCalledWith('b');
      const again = await registry.getOrLoad('b'); // comes from the store, not from memory
      expect(again).not.toBe(room);
      expect(store.loads).toEqual(['b', 'b']);
    });

    it('keeps the room when a client connects during the grace period', async () => {
      const room = await registry.getOrLoad('b');
      const leave = connect(room);
      leave();
      await registry.release(room);

      await vi.advanceTimersByTimeAsync(5_000);
      expect(await registry.getOrLoad('b')).toBe(room);
      connect(room);
      await vi.advanceTimersByTimeAsync(60_000);

      expect(await registry.getOrLoad('b')).toBe(room);
      expect(store.loads).toEqual(['b']);
    });

    it('does not unload a room that has clients again when the timer fires', async () => {
      const room = await registry.getOrLoad('b');
      connect(room)();
      await registry.release(room);
      connect(room); // joined without going through getOrLoad

      await vi.advanceTimersByTimeAsync(60_000);

      expect(await registry.getOrLoad('b')).toBe(room);
    });

    it('keeps the content while the final save keeps failing, and unloads once it works', async () => {
      const presence = fakePresence();
      registry = new YjsRoomRegistry(presence, store, inertDocumentRelay(), OPTIONS);
      const room = await registry.getOrLoad('b');
      connect(room)();
      room.doc.getMap('elements').set('a', 'precious');
      let failing = true;
      store.saveResult = async () => {
        if (failing) throw new Error('backend down');
        return { saved: true, version: '1' };
      };
      await registry.release(room);

      await vi.advanceTimersByTimeAsync(35_000); // several grace periods with the backend down
      expect(presence.unsubscribe).not.toHaveBeenCalled(); // still in memory, nothing lost
      failing = false;
      await vi.advanceTimersByTimeAsync(30_000);

      expect(presence.unsubscribe).toHaveBeenCalledWith('b');
      const saved = new Y.Doc();
      Y.applyUpdate(saved, store.saves.at(-1)!.state);
      expect(elementsOf(saved)).toEqual({ a: 'precious' });
    });

    describe('a save that can never work (#774)', () => {
      const connectClosing = (room: { clients: Set<WebSocket> }) => {
        const close = vi.fn(() => room.clients.delete(socket));
        const socket = { readyState: 1, OPEN: 1, send: vi.fn(), close } as unknown as WebSocket;
        room.clients.add(socket);
        return close;
      };

      it('gives up on a board that is gone: no more retries, the sockets are closed with 4403, the room is unloaded', async () => {
        const presence = fakePresence();
        registry = new YjsRoomRegistry(presence, store, inertDocumentRelay(), OPTIONS);
        const room = await registry.getOrLoad('b');
        const close = connectClosing(room);
        store.saveResult = async () => {
          throw new DocumentRejectedError(404, 'Document store answered 404, expected 204');
        };

        room.doc.getMap('elements').set('a', '1');
        await vi.advanceTimersByTimeAsync(1_100);
        expect(close).toHaveBeenCalledWith(4403, expect.any(String));
        await registry.release(room);
        await vi.advanceTimersByTimeAsync(120_000);

        expect(store.saves).toHaveLength(1); // not retried
        expect(presence.unsubscribe).toHaveBeenCalledWith('b'); // unloaded
      });

      it('gives up on a state the store refuses as too large, the same way', async () => {
        const room = await registry.getOrLoad('b');
        const close = connectClosing(room);
        store.saveResult = async () => {
          throw new DocumentRejectedError(413, 'Document store answered 413, expected 204');
        };

        room.doc.getMap('elements').set('a', '1');
        await vi.advanceTimersByTimeAsync(1_100);
        await vi.advanceTimersByTimeAsync(60_000);

        expect(store.saves).toHaveLength(1);
        expect(close).toHaveBeenCalled();
      });

      it('keeps retrying other failures while somebody is connected', async () => {
        const room = await registry.getOrLoad('b');
        const close = connectClosing(room);
        store.saveResult = async () => {
          throw new Error('backend down');
        };

        room.doc.getMap('elements').set('a', '1');
        await vi.advanceTimersByTimeAsync(600_000);

        expect(store.saves.length).toBeGreaterThan(20);
        expect(close).not.toHaveBeenCalled();
        expect(await registry.getOrLoad('b')).toBe(room);
      });

      it('gives up on a room nobody has open after a cap of failed saves, and unloads it', async () => {
        const presence = fakePresence();
        registry = new YjsRoomRegistry(presence, store, inertDocumentRelay(), {
          ...OPTIONS,
          maxFailuresWithoutClients: 5,
        });
        const room = await registry.getOrLoad('b');
        store.saveResult = async () => {
          throw new Error('backend down');
        };
        room.doc.getMap('elements').set('a', 'lost');
        await registry.release(room);

        await vi.advanceTimersByTimeAsync(120_000);

        expect(store.saves).toHaveLength(5);
        expect(presence.unsubscribe).toHaveBeenCalledWith('b');
      });
    });

    it('does not unload anything while a client is still connected', async () => {
      const presence = fakePresence();
      registry = new YjsRoomRegistry(presence, store, inertDocumentRelay(), OPTIONS);
      const room = await registry.getOrLoad('b');
      connect(room);

      await vi.advanceTimersByTimeAsync(120_000);

      expect(await registry.getOrLoad('b')).toBe(room);
      expect(presence.unsubscribe).not.toHaveBeenCalled();
    });
  });

  it('round-trips through the in-memory store: a second registry sees what the first saved', async () => {
    const shared = new InMemoryDocumentStore();
    const first = new YjsRoomRegistry(fakePresence(), shared, inertDocumentRelay(), OPTIONS);
    const room = await first.getOrLoad('b');
    room.doc.getMap('elements').set('a', 'kept');
    await first.flush(room);

    const second = await new YjsRoomRegistry(
      fakePresence(),
      shared,
      inertDocumentRelay(),
      OPTIONS,
    ).getOrLoad('b');

    expect(elementsOf(second.doc)).toEqual({ a: 'kept' });
  });
});
