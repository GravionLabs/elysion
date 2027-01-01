import { describe, expect, it, vi } from 'vitest';
import * as Y from 'yjs';
import type { DemoCanvas } from './canvas';
import { exampleElements, exampleScene } from './example-board';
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

  it('is on the board once when two tabs seed it at the same time', async () => {
    // Each tab has its own copy of the board, keyed by element id as the canvas binding keys it.
    const tab = () => {
      const doc = new Y.Doc();
      const elements = doc.getMap('elements');
      const canvas = {
        exportThumbnail: () => Promise.resolve(elements.size ? new Blob() : null),
        importFile: async (file: Blob) => {
          const scene = JSON.parse(await file.text()) as { elements: { id: string }[] };
          for (const element of scene.elements) elements.set(element.id, element);
          return scene.elements.length;
        },
      } as unknown as DemoCanvas;
      return { doc, elements, canvas };
    };
    const first = tab();
    const second = tab();
    const storage = { getItem: () => null, setItem: () => {}, removeItem: () => {} };

    await Promise.all(
      [first, second].map(({ canvas }) =>
        seedOnFirstVisit(
          canvas,
          () => exampleScene('en'),
          storage,
          () => Promise.resolve(),
        ),
      ),
    );
    Y.applyUpdate(first.doc, Y.encodeStateAsUpdate(second.doc));
    Y.applyUpdate(second.doc, Y.encodeStateAsUpdate(first.doc));

    const count = exampleElements('en').length;
    expect(first.elements.size).toBe(count);
    expect(second.elements.size).toBe(count);
  });

  it('keeps texts and connectors bound to elements of the example', () => {
    const elements = exampleElements('de');
    const ids = new Set(elements.map((element) => element.id));
    const references = elements.flatMap((element) => {
      const { containerId, startBinding, endBinding } = element as unknown as {
        containerId?: string | null;
        startBinding?: { elementId: string } | null;
        endBinding?: { elementId: string } | null;
      };
      return [
        containerId,
        startBinding?.elementId,
        endBinding?.elementId,
        ...(element.boundElements ?? []).map((bound) => bound.id),
      ].filter((id): id is string => !!id);
    });

    expect(ids.size).toBe(elements.length);
    expect(references.length).toBeGreaterThan(0);
    expect(references.filter((id) => !ids.has(id))).toEqual([]);
  });
});
