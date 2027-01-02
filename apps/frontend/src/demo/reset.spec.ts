import { finishReset, RESET_MARK, resetDemo } from './reset';
import type { DemoData } from './store/demo-data';
import { DEMO_DATA_VERSION } from './store/demo-data';
import { MemoryStore } from './store/memory-store';

const seed = (): DemoData => ({ version: DEMO_DATA_VERSION, boards: [] });
const boardCount = (store: MemoryStore) => store.transaction('read', (data) => data.boards.length);

describe('the reset of the demo', () => {
  let store: MemoryStore;

  beforeEach(async () => {
    localStorage.clear();
    localStorage.setItem('elysion.theme', 'dark');
    localStorage.setItem('another-page', 'kept');
    store = new MemoryStore(seed);
    await store.transaction('write', (data) =>
      data.boards.push({ id: 'b', name: 'Mine', createdAt: '', roomId: null, path: '' }),
    );
  });
  afterEach(() => localStorage.clear());

  it('removes the data and what the app remembered, and nothing of another page', async () => {
    await resetDemo(store, localStorage);

    expect(await boardCount(store)).toBe(0);
    expect(Object.keys(localStorage)).toEqual(['another-page']);
  });

  it('is completed on the next load when it was interrupted', async () => {
    // The page is closed while the data is being removed: the promise never settles.
    vi.spyOn(store, 'clear').mockReturnValueOnce(new Promise(() => undefined));
    void resetDemo(store, localStorage);

    await finishReset(store, localStorage);

    expect(await boardCount(store)).toBe(0);
    expect(Object.keys(localStorage)).toEqual(['another-page']);
  });

  it('is not started by a load without an interrupted reset', async () => {
    await finishReset(store, localStorage);

    expect(await boardCount(store)).toBe(1);
    expect(localStorage.getItem('elysion.theme')).toBe('dark');
  });

  it('changes nothing when the data cannot be removed, now or on the next load', async () => {
    vi.spyOn(store, 'clear').mockRejectedValueOnce(new Error('no'));

    await expect(resetDemo(store, localStorage)).rejects.toThrow('no');

    expect(localStorage.getItem('elysion.theme')).toBe('dark');
    expect(localStorage.getItem(RESET_MARK)).toBeNull();
  });

  it('works where the browser blocks the local storage', async () => {
    await resetDemo(store, null);

    expect(await boardCount(store)).toBe(0);
  });
});
