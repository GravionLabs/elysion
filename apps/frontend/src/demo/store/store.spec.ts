import { IDBFactory, IDBObjectStore } from 'fake-indexeddb';
import type { DemoData } from './demo-data';
import { DEMO_DATA_VERSION } from './demo-data';
import type { DemoStore, FileChange, StoredFile } from './demo-store';
import { DEMO_DB_NAME, IndexedDbStore } from './indexed-db-store';
import { MemoryStore } from './memory-store';
import { openDemoStore } from './open-store';

const board = (name: string) => ({ id: name, name, createdAt: '', roomId: null, path: '' });
const seed = (): DemoData => ({
  version: DEMO_DATA_VERSION,
  boards: [board('seeded')],
  images: {},
  votings: {},
  snapshots: {},
  rooms: [],
  templates: [],
  members: [],
  roomGroups: [],
  invitations: [],
  history: [],
});
const names = (store: DemoStore) =>
  store.transaction('read', (data) => data.boards.map(({ name }) => name));
const add = (store: DemoStore, name: string) =>
  store.transaction('write', (data) => void data.boards.push(board(name)));

const file = (...bytes: number[]): StoredFile => ({
  type: 'image/png',
  bytes: new Uint8Array(bytes).buffer,
});
const change = (store: DemoStore, ...changes: FileChange[]) =>
  store.transaction('write', (_data, files) => void files.push(...changes));
const bytesOf = async (store: DemoStore, key: string) => {
  const found = await store.file(key);
  return found && [...new Uint8Array(found.bytes)];
};

describe('the stores of the demo', () => {
  beforeEach(() => vi.stubGlobal('indexedDB', new IDBFactory()));
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  describe.each([
    ['MemoryStore', () => new MemoryStore(seed)],
    ['IndexedDbStore', () => new IndexedDbStore(seed)],
  ])('%s', (_, create) => {
    let store: DemoStore;
    beforeEach(() => {
      store = create();
    });

    it('starts with the seed, saves changes and starts again after clear', async () => {
      expect(await names(store)).toEqual(['seeded']);
      await add(store, 'mine');
      expect(await names(store)).toEqual(['seeded', 'mine']);
      await store.clear();
      expect(await names(store)).toEqual(['seeded']);
    });

    it('keeps nothing of a change that throws, and passes the error on', async () => {
      await add(store, 'mine');

      const failing = store.transaction('write', (data) => {
        data.boards = [];
        throw new Error('refused');
      });

      await expect(failing).rejects.toThrow('refused');
      expect(await names(store)).toEqual(['seeded', 'mine']);
    });

    it('stores, copies and removes files in their order, and all of them go with clear', async () => {
      await change(
        store,
        { kind: 'put', key: 'a', file: file(1, 2) },
        { kind: 'copy', key: 'a', to: 'b' },
        { kind: 'copy', key: 'missing', to: 'c' },
        { kind: 'remove', key: 'a' },
      );

      expect(await bytesOf(store, 'a')).toBeNull();
      expect(await bytesOf(store, 'b')).toEqual([1, 2]);
      expect(await bytesOf(store, 'c')).toBeNull();
      await store.clear();
      expect(await bytesOf(store, 'b')).toBeNull();
    });

    it('keeps no file of a change that throws', async () => {
      const failing = store.transaction('write', (_data, files) => {
        files.push({ kind: 'put', key: 'a', file: file(1) });
        throw new Error('refused');
      });

      await expect(failing).rejects.toThrow('refused');
      expect(await bytesOf(store, 'a')).toBeNull();
    });

    it('does not save what a read does to its copy, nor a later change of what it returned', async () => {
      await store.transaction('read', (data) => void data.boards.pop());
      const returned = await store.transaction('write', (data) => data.boards);
      returned.pop();

      expect(await names(store)).toEqual(['seeded']);
    });
  });

  it('finds the data again after a reload', async () => {
    await add(new IndexedDbStore(seed), 'mine');

    expect(await names(new IndexedDbStore(seed))).toEqual(['seeded', 'mine']);
  });

  it('loses no change of two tabs that write at the same time, and seeds once', async () => {
    const tabs = [new IndexedDbStore(seed), new IndexedDbStore(seed)];

    await Promise.all(Array.from({ length: 10 }, (_, i) => add(tabs[i % 2], `n${i}`)));

    expect(new Set(await names(tabs[0]))).toEqual(
      new Set(['seeded', ...Array.from({ length: 10 }, (_, i) => `n${i}`)]),
    );
    expect(await names(tabs[0])).toHaveLength(11);
  });

  it('removes data of another version with its files and seeds again', async () => {
    const store = new IndexedDbStore(seed);
    await change(store, { kind: 'put', key: 'a', file: file(1) });
    await store.transaction('write', (data) => {
      data.version = DEMO_DATA_VERSION + 1;
      data.boards.push(board('of another version'));
    });

    expect(await names(store)).toEqual(['seeded']);
    expect(await bytesOf(store, 'a')).toBeNull();
  });

  it('rejects when the browser cannot write, and keeps what was stored', async () => {
    const store = new IndexedDbStore(seed);
    await add(store, 'mine');
    const put = vi.spyOn(IDBObjectStore.prototype, 'put').mockImplementation(() => {
      throw new DOMException('full', 'QuotaExceededError');
    });

    await expect(add(store, 'too much')).rejects.toThrow('full');

    put.mockRestore();
    expect(await names(store)).toEqual(['seeded', 'mine']);
  });

  describe('openDemoStore', () => {
    it('keeps the data in IndexedDB where it can', async () => {
      await add(await openDemoStore(seed), 'mine');

      expect((await indexedDB.databases()).map(({ name }) => name)).toEqual([DEMO_DB_NAME]);
      expect(await names(await openDemoStore(seed))).toEqual(['seeded', 'mine']);
    });

    it.each([
      ['has no IndexedDB', undefined],
      [
        'refuses it',
        {
          open: () => {
            throw new DOMException('blocked', 'SecurityError');
          },
        },
      ],
    ])('works until the page is closed where the browser %s', async (_, blocked) => {
      vi.stubGlobal('indexedDB', blocked);

      const store = await openDemoStore(seed);
      await add(store, 'mine');

      expect(await names(store)).toEqual(['seeded', 'mine']);
    });
  });
});
