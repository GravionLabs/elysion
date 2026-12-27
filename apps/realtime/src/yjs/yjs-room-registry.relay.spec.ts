import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as Y from 'yjs';
import type { Redis } from 'ioredis';
import type { WebSocket } from 'ws';
import { DocumentRelay } from '../document/document-relay.js';
import { InMemoryDocumentStore } from '../persistence/in-memory-document-store.js';
import type { PresenceRelay } from '../presence/presence-relay.js';
import { FakeRedisBus, FakeRedisClient } from '../testing/fake-redis.js';
import { type PersistenceOptions, type YjsRoom, YjsRoomRegistry } from './yjs-room-registry.js';

const OPTIONS = { saveDebounceMs: 1_000, saveMaxWaitMs: 5_000, evictAfterMs: 60_000 };

function fakePresence(): PresenceRelay {
  return {
    recordState: vi.fn().mockResolvedValue(undefined),
    removeState: vi.fn().mockResolvedValue(undefined),
    publish: vi.fn().mockResolvedValue(undefined),
    subscribe: vi.fn().mockResolvedValue(undefined),
    unsubscribe: vi.fn().mockResolvedValue(undefined),
    snapshot: vi.fn().mockResolvedValue([]),
  } as unknown as PresenceRelay;
}

/** One `realtime` instance: its own registry and relay connections, sharing Valkey (the bus) and the store. */
function instance(
  bus: FakeRedisBus,
  store: InMemoryDocumentStore,
  options: Partial<PersistenceOptions> = {},
) {
  const pub = new FakeRedisClient(bus);
  const sub = new FakeRedisClient(bus);
  const relay = new DocumentRelay(pub as unknown as Redis, sub as unknown as Redis);
  const registry = new YjsRoomRegistry(fakePresence(), store, relay, { ...OPTIONS, ...options });
  return { registry, pub, sub };
}

const elements = (doc: Y.Doc) => doc.getMap('elements').toJSON();
const settle = () => vi.advanceTimersByTimeAsync(0);

describe('YjsRoomRegistry document relay', () => {
  let bus: FakeRedisBus;
  let store: InMemoryDocumentStore;

  beforeEach(() => {
    vi.useFakeTimers();
    bus = new FakeRedisBus();
    store = new InMemoryDocumentStore();
  });
  afterEach(() => vi.useRealTimers());

  it('shows a change made on one instance in the same board on another', async () => {
    const a = instance(bus, store);
    const b = instance(bus, store);
    const roomA = await a.registry.getOrLoad('board');
    const roomB = await b.registry.getOrLoad('board');
    await settle();

    roomA.doc.getMap('elements').set('rect', 'drawn on A');
    await settle();

    expect(elements(roomB.doc)).toEqual({ rect: 'drawn on A' });
  });

  it('sends a relayed change on to the clients of the receiving instance', async () => {
    const a = instance(bus, store);
    const b = instance(bus, store);
    const roomA = await a.registry.getOrLoad('board');
    const roomB = await b.registry.getOrLoad('board');
    const socket = { readyState: 1, OPEN: 1, send: vi.fn() } as unknown as WebSocket;
    roomB.clients.add(socket);
    await settle();

    roomA.doc.getMap('elements').set('rect', 'drawn on A');
    await settle();

    expect(socket.send).toHaveBeenCalledTimes(1);
  });

  it('publishes a change once and does not bounce it between the instances', async () => {
    const a = instance(bus, store);
    const b = instance(bus, store);
    const roomA = await a.registry.getOrLoad('board');
    await b.registry.getOrLoad('board');
    await settle();
    const publish = vi.spyOn(bus, 'publish');

    roomA.doc.getMap('elements').set('rect', 'once');
    await settle();

    expect(publish.mock.calls.filter(([channel]) => channel === 'elysion:doc:board')).toHaveLength(
      1,
    );
  });

  it('lets only the instance that got the change from a client save it', async () => {
    const a = instance(bus, store);
    const b = instance(bus, store);
    const roomA = await a.registry.getOrLoad('board');
    await b.registry.getOrLoad('board');
    await settle();
    const save = vi.spyOn(store, 'save');

    roomA.doc.getMap('elements').set('rect', 'x');
    await vi.advanceTimersByTimeAsync(2_000);

    expect(save).toHaveBeenCalledTimes(1);
  });

  it('brings an instance that starts following a board up to date with changes the store does not have yet', async () => {
    const a = instance(bus, store);
    const roomA = await a.registry.getOrLoad('board');
    roomA.doc.getMap('elements').set('rect', 'unsaved on A'); // inside the debounce window: not in the store

    const b = instance(bus, store);
    const roomB = await b.registry.getOrLoad('board'); // loads the stale stored state, then says hello
    await settle();

    expect(elements(roomB.doc)).toEqual({ rect: 'unsaved on A' });
  });

  it('heals changes missed during a Valkey outage, in both directions, when the connection returns', async () => {
    const a = instance(bus, store);
    const b = instance(bus, store);
    const roomA = await a.registry.getOrLoad('board');
    const roomB = await b.registry.getOrLoad('board');
    await settle();

    // B's subscription is down: it hears nothing, while both sides keep editing.
    const channels = new Set(b.sub.subscribedChannels);
    b.sub.subscribedChannels.clear();
    roomA.doc.getMap('elements').set('onlyA', 1);
    roomB.doc.getMap('elements').set('onlyB', 2);
    await settle();
    expect(elements(roomB.doc)).toEqual({ onlyB: 2 });

    // Valkey is back: ioredis resubscribes and reports ready again.
    for (const channel of channels) b.sub.subscribedChannels.add(channel);
    b.sub.emit('ready'); // first 'ready' of the fake: the relay only reports later ones...
    b.sub.emit('ready');
    await settle();

    expect(elements(roomA.doc)).toEqual({ onlyA: 1, onlyB: 2 });
    expect(elements(roomB.doc)).toEqual({ onlyA: 1, onlyB: 2 });
  });

  it('keeps working on its own when publishing fails, and saves the change', async () => {
    const a = instance(bus, store);
    const roomA = await a.registry.getOrLoad('board');
    a.pub.publish = async () => {
      throw new Error('valkey down');
    };

    roomA.doc.getMap('elements').set('rect', 'still saved');
    await vi.advanceTimersByTimeAsync(2_000);

    expect(elements(roomA.doc)).toEqual({ rect: 'still saved' });
    expect(store.documents.has('board')).toBe(true);
  });

  it('stops following the board when its room is unloaded', async () => {
    const a = instance(bus, store);
    const b = instance(bus, store);
    const roomA = await a.registry.getOrLoad('board');
    const roomB = await b.registry.getOrLoad('board');
    await settle();

    await b.registry.release(roomB);
    await vi.advanceTimersByTimeAsync(61_000);
    expect(b.sub.subscribedChannels.has('elysion:doc:board')).toBe(false);
    roomA.doc.getMap('elements').set('late', 1);
    await settle();

    expect(elements(roomB.doc)).toEqual({}); // the unloaded room did not receive it
  });
});

describe('YjsRoomRegistry storing what another instance holds (#1074)', () => {
  /** An instance that dies before it saves: its own debounce never comes. */
  const NEVER_SAVES = { saveDebounceMs: 10_000_000, saveMaxWaitMs: 10_000_000 };
  let bus: FakeRedisBus;
  let store: InMemoryDocumentStore;

  beforeEach(() => {
    vi.useFakeTimers();
    bus = new FakeRedisBus();
    store = new InMemoryDocumentStore();
  });
  afterEach(() => vi.useRealTimers());

  const stored = () => {
    const doc = new Y.Doc();
    const document = store.documents.get('board');
    if (document) Y.applyUpdate(doc, document.state);
    return elements(doc);
  };
  const version = () => store.documents.get('board')?.version;

  /** A client edits on A, the edit is relayed to B, and A has not saved it. */
  async function editedOnA() {
    const a = instance(bus, store, NEVER_SAVES);
    const b = instance(bus, store);
    const roomA = await a.registry.getOrLoad('board');
    const roomB = await b.registry.getOrLoad('board');
    await settle();
    roomA.doc.getMap('elements').set('rect', 'drawn on A');
    await settle();
    return { a, b, roomA, roomB };
  }

  async function leave(registry: YjsRoomRegistry, room: YjsRoom) {
    await registry.release(room);
    await vi.advanceTimersByTimeAsync(61_000);
  }

  it('saveNow on an instance with the board open stores the relayed updates', async () => {
    const { b } = await editedOnA();

    expect(await b.registry.saveNow('board')).toBe(true);

    expect(stored()).toEqual({ rect: 'drawn on A' });
  });

  it('saveNow on an instance without the board gets the state of the others, stores it and unloads again', async () => {
    await editedOnA();
    const c = instance(bus, store);

    const saved = c.registry.saveNow('board');
    await settle();

    expect(await saved).toBe(true);
    expect(stored()).toEqual({ rect: 'drawn on A' });
    await vi.advanceTimersByTimeAsync(61_000);
    expect(c.registry.stats().rooms).toBe(0);
  });

  it('waits for every instance that has the board, also for concurrent calls', async () => {
    const a = instance(bus, store, NEVER_SAVES);
    const b = instance(bus, store, NEVER_SAVES);
    const roomA = await a.registry.getOrLoad('board');
    const roomB = await b.registry.getOrLoad('board');
    await settle();
    const cut = new Set(a.sub.subscribedChannels);
    a.sub.subscribedChannels.clear(); // A and B have not heard from each other
    b.sub.subscribedChannels.clear();
    roomA.doc.getMap('elements').set('onlyA', 1);
    roomB.doc.getMap('elements').set('onlyB', 2);
    for (const channel of cut) {
      a.sub.subscribedChannels.add(channel);
      b.sub.subscribedChannels.add(channel);
    }
    const c = instance(bus, store);

    const calls = Promise.all([c.registry.saveNow('board'), c.registry.saveNow('board')]);
    await settle();

    expect(await calls).toEqual([true, true]);
    expect(stored()).toEqual({ onlyA: 1, onlyB: 2 });
  });

  it('loads nothing for a board that no instance has open', async () => {
    const c = instance(bus, store);
    const load = vi.spyOn(store, 'load');

    expect(await c.registry.saveNow('board')).toBe(true);

    expect(load).not.toHaveBeenCalled();
  });

  it('answers false when the others do not answer in time, and asks again next time', async () => {
    const { a, b } = await editedOnA();
    const publish = a.pub.publish.bind(a.pub);
    const publishB = b.pub.publish.bind(b.pub);
    a.pub.publish = async () => 0; // A and B are stuck
    b.pub.publish = async () => 0;
    const c = instance(bus, store);

    for (let attempt = 0; attempt < 2; attempt++) {
      const saved = c.registry.saveNow('board');
      await vi.advanceTimersByTimeAsync(2_000);
      expect(await saved).toBe(false);
    }
    expect(store.documents.has('board')).toBe(false);

    a.pub.publish = publish;
    b.pub.publish = publishB;
    const saved = c.registry.saveNow('board');
    await settle();
    expect(await saved).toBe(true);
    expect(stored()).toEqual({ rect: 'drawn on A' });
  });

  it('answers false to every overlapping call when the catch-up fails', async () => {
    const { a, b } = await editedOnA();
    a.pub.publish = async () => 0; // neither peer answers
    b.pub.publish = async () => 0;
    const c = instance(bus, store);

    const first = c.registry.saveNow('board');
    await vi.advanceTimersByTimeAsync(100);
    const calls = Promise.all([first, c.registry.saveNow('board')]);
    await vi.advanceTimersByTimeAsync(2_000);

    expect(await calls).toEqual([false, false]);
  });

  it('subscribes again at the next call when the subscribe for the save failed', async () => {
    await editedOnA();
    const c = instance(bus, store);
    const down = vi.spyOn(c.sub, 'subscribe').mockRejectedValue(new Error('valkey down'));
    expect(await c.registry.saveNow('board')).toBe(false);
    down.mockRestore();

    const saved = c.registry.saveNow('board');
    await settle();

    expect(await saved).toBe(true);
    expect(stored()).toEqual({ rect: 'drawn on A' });
  });

  it('subscribes again and asks the others when the subscribe at the load failed', async () => {
    await editedOnA();
    const c = instance(bus, store);
    vi.spyOn(c.sub, 'subscribe').mockRejectedValueOnce(new Error('valkey down'));
    await c.registry.getOrLoad('board');
    await settle();

    const saved = c.registry.saveNow('board');
    await settle();

    expect(await saved).toBe(true);
    expect(stored()).toEqual({ rect: 'drawn on A' });
  });

  it('does not count an ack that names more than the room has received', async () => {
    const { a, b } = await editedOnA();
    a.pub.publish = async () => 0; // neither peer answers
    b.pub.publish = async () => 0;
    const c = instance(bus, store);
    const ahead = new Y.Doc();
    ahead.getMap('elements').set('not sent', 1);

    const saved = c.registry.saveNow('board');
    await settle();
    // Acks that answer somebody else's hello, sent before the state they name has arrived.
    for (const from of ['x', 'y']) {
      const data = Buffer.from(Y.encodeStateVector(ahead)).toString('base64');
      bus.publish('elysion:doc:board', JSON.stringify({ from, type: 'hello-ack', data }));
    }
    await vi.advanceTimersByTimeAsync(2_000);

    expect(await saved).toBe(false);
  });

  it('answers false when Valkey or the store fails', async () => {
    await editedOnA();
    const c = instance(bus, store);
    vi.spyOn(c.pub, 'pubsub').mockRejectedValueOnce(new Error('valkey down'));
    expect(await c.registry.saveNow('board')).toBe(false);

    vi.spyOn(store, 'load').mockRejectedValueOnce(new Error('backend down'));
    expect(await c.registry.saveNow('board')).toBe(false);

    vi.spyOn(store, 'save').mockRejectedValueOnce(new Error('backend down'));
    const saved = c.registry.saveNow('board');
    await settle();
    expect(await saved).toBe(false);
  });

  it('stores what a dead instance left when the last client leaves and the room is unloaded', async () => {
    const { b, roomB } = await editedOnA(); // A never saves

    await b.registry.release(roomB);
    expect(store.documents.has('board')).toBe(false); // release alone does not
    await vi.advanceTimersByTimeAsync(61_000);

    expect(stored()).toEqual({ rect: 'drawn on A' });
    expect(b.registry.stats().rooms).toBe(0);
  });

  it('stores the relayed updates at the shutdown', async () => {
    const { b } = await editedOnA();

    await b.registry.onModuleDestroy();

    expect(stored()).toEqual({ rect: 'drawn on A' });
  });

  it('writes nothing when the store has the relayed updates already', async () => {
    const a = instance(bus, store);
    const b = instance(bus, store);
    const roomA = await a.registry.getOrLoad('board');
    const roomB = await b.registry.getOrLoad('board');
    await settle();
    roomA.doc.getMap('elements').set('rect', 'x');
    roomA.doc.getMap('elements').delete('rect');
    roomA.doc.getMap('elements').set('kept', 'y');
    await vi.advanceTimersByTimeAsync(2_000);
    expect(version()).toBe(1);
    const save = vi.spyOn(store, 'save');

    expect(await b.registry.saveNow('board')).toBe(true);
    await leave(b.registry, roomB);

    expect(save).not.toHaveBeenCalled();
    expect(version()).toBe(1);
  });

  it('builds on the stored version when the store lacks only part of it', async () => {
    const a = instance(bus, store);
    const b = instance(bus, store);
    const roomA = await a.registry.getOrLoad('board');
    await b.registry.getOrLoad('board');
    await settle();
    roomA.doc.getMap('elements').set('first', 1);
    await vi.advanceTimersByTimeAsync(2_000); // stored as version 1; B still holds none
    roomA.doc.getMap('elements').set('second', 2);
    await settle();
    const save = vi.spyOn(store, 'save');

    expect(await b.registry.saveNow('board')).toBe(true);

    expect(save).toHaveBeenCalledTimes(1);
    expect(version()).toBe(2);
    expect(stored()).toEqual({ first: 1, second: 2 });
  });

  it('stores nothing of a copy whose stored document is of another generation', async () => {
    const { b, roomB } = await editedOnA();
    const rebuilt = new Y.Doc();
    rebuilt.getMap('meta').set('generation', 'new');
    await store.save('board', Y.encodeStateAsUpdate(rebuilt), null);
    const save = vi.spyOn(store, 'save');

    expect(await b.registry.saveNow('board')).toBe(true);
    await leave(b.registry, roomB);

    expect(save).not.toHaveBeenCalled();
    expect(elements(roomB.doc)).toEqual({ rect: 'drawn on A' });
    expect(b.registry.stats().rooms).toBe(0);
  });

  it('drops an idle copy with relayed updates on a reset', async () => {
    const { a, b } = await editedOnA();

    await a.pub.publish(
      'elysion:doc:board',
      JSON.stringify({ from: 'another', type: 'reset', data: '' }),
    );
    await settle();

    expect(b.registry.stats().rooms).toBe(0);
  });

  it('stores nothing when a reset drops the idle copy while it is compared with the store', async () => {
    const { a, b, roomB } = await editedOnA();
    let answer: () => void = () => undefined;
    vi.spyOn(store, 'load').mockImplementationOnce(
      () => new Promise((resolve) => (answer = () => resolve(null))),
    );
    const save = vi.spyOn(store, 'save');
    await leave(b.registry, roomB);

    await a.pub.publish(
      'elysion:doc:board',
      JSON.stringify({ from: 'another', type: 'reset', data: '' }),
    );
    expect(b.registry.stats().rooms).toBe(0);
    answer();
    await settle();

    expect(save).not.toHaveBeenCalled();
  });

  it('keeps the room when the save before the unload fails, and gives up at the usual limit', async () => {
    const a = instance(bus, store, NEVER_SAVES);
    const b = instance(bus, store, { maxFailuresWithoutClients: 2 });
    const roomA = await a.registry.getOrLoad('board');
    const roomB = await b.registry.getOrLoad('board');
    await settle();
    roomA.doc.getMap('elements').set('rect', 'x');
    await settle();
    const save = vi.spyOn(store, 'save').mockRejectedValue(new Error('backend down'));

    await leave(b.registry, roomB);
    expect(save).toHaveBeenCalledTimes(1);
    expect(b.registry.stats().rooms).toBe(1);
    await vi.advanceTimersByTimeAsync(180_000);

    expect(save).toHaveBeenCalledTimes(2);
    expect(b.registry.stats().rooms).toBe(0);
  });

  it('keeps the room after a failed save before the unload and stores it at the next try', async () => {
    const { b, roomB } = await editedOnA();
    vi.spyOn(store, 'save').mockRejectedValueOnce(new Error('backend down'));

    await leave(b.registry, roomB);
    expect(b.registry.stats().rooms).toBe(1);
    await vi.advanceTimersByTimeAsync(61_000);

    expect(stored()).toEqual({ rect: 'drawn on A' });
    expect(b.registry.stats().rooms).toBe(0);
  });
});
