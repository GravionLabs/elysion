import type { DemoData } from './demo-data';
import type { DemoStore } from './demo-store';
import { IndexedDbStore } from './indexed-db-store';
import { MemoryStore } from './memory-store';

/** The store of this browser; where it blocks storage, one that lasts until the page is closed. */
export async function openDemoStore(seed: () => DemoData): Promise<DemoStore> {
  const store = new IndexedDbStore(seed);
  try {
    // The first transaction also writes the seed, so it shows that the browser lets the demo write.
    await store.transaction('read', () => undefined);
    return store;
  } catch {
    return new MemoryStore(seed);
  }
}
