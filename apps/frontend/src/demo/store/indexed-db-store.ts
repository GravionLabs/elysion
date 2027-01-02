import type { DemoData } from './demo-data';
import { DEMO_DATA_VERSION } from './demo-data';
import type { DemoStore, FileChange, StoredFile } from './demo-store';

export const DEMO_DB_NAME = 'elysion-demo';
/** The version of the layout of the database: its object stores. */
const DB_VERSION = 2;
const DATA = 'data';
const FILES = 'files';
const KEY = 'current';

interface Stores {
  data: IDBObjectStore;
  files: IDBObjectStore;
}

/**
 * Keeps the data in one record of an IndexedDB database, and the files next to it. Every call is one read-write transaction
 * (also a read, which may have to write the seed), and the browser runs those one after the other, also those of other tabs:
 * no change is lost.
 * The database is opened for each call, so the demo goes on when the visitor clears the site's data meanwhile.
 */
export class IndexedDbStore implements DemoStore {
  constructor(private readonly seed: () => DemoData) {}

  transaction<T>(
    mode: 'read' | 'write',
    work: (data: DemoData, files: FileChange[]) => T,
  ): Promise<T> {
    return this.#inTransaction((stores, fail) => {
      const outcome: { result?: T } = {};
      const request = stores.data.get(KEY);
      request.onsuccess = () => {
        // An exception in an event handler of IndexedDB would reach nobody.
        try {
          const stored = request.result as DemoData | undefined;
          const usable = stored?.version === DEMO_DATA_VERSION;
          const data = usable ? stored : this.seed();
          if (!usable) {
            clearAll(stores);
            stores.data.put(data, KEY);
          }
          const changes: FileChange[] = [];
          outcome.result = work(data, changes);
          if (mode === 'write') {
            stores.data.put(data, KEY);
            applyChanges(stores.files, changes, fail);
          }
        } catch (error) {
          fail(error);
        }
      };
      return () => outcome.result as T;
    });
  }

  file(key: string): Promise<StoredFile | null> {
    return this.#inTransaction(({ files }) => {
      const request = files.get(key);
      return () => (request.result as StoredFile | undefined) ?? null;
    });
  }

  clear(): Promise<void> {
    return this.#inTransaction((stores) => {
      clearAll(stores);
      return () => undefined;
    });
  }

  /** Runs `start` in a transaction; what it returns gives the result once everything is stored. `fail` undoes it all. */
  async #inTransaction<T>(
    start: (stores: Stores, fail: (error: unknown) => void) => () => T,
  ): Promise<T> {
    const db = await openDatabase();
    try {
      return await new Promise<T>((resolve, reject) => {
        const transaction = db.transaction([DATA, FILES], 'readwrite');
        const stores = {
          data: transaction.objectStore(DATA),
          files: transaction.objectStore(FILES),
        };
        const result = start(stores, (error) => {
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

function clearAll({ data, files }: Stores): void {
  data.clear();
  files.clear();
}

/** Makes the changes in their order: the requests of a transaction run one after the other. */
function applyChanges(
  files: IDBObjectStore,
  changes: readonly FileChange[],
  fail: (error: unknown) => void,
): void {
  for (const change of changes) {
    if (change.kind === 'put') files.put(change.file, change.key);
    else if (change.kind === 'remove') files.delete(change.key);
    else {
      const source = files.get(change.key);
      source.onsuccess = () => {
        try {
          if (source.result) files.put(source.result, change.to);
        } catch (error) {
          fail(error);
        }
      };
    }
  }
}

function openDatabase(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DEMO_DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      for (const name of [DATA, FILES]) {
        if (!db.objectStoreNames.contains(name)) db.createObjectStore(name);
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error('The database could not be opened.'));
  });
}
