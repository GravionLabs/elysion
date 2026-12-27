import 'fake-indexeddb/auto';
import { IndexeddbPersistence } from 'y-indexeddb';
import * as Y from 'yjs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  OfflineWork,
  type OfflineState,
  clearAllOfflineStores,
  resetIndexedDbProbe,
  storeName,
} from './offline-work';

const SERVER = { server: true };

async function databases(): Promise<string[]> {
  return ((await indexedDB.databases()) ?? [])
    .map((database) => database.name ?? '')
    .filter((name) => name.startsWith('elysion-board:'));
}

const open: OfflineWork[] = [];
const settle = () => new Promise((resolve) => setTimeout(resolve, 20));

function make(overrides: { boardId?: string; canWrite?: boolean; doc?: Y.Doc } = {}) {
  const doc = overrides.doc ?? new Y.Doc();
  const states: OfflineState[] = [];
  const discarded = vi.fn();
  const access = { canWrite: overrides.canWrite ?? true };
  const failing: boolean[] = [];
  const work = new OfflineWork({
    doc,
    boardId: overrides.boardId ?? 'b1',
    serverOrigin: () => SERVER,
    canWrite: () => access.canWrite,
    onChange: (state) => states.push(state),
    onSaveFailingChange: (value) => failing.push(value),
    onDiscarded: discarded,
    clearDelayMs: 10,
    now: () => 1000,
  });
  open.push(work);
  return { doc, work, states, discarded, access, failing };
}

describe('OfflineWork', () => {
  beforeEach(async () => {
    for (const work of open.splice(0)) work.destroy();
    localStorage.clear();
    resetIndexedDbProbe();
    await clearAllOfflineStores();
  });

  afterEach(async () => {
    for (const work of open.splice(0)) work.destroy(); // closes the databases, so they can be deleted
    await settle();
    await clearAllOfflineStores();
  });

  it('keeps nothing before the board was loaded once', async () => {
    const { work, states } = make();

    work.disconnected();
    await settle();

    expect(states).toEqual([]);
    expect(await databases()).toEqual([]);
  });

  it('reports the outage and counts the changes made during it, not those of the server', async () => {
    const { doc, work, states } = make();
    await work.synced('g1');

    work.disconnected();
    doc.getMap('elements').set('a', 1);
    doc.transact(() => doc.getMap('elements').set('b', 2), SERVER);
    doc.getMap('elements').set('c', 3);

    expect(states[0]).toEqual({ offline: true, since: 1000, pending: 0, stored: false, sent: 0 });
    expect(work.pending).toBe(2);
    expect(states.at(-1)).toMatchObject({ offline: true, pending: 2 });
  });

  it('stores the document while offline, and a tab opened later gets it back after the first sync', async () => {
    const first = make();
    await first.work.synced('g1');
    first.work.disconnected();
    first.doc.getMap('elements').set('sticky', 'Hello');
    await settle();
    // The database is created asynchronously: wait for it instead of hoping a fixed delay is long enough.
    await vi.waitFor(async () => expect(await databases()).toEqual([storeName('b1', 'g1')]));
    first.work.destroy(); // the tab is closed

    const second = make();
    await second.work.synced('g1');

    expect(second.doc.getMap('elements').get('sticky')).toBe('Hello');
    expect(second.discarded).not.toHaveBeenCalled();
  });

  /** What a closed tab leaves behind: one change made during an outage. */
  async function leaveWork(): Promise<void> {
    const first = make();
    await first.work.synced('g1');
    first.work.disconnected();
    first.doc.getMap('elements').set('sticky', 'Hello');
    await vi.waitFor(async () => expect(await databases()).toEqual([storeName('b1', 'g1')]));
    await settle();
    first.work.destroy();
  }

  it('restores after a read-only first sync once the canvas may write, then removes the store', async () => {
    await leaveWork();
    const { doc, work, access } = make({ canWrite: false });
    await work.synced('g1');
    expect(doc.getMap('elements').get('sticky')).toBeUndefined();

    access.canWrite = true;
    await work.writable();

    expect(doc.getMap('elements').get('sticky')).toBe('Hello');
    await vi.waitFor(async () => expect(await databases()).toEqual([]));
  });

  it('keeps the restored store when the canvas may write only during an outage', async () => {
    await leaveWork();
    const { doc, work, access } = make({ canWrite: false });
    await work.synced('g1');
    work.disconnected();

    access.canWrite = true;
    await work.writable();
    await new Promise((resolve) => setTimeout(resolve, 60));

    expect(doc.getMap('elements').get('sticky')).toBe('Hello');
    expect(await databases()).toEqual([storeName('b1', 'g1')]);
  });

  it('applies the restored changes as changes of this device, so the sync client sends them', async () => {
    const first = make();
    await first.work.synced('g1');
    first.work.disconnected();
    first.doc.getMap('elements').set('x', 1);
    await settle();
    first.work.destroy();

    const doc = new Y.Doc();
    const origins: unknown[] = [];
    doc.on('update', (_update: Uint8Array, origin: unknown) => origins.push(origin));
    const second = make({ doc });
    await second.work.synced('g1');

    expect(origins.length).toBeGreaterThan(0);
    expect(origins).not.toContain(SERVER);
  });

  it('reports the way back with the number of changes sent, and removes the store', async () => {
    const { doc, work, states } = make();
    await work.synced('g1');
    work.disconnected();
    doc.getMap('elements').set('a', 1);
    doc.getMap('elements').set('b', 1);
    await settle();

    await work.synced('g1');

    expect(states.at(-1)).toMatchObject({ offline: false, since: null, pending: 0, sent: 2 });
    await vi.waitFor(async () => expect(await databases()).toEqual([]));
    expect(localStorage.getItem('elysion.offline-stores')).toBeNull();
  });

  it('keeps the store when the connection breaks again before it was removed', async () => {
    const { doc, work } = make();
    await work.synced('g1');
    work.disconnected();
    await settle();
    await work.synced('g1');
    work.disconnected(); // before the delay is over
    doc.getMap('elements').set('late', 1);
    await new Promise((resolve) => setTimeout(resolve, 60));

    await vi.waitFor(async () => expect(await databases()).toEqual([storeName('b1', 'g1')]));
  });

  it('throws away the store of another generation, with a message, and does not apply it', async () => {
    const first = make();
    await first.work.synced('g1');
    first.work.disconnected();
    first.doc.getMap('elements').set('old', 1);
    await settle();
    first.work.destroy();

    const second = make();
    await second.work.synced('g2');

    expect(second.doc.getMap('elements').get('old')).toBeUndefined();
    expect(second.discarded).toHaveBeenCalledTimes(1);
    expect(await databases()).toEqual([]);
  });

  it('leaves the stores of other boards alone', async () => {
    const other = make({ boardId: 'other' });
    await other.work.synced('g1');
    other.work.disconnected();
    other.doc.getMap('elements').set('x', 1);
    await settle();
    other.work.destroy();

    const mine = make();
    await mine.work.synced('g9');

    await vi.waitFor(async () => expect(await databases()).toEqual([storeName('other', 'g1')]));
    expect(mine.discarded).not.toHaveBeenCalled();
  });

  it('reports "stored" once the store is loaded, and keeps saying so while it stays attached', async () => {
    const { work, states } = make();
    await work.synced('g1');

    work.disconnected();
    expect(states.at(-1)).toMatchObject({ offline: true, stored: false });
    await vi.waitFor(() => expect(states.at(-1)).toMatchObject({ offline: true, stored: true }));

    await work.synced('g1');
    work.disconnected(); // before the store was removed
    expect(states.at(-1)).toMatchObject({ offline: true, stored: true });
  });

  it('says "not stored" again once the store was removed after the outage', async () => {
    const { work, states } = make();
    await work.synced('g1');
    work.disconnected();
    await vi.waitFor(() => expect(states.at(-1)).toMatchObject({ stored: true }));
    await work.synced('g1');
    await vi.waitFor(async () => expect(await databases()).toEqual([]));

    work.disconnected();

    expect(states.at(-1)).toMatchObject({ offline: true, stored: false });
  });

  it('ends the outage in its report when it is destroyed while offline', async () => {
    const { work, states } = make();
    await work.synced('g1');
    work.disconnected();

    work.destroy();

    expect(states.at(-1)).toMatchObject({ offline: false, since: null, pending: 0, sent: 0 });
  });

  it('stores nothing for a canvas that cannot write', async () => {
    const { doc, work, states } = make({ canWrite: false });
    await work.synced('g1');
    work.disconnected();
    doc.getMap('session').set('x', 1);
    await settle();

    expect(await databases()).toEqual([]);
    expect(states.at(-1)).toMatchObject({ offline: true, stored: false });
  });

  it('forgets the stores of a board whose document is out of date', async () => {
    const { doc, work } = make();
    await work.synced('g1');
    work.disconnected();
    doc.getMap('elements').set('a', 1);
    await settle();

    await work.stale();

    await vi.waitFor(async () => expect(await databases()).toEqual([]));
    expect(localStorage.getItem('elysion.offline-stores')).toBeNull();
  });

  it('reports "not stored" when IndexedDB cannot be used', async () => {
    const real = globalThis.indexedDB;
    // @ts-expect-error a browser without it
    delete globalThis.indexedDB;
    resetIndexedDbProbe();
    try {
      const { doc, work, states } = make();
      await work.synced('g1');
      work.disconnected();
      doc.getMap('elements').set('a', 1);
      await settle();

      expect(states.at(-1)).toMatchObject({ offline: true, pending: 1, stored: false });
      expect(states.every((state) => !state.stored)).toBe(true);
    } finally {
      globalThis.indexedDB = real;
      resetIndexedDbProbe();
    }
  });

  it('clears every store of the browser, for the logout', async () => {
    for (const id of ['b1', 'b2']) {
      const { doc, work } = make({ boardId: id });
      await work.synced('g1');
      work.disconnected();
      doc.getMap('elements').set('a', 1);
      await settle();
      work.destroy();
    }
    await vi.waitFor(async () => expect(await databases()).toHaveLength(2));

    await clearAllOfflineStores();

    expect(await databases()).toEqual([]);
    expect(localStorage.getItem('elysion.offline-stores')).toBeNull();
  });

  describe('while the save keeps failing (#1091)', () => {
    const pause = () => new Promise((resolve) => setTimeout(resolve, 60)); // past the clear delay
    const mirrored = () =>
      vi.waitFor(async () => expect(await databases()).toEqual([storeName('b1', 'g1')]));
    const gone = () => vi.waitFor(async () => expect(await databases()).toEqual([]));

    it('mirrors the document without reporting an outage, and clears it after the save worked', async () => {
      const { doc, work, states, failing } = make();
      await work.synced('g1');

      work.saveFailing(true);
      work.saveFailing(true);
      doc.getMap('elements').set('a', 1);
      await mirrored();
      await pause();

      expect(await databases()).toEqual([storeName('b1', 'g1')]);
      expect(states).toEqual([]);
      work.saveFailing(false);
      await gone();
      expect(failing).toEqual([true, false]);
    });

    it('stores nothing for a viewer', async () => {
      const { work, failing } = make({ canWrite: false });
      await work.synced('g1');

      work.saveFailing(true);
      await pause();

      expect(await databases()).toEqual([]);
      expect(failing).toEqual([true]);
    });

    it('mirrors for a canvas that was told before its first sync, with no store on the device yet', async () => {
      const { work } = make();

      work.saveFailing(true);
      await work.synced('g1');
      await pause();

      expect(await databases()).toEqual([storeName('b1', 'g1')]);
    });

    it('mirrors once a read-only canvas may write while the save fails', async () => {
      const { work, access } = make({ canWrite: false });
      work.saveFailing(true);
      await work.synced('g1');
      expect(await databases()).toEqual([]);

      access.canWrite = true;
      await work.writable();
      await pause();

      expect(await databases()).toEqual([storeName('b1', 'g1')]);
    });

    it('brings the changes of a closed tab back and keeps them through the sync until the save works', async () => {
      const first = make();
      await first.work.synced('g1');
      first.work.saveFailing(true);
      first.doc.getMap('elements').set('sticky', 'Hello');
      await mirrored();
      await settle();
      first.work.destroy();
      expect(first.failing).toEqual([true, false]);

      const second = make();
      second.work.saveFailing(true); // told at the admission, before the first sync
      await second.work.synced('g1');
      await pause();

      expect(second.doc.getMap('elements').get('sticky')).toBe('Hello');
      expect(await databases()).toEqual([storeName('b1', 'g1')]);
      second.work.saveFailing(false);
      await gone();
    });

    it('takes the state back when the connection drops, and keeps the store after a reconnect that is told again', async () => {
      const { work, failing } = make();
      await work.synced('g1');
      work.saveFailing(true);
      await mirrored();

      work.disconnected();
      expect(failing).toEqual([true, false]);
      work.saveFailing(true);
      await work.synced('g1');
      await pause();

      expect(await databases()).toEqual([storeName('b1', 'g1')]);
    });

    it('clears the store after a reconnect that is told of no failure', async () => {
      const { work } = make();
      await work.synced('g1');
      work.saveFailing(true);
      await mirrored();

      work.disconnected();
      await work.synced('g1');

      await gone();
      expect(localStorage.getItem('elysion.offline-stores')).toBeNull();
    });

    it('clears a store that was still being opened when the save worked again', async () => {
      const { work } = make();
      await work.synced('g1');

      work.saveFailing(true);
      work.saveFailing(false);
      await pause();

      await gone();
      expect(localStorage.getItem('elysion.offline-stores')).toBeNull();
    });

    it('keeps the new store when the save fails again while the old one is being removed', async () => {
      const { work } = make();
      await work.synced('g1');
      const clearData = IndexeddbPersistence.prototype.clearData;
      const spy = vi
        .spyOn(IndexeddbPersistence.prototype, 'clearData')
        .mockImplementationOnce(function (this: IndexeddbPersistence) {
          const removal = clearData.call(this);
          work.saveFailing(true);
          return removal;
        });
      work.saveFailing(true);
      await mirrored();

      work.saveFailing(false);
      await vi.waitFor(() => expect(spy).toHaveBeenCalled());
      await pause();

      expect(await databases()).toEqual([storeName('b1', 'g1')]);
      expect(localStorage.getItem('elysion.offline-stores')).toContain(storeName('b1', 'g1'));
      spy.mockRestore();
    });
  });
});
