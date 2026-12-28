import type { BinaryFileData } from '@excalidraw/excalidraw/types';
import type { ImageStorage } from './waiting-images.js';

/**
 * The database of the waiting images of all boards (#1151). Its name is outside `elysion-board:`, whose databases
 * `OfflineWork` throws away when the document was rebuilt. The shell deletes it at logout under the same name
 * (`apps/frontend/src/app/auth/offline-data.ts`).
 */
export const WAITING_IMAGES_DB = 'elysion-waiting-images';
const STORE = 'images';

function settled<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error('The device storage failed.'));
  });
}

function committed(transaction: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    transaction.oncomplete = () => resolve();
    transaction.onerror = transaction.onabort = () =>
      reject(transaction.error ?? new Error('The device storage failed.'));
  });
}

/** The waiting images in IndexedDB, under the key `[boardId, fileId]`. */
export class IndexedDbImageStorage implements ImageStorage {
  #db: Promise<IDBDatabase> | null = null;

  async list(boardId: string): Promise<string[]> {
    const store = (await this.#open()).transaction(STORE).objectStore(STORE);
    // An array sorts after every string: this is the range of all keys of the board.
    const keys = await settled(store.getAllKeys(IDBKeyRange.bound([boardId], [boardId, []])));
    return keys.map((key) => (key as [string, string])[1]);
  }

  async get(boardId: string, fileId: string): Promise<BinaryFileData | undefined> {
    const store = (await this.#open()).transaction(STORE).objectStore(STORE);
    return settled(store.get([boardId, fileId]) as IDBRequest<BinaryFileData | undefined>);
  }

  async put(boardId: string, { id, dataURL, mimeType, created }: BinaryFileData): Promise<void> {
    const transaction = (await this.#open()).transaction(STORE, 'readwrite');
    transaction.objectStore(STORE).put({ id, dataURL, mimeType, created }, [boardId, id]);
    await committed(transaction);
  }

  async remove(boardId: string, fileId: string): Promise<void> {
    const transaction = (await this.#open()).transaction(STORE, 'readwrite');
    transaction.objectStore(STORE).delete([boardId, fileId]);
    await committed(transaction);
  }

  close(): void {
    void this.#db?.then(
      (db) => db.close(),
      () => undefined,
    );
  }

  #open(): Promise<IDBDatabase> {
    this.#db ??= (async () => {
      const request = indexedDB.open(WAITING_IMAGES_DB, 1);
      request.onupgradeneeded = () => request.result.createObjectStore(STORE);
      const db = await settled(request);
      // The logout deletes the database, also while a board is open: make way. The connection is not opened again, so
      // this canvas stores nothing after it.
      db.onversionchange = () => db.close();
      return db;
    })();
    return this.#db;
  }
}
