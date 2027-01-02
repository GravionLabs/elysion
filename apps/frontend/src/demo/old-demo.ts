/**
 * What the demo of the canvas alone, which was at the same address, left in the browser (#1351): what it remembered below
 * this prefix in the local storage, and its one board. The demo of the app uses neither.
 */
const OLD_PREFIX = 'elysion-demo:';
const OLD_BOARD_ID = 'demo';

/**
 * Removes it; there is nothing to do once it is gone. The keys last, so that a board that could not be removed is tried
 * again on the next visit.
 */
export async function removeOldDemoData(
  storage: Storage | null,
  removeBoard: (boardId: string) => Promise<void>,
): Promise<void> {
  try {
    await removeBoard(OLD_BOARD_ID);
    for (const key of Object.keys(storage ?? {})) {
      if (key.startsWith(OLD_PREFIX)) storage?.removeItem(key);
    }
  } catch (error) {
    console.error('demo: the data of the old demo is still there', error);
  }
}
