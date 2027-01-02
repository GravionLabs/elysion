/**
 * The stored boards of `LocalBoardSocket` by id, for a host that copies, restores or removes one without opening it. A document is a
 * Yjs state (an update that makes the whole board).
 */
import * as Y from 'yjs';
import { indexedDbAvailable } from '../yjs/offline-work.js';
import {
  LocalBoardSocket,
  localBoardName,
  pageBoards,
  type PeerMessage,
} from './local-board-socket.js';
import { restoreChanges } from './restore-board.js';

/** The object stores `y-indexeddb` makes in the database of a document, and the one with its updates. */
const UPDATES = 'updates';
const CUSTOM = 'custom';

/** The stored document of a board, or `null` when nothing was ever stored for it. */
export async function readLocalBoard(boardId: string): Promise<Uint8Array | null> {
  if (!(await indexedDbAvailable())) return pageBoards.get(boardId) ?? null;
  const db = await openStored(boardId, 'existing');
  if (!db) return null;
  try {
    const request = db.transaction(UPDATES).objectStore(UPDATES).getAll();
    const updates = await new Promise<Uint8Array[]>((resolve, reject) => {
      request.onsuccess = () => resolve(request.result as Uint8Array[]);
      request.onerror = () => reject(request.error ?? new Error('The board could not be read.'));
    });
    return updates.length > 0 ? Y.mergeUpdates(updates) : null;
  } finally {
    db.close();
  }
}

/** Merges a document into the stored one, and into the sockets that show the board. Resolves when it is stored. */
export async function writeLocalBoard(boardId: string, document: Uint8Array): Promise<void> {
  if (await indexedDbAvailable()) {
    const db = await openStored(boardId, 'create');
    try {
      await new Promise<void>((resolve, reject) => {
        const transaction = db.transaction(UPDATES, 'readwrite');
        transaction.objectStore(UPDATES).add(document);
        transaction.oncomplete = () => resolve();
        transaction.onabort = () =>
          reject(transaction.error ?? new Error('The board could not be stored.'));
      });
    } finally {
      db.close();
    }
  } else {
    const kept = pageBoards.get(boardId);
    pageBoards.set(boardId, kept ? Y.mergeUpdates([kept, document]) : document);
  }
  const channel = new BroadcastChannel(localBoardName(boardId));
  // oxlint-disable-next-line unicorn/require-post-message-target-origin -- a BroadcastChannel has no target origin
  channel.postMessage({ type: 'update', update: document } satisfies PeerMessage);
  channel.close();
}

/** Puts the content of a board on another one. A board without content leaves the other as it is. */
export async function copyLocalBoard(fromId: string, toId: string): Promise<void> {
  const document = await readLocalBoard(fromId);
  if (document) await writeLocalBoard(toId, document);
}

/** Puts the content of a version on the board, also in the sockets that show it. Resolves when it is stored. */
export async function restoreLocalBoard(boardId: string, version: Uint8Array): Promise<void> {
  await writeLocalBoard(boardId, restoreChanges(await readLocalBoard(boardId), version));
}

/** Removes the stored board; who shows it is cut off (`LOCAL_BOARD_RESET_EVENT`), so that it does not come back. */
export function removeLocalBoard(boardId: string): Promise<void> {
  return LocalBoardSocket.reset(boardId);
}

/** Opens the database of a board as `y-indexeddb` lays it out. `existing`: `null` when there is none, and none is made. */
function openStored(boardId: string, mode: 'create'): Promise<IDBDatabase>;
function openStored(boardId: string, mode: 'existing'): Promise<IDBDatabase | null>;
function openStored(boardId: string, mode: 'create' | 'existing'): Promise<IDBDatabase | null> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(localBoardName(boardId));
    let missing = false;
    request.onupgradeneeded = () => {
      if (mode === 'existing') {
        missing = true;
        request.transaction?.abort();
        return;
      }
      request.result.createObjectStore(UPDATES, { autoIncrement: true });
      request.result.createObjectStore(CUSTOM);
    };
    request.onsuccess = () => {
      const db = request.result;
      // A removal in another tab does not have to wait.
      db.onversionchange = () => db.close();
      resolve(db);
    };
    request.onerror = () => {
      if (missing) resolve(null);
      else reject(request.error ?? new Error('The board could not be opened.'));
    };
  });
}
