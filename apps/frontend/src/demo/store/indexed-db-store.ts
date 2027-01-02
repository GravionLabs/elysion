import type { DemoData } from './demo-data';
import { DEMO_DATA_VERSION } from './demo-data';
import type { DemoStore } from './demo-store';

export const DEMO_DB_NAME = 'elysion-demo';
const STORE = 'data';
const KEY = 'current';

/**
 * Keeps the data in one record of an IndexedDB database. Every call is one read-write transaction (also a read, which may have
 * to write the seed), and the browser runs those one after the other, also those of other tabs: no change is lost.
 * The database is opened for each call, so the demo goes on when the visitor clears the site's data meanwhile.
 */
export class IndexedDbStore implements DemoStore {
  constructor(private readonly seed: () => DemoData) {}

  transaction<T>(mode: 'read' | 'write', work: (data: DemoData) => T): Promise<T> {
    return this.#inTransaction((store, fail) => {
      const outcome: { result?: T } = {};
      const request = store.get(KEY);
      request.onsuccess = () => {
        // An exception in an event handler of IndexedDB would reach nobody.
        try {
          const stored = request.result as DemoData | undefined;
          const usable = stored?.version === DEMO_DATA_VERSION;
          const data = usable ? stored : this.seed();
          if (!usable) {
            store.clear();
            store.put(data, KEY);
          }
          outcome.result = work(data);
          if (mode === 'write') store.put(data, KEY);
        } catch (error) {
          fail(error);
        }
      };
      return () => outcome.result as T;
    });
  }

  clear(): Promise<void> {
    return this.#inTransaction((store) => {
      store.clear();
      return () => undefined;
    });
  }

  /** Runs `start` in a transaction; what it returns gives the result once everything is stored. `fail` undoes it all. */
  async #inTransaction<T>(
    start: (store: IDBObjectStore, fail: (error: unknown) => void) => () => T,
  ): Promise<T> {
    const db = await openDatabase();
    try {
      return await new Promise<T>((resolve, reject) => {
        const transaction = db.transaction(STORE, 'readwrite');
        const result = start(transaction.objectStore(STORE), (error) => {
          reject(error);
          transaction.abort();
        });
        transaction.oncomplete = () => resolve(result());
        transaction.onabort = () =>
          reject(transaction.error ?? new Error('The transaction was aborted.'));
      });
    } finally {
      db.close();
    }
  }
}

function openDatabase(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DEMO_DB_NAME, 1);
    request.onupgradeneeded = () => request.result.createObjectStore(STORE);
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error('The database could not be opened.'));
  });
}
