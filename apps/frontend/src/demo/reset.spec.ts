import { MemoryDocuments } from './backend/testing';
import { finishReset, RESET_MARK, resetDemo } from './reset';
import type { DemoData } from './store/demo-data';
import { DEMO_DATA_VERSION } from './store/demo-data';
import { MemoryStore } from './store/memory-store';

const seed = (): DemoData => ({
  version: DEMO_DATA_VERSION,
  boards: [],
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
const boardCount = (store: MemoryStore) => store.transaction('read', (data) => data.boards.length);
const addBoard = (store: MemoryStore, id: string) =>
  store.transaction('write', (data) =>
    data.boards.push({ id, name: 'Mine', createdAt: '', roomId: null, path: '' }),
  );

describe('the reset of the demo', () => {
  let store: MemoryStore;
  let documents: MemoryDocuments;
  const never = () => new Promise<never>(() => undefined);

  beforeEach(async () => {
    localStorage.clear();
    localStorage.setItem('elysion.theme', 'dark');
    localStorage.setItem('another-page', 'kept');
    store = new MemoryStore(seed);
    documents = new MemoryDocuments();
    await addBoard(store, 'b');
    documents.contents.set('b', 'drawn');
  });
  afterEach(() => localStorage.clear());

  it('removes the data, the boards and what the app remembered, and nothing of another page', async () => {
    await resetDemo(store, documents, localStorage);

    expect(await boardCount(store)).toBe(0);
    expect(documents.contents.size).toBe(0);
    expect(Object.keys(localStorage)).toEqual(['another-page']);
  });

  it('removes the data first: a tab that is cut off from its board loads the new data', async () => {
    let left = -1;
    vi.spyOn(documents, 'remove').mockImplementation(async () => {
      left = await boardCount(store);
    });

    await resetDemo(store, documents, localStorage);

    expect(left).toBe(0);
  });

  it('is completed on the next load when it was interrupted while the data was removed', async () => {
    vi.spyOn(store, 'clear').mockImplementationOnce(never);
    void resetDemo(store, documents, localStorage);
    await vi.waitFor(() => expect(store.clear).toHaveBeenCalled());

    await finishReset(store, documents, localStorage);

    expect(await boardCount(store)).toBe(0);
    expect(documents.contents.size).toBe(0);
    expect(Object.keys(localStorage)).toEqual(['another-page']);
  });

  it('removes only the old boards when it was interrupted after that', async () => {
    vi.spyOn(documents, 'remove').mockImplementationOnce(never);
    void resetDemo(store, documents, localStorage);
    await vi.waitFor(() => expect(documents.remove).toHaveBeenCalled());
    // Another tab goes on with the new data.
    await addBoard(store, 'new');
    documents.contents.set('new', 'drawn');

    await finishReset(store, documents, localStorage);

    expect([...documents.contents.keys()]).toEqual(['new']);
    expect(await boardCount(store)).toBe(1);
    expect(localStorage.getItem(RESET_MARK)).toBeNull();
  });

  it('tries again on the next load when a board could not be removed', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    vi.spyOn(documents, 'remove').mockRejectedValueOnce(new Error('no'));

    await resetDemo(store, documents, localStorage);
    expect(documents.contents.size).toBe(1);
    await finishReset(store, documents, localStorage);

    expect(documents.contents.size).toBe(0);
    expect(localStorage.getItem(RESET_MARK)).toBeNull();
    error.mockRestore();
  });

  it('is not started by a load without an interrupted reset', async () => {
    await finishReset(store, documents, localStorage);

    expect(await boardCount(store)).toBe(1);
    expect(documents.contents.size).toBe(1);
    expect(localStorage.getItem('elysion.theme')).toBe('dark');
  });

  it('changes nothing when the data cannot be removed, now or on the next load', async () => {
    vi.spyOn(store, 'clear').mockRejectedValueOnce(new Error('no'));

    await expect(resetDemo(store, documents, localStorage)).rejects.toThrow('no');

    expect(documents.contents.size).toBe(1);
    expect(localStorage.getItem('elysion.theme')).toBe('dark');
    expect(localStorage.getItem(RESET_MARK)).toBeNull();
  });

  it('works where the browser blocks the local storage', async () => {
    await resetDemo(store, documents, null);

    expect(await boardCount(store)).toBe(0);
    expect(documents.contents.size).toBe(0);
  });
});
