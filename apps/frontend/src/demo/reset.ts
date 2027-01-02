import type { DemoStore } from './store/demo-store';

/** There while a reset is under way. Not below `elysion.`, so that the reset itself does not remove it. */
export const RESET_MARK = 'elysion-demo.resetting';

/** What the app remembers in the local storage (theme, order of the list, introduction) is below this prefix. */
const APP_PREFIX = 'elysion.';

/**
 * Brings back the first visit: removes the demo's data and what the app remembered. The mark is set first and removed last, so
 * that {@link finishReset} completes on the next load what was interrupted. Rejects when the data could not be removed.
 */
export async function resetDemo(store: DemoStore, storage: Storage | null): Promise<void> {
  try {
    storage?.setItem(RESET_MARK, 'yes');
  } catch {
    // The storage is full: the reset goes on, it only cannot be completed later.
  }
  try {
    await store.clear();
    for (const key of Object.keys(storage ?? {})) {
      if (key.startsWith(APP_PREFIX)) storage?.removeItem(key);
    }
  } finally {
    // Also after a failure: the visitor is told that nothing was reset and goes on working.
    storage?.removeItem(RESET_MARK);
  }
}

/** Completes a reset that was interrupted, before the app reads anything. */
export async function finishReset(store: DemoStore, storage: Storage | null): Promise<void> {
  if (storage?.getItem(RESET_MARK)) await resetDemo(store, storage);
}

/** The local storage, or `null` where the browser blocks it (reading the property throws there). */
export function localStorageOrNull(): Storage | null {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}
