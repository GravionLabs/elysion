import { describe, expect, it, vi } from 'vitest';
import type { DemoCanvas } from './canvas';
import { SEEDED_STORAGE_KEY, seedOnFirstVisit } from './seed';
import type { DemoStorage } from './voting-api';

function setup(stored: Record<string, string> = {}) {
  const data = new Map(Object.entries(stored));
  const storage: DemoStorage = {
    getItem: (key) => data.get(key) ?? null,
    setItem: (key, value) => void data.set(key, value),
    removeItem: (key) => void data.delete(key),
  };
  let filled = false;
  const importFile = vi.fn(() => {
    filled = true;
    return Promise.resolve(1);
  });
  const canvas = {
    importFile,
    exportThumbnail: () => Promise.resolve(filled ? new Blob() : null),
  } as unknown as DemoCanvas;
  const run = () =>
    seedOnFirstVisit(
      canvas,
      () => new Blob(['{}']),
      storage,
      () => Promise.resolve(),
    );
  return { data, importFile, run, fill: () => (filled = true) };
}

describe('the example board', () => {
  it('is put on an empty board on the first visit', async () => {
    const { data, importFile, run } = setup();

    await run();

    expect(importFile).toHaveBeenCalledTimes(1);
    expect(data.has(SEEDED_STORAGE_KEY)).toBe(true);
  });

  it('is tried again while the canvas is not up', async () => {
    const { importFile, run } = setup();
    importFile.mockRejectedValueOnce(new Error('not ready'));

    await run();

    expect(importFile).toHaveBeenCalledTimes(2);
  });

  it('is not put on a later visit, also when the board was emptied', async () => {
    const { importFile, run } = setup({ [SEEDED_STORAGE_KEY]: 'yes' });

    await run();

    expect(importFile).not.toHaveBeenCalled();
  });

  it('does not replace what is on the board', async () => {
    const { importFile, run, fill } = setup();
    fill();

    await run();

    expect(importFile).not.toHaveBeenCalled();
  });
});
