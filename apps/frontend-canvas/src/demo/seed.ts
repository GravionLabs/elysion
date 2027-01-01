/** Puts the example board on the board of a first visit. */
import type { DemoCanvas } from './canvas';
import type { DemoStorage } from './voting-api';

export const SEEDED_STORAGE_KEY = 'elysion-demo:seeded';

const ATTEMPTS = 40;

/**
 * Call once the board is synced. A later visit keeps what is on the board, also when that is nothing. The canvas may not
 * be up yet, or may still put its empty first scene over what was imported, so the import is checked and tried again.
 */
export async function seedOnFirstVisit(
  canvas: DemoCanvas,
  scene: () => Blob,
  storage: DemoStorage | null,
  wait: () => Promise<void> = () => new Promise((resolve) => setTimeout(resolve, 250)),
): Promise<void> {
  if (storage?.getItem(SEEDED_STORAGE_KEY)) return;
  for (let attempt = 0; attempt < ATTEMPTS; attempt++) {
    // Something is there: imported just now, by another tab, or the visitor's own.
    if (await canvas.exportThumbnail()) {
      storage?.setItem(SEEDED_STORAGE_KEY, 'yes');
      return;
    }
    try {
      await canvas.importFile(scene());
    } catch {
      // The canvas is not up yet.
    }
    await wait();
  }
}
