import { clearOfflineStores } from '../app/auth/offline-data';
import type { BoardDocuments } from './backend/http';
import type { DemoStore } from './store/demo-store';

/**
 * There while a reset is under way, with how far it is ({@link Progress}). Not below `elysion.`, so that the reset itself does
 * not remove it.
 */
export const RESET_MARK = 'elysion-demo.resetting';

/** What the app remembers in the local storage (theme, order of the list, introduction) is below this prefix. */
const APP_PREFIX = 'elysion.';

interface Progress {
  /** The boards whose documents are to be removed: once the data is gone, nothing else knows them. */
  boards: string[];
  /** Whether the data is removed already. What is there now belongs to the visit after the reset. */
  cleared: boolean;
}

/**
 * Brings back the first visit: removes the demo's data, what the app remembered and then the documents of the boards. In this
 * order, because a tab that shows one of the boards loads again as soon as its document is removed, and has to find the new
 * data. Rejects when the data could not be removed; then nothing has changed.
 */
export async function resetDemo(
  store: DemoStore,
  documents: BoardDocuments,
  storage: Storage | null,
): Promise<void> {
  const left = readMark(storage)?.boards ?? [];
  const current = await store.transaction('read', ({ boards }) => boards.map(({ id }) => id));
  const boards = [...new Set([...left, ...current])];
  writeMark(storage, { boards, cleared: false });
  try {
    await store.clear();
  } catch (error) {
    // The visitor is told that nothing was reset and goes on working.
    storage?.removeItem(RESET_MARK);
    throw error;
  }
  writeMark(storage, { boards, cleared: true });
  // Also the images that wait to be stored.
  await clearOfflineStores();
  for (const key of Object.keys(storage ?? {})) {
    if (key.startsWith(APP_PREFIX)) storage?.removeItem(key);
  }
  await removeDocuments(boards, documents, storage);
}

/** Completes a reset that was interrupted, before the app reads anything. */
export async function finishReset(
  store: DemoStore,
  documents: BoardDocuments,
  storage: Storage | null,
): Promise<void> {
  const progress = readMark(storage);
  if (!progress) return;
  if (progress.cleared) await removeDocuments(progress.boards, documents, storage);
  else await resetDemo(store, documents, storage);
}

/** A failure keeps the mark: the boards are in no list any more, and the next load tries again to remove their documents. */
async function removeDocuments(
  boards: readonly string[],
  documents: BoardDocuments,
  storage: Storage | null,
): Promise<void> {
  try {
    await Promise.all(boards.map((id) => documents.remove(id)));
    storage?.removeItem(RESET_MARK);
  } catch (error) {
    console.error('demo: the documents of removed boards are still there', error);
  }
}

function writeMark(storage: Storage | null, progress: Progress): void {
  try {
    storage?.setItem(RESET_MARK, JSON.stringify(progress));
  } catch {
    // The storage is full: the reset goes on, it only cannot be completed later.
  }
}

function readMark(storage: Storage | null): Progress | null {
  const mark = storage?.getItem(RESET_MARK);
  if (!mark) return null;
  try {
    const { boards, cleared } = JSON.parse(mark) as Partial<Progress>;
    return { boards: Array.isArray(boards) ? boards : [], cleared: cleared === true };
  } catch {
    return { boards: [], cleared: false };
  }
}

/** The local storage, or `null` where the browser blocks it (reading the property throws there). */
export function localStorageOrNull(): Storage | null {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}
