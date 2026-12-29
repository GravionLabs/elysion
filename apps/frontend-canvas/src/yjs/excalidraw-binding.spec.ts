import { convertToExcalidrawElements, restoreAppState } from '@excalidraw/excalidraw';
import type { OrderedExcalidrawElement } from '@excalidraw/excalidraw/element/types';
import type {
  BinaryFileData,
  BinaryFiles,
  ExcalidrawImperativeAPI,
} from '@excalidraw/excalidraw/types';
import * as Y from 'yjs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ExcalidrawYjsBinding } from './excalidraw-binding.js';
import { en } from '../i18n';
import { sceneToStored, storedToScene } from '../sticky-dark.js';
import { STICKY_COLORS, borderColor, createStickyNote, paperColor } from '../sticky-note.js';
import type { FileStore } from './files.js';
import { type ImageStorage, WaitingImages } from './waiting-images.js';

function rectangle() {
  const [element] = convertToExcalidrawElements([
    { type: 'rectangle', x: 0, y: 0, width: 10, height: 10 },
  ]);
  return element;
}

function createMockApi(initialElements: readonly OrderedExcalidrawElement[]) {
  let elements = initialElements;
  const files: BinaryFiles = {};
  const addFiles = vi.fn((added: BinaryFileData[]) => {
    for (const file of added) files[file.id] = file;
  });
  const updateScene = vi.fn((sceneData: { elements?: readonly OrderedExcalidrawElement[] }) => {
    if (sceneData.elements) {
      elements = sceneData.elements;
    }
  });
  const api = {
    getSceneElementsIncludingDeleted: () => elements,
    getAppState: () => restoreAppState(null, null),
    getFiles: () => files,
    addFiles,
    updateScene,
  } as unknown as ExcalidrawImperativeAPI;
  return { api, updateScene, addFiles, files, elements: () => elements };
}

describe('ExcalidrawYjsBinding', () => {
  it('writes local changes into the shared doc', () => {
    const doc = new Y.Doc();
    const binding = new ExcalidrawYjsBinding(doc);
    const rect = rectangle();

    binding.onLocalChange([rect]);

    expect(doc.getMap('elements').get(rect.id)).toEqual(rect);
  });

  it('does not re-write an element whose version has not changed', () => {
    const doc = new Y.Doc();
    const binding = new ExcalidrawYjsBinding(doc);
    const rect = rectangle();

    binding.onLocalChange([rect]);
    const setSpy = vi.spyOn(doc.getMap('elements'), 'set');

    binding.onLocalChange([rect]);

    expect(setSpy).not.toHaveBeenCalled();
  });

  it('reconciles an existing remote element into the scene on attach', () => {
    const doc = new Y.Doc();
    const rect = rectangle();
    doc.getMap('elements').set(rect.id, rect);
    const binding = new ExcalidrawYjsBinding(doc);
    const { api, updateScene } = createMockApi([]);

    binding.attach(api);

    expect(updateScene).toHaveBeenCalledOnce();
    const [sceneData] = updateScene.mock.calls[0] as [{ elements: OrderedExcalidrawElement[] }];
    expect(sceneData.elements.map((element) => element.id)).toContain(rect.id);
  });

  it('leaves the scene alone when the stored element is the one the scene already has (our own write coming back)', () => {
    const doc = new Y.Doc();
    const rect = rectangle();
    const binding = new ExcalidrawYjsBinding(doc);
    const { api, updateScene, elements } = createMockApi([rect]);
    binding.attach(api);
    updateScene.mockClear();

    // The write fires the observer, which compares the stored copy with the scene's element: same version and nonce.
    binding.onLocalChange([rect]);

    expect(updateScene).not.toHaveBeenCalled();
    // The scene still holds its own object: Excalidraw changes some elements in place after they were written (an
    // image sets its fileId once the file is read), which must reach the element that is on the board.
    expect(elements()[0]).toBe(rect);
  });

  it('reconciles later remote map changes into the scene', () => {
    const doc = new Y.Doc();
    const binding = new ExcalidrawYjsBinding(doc);
    const { api, updateScene } = createMockApi([]);
    binding.attach(api);
    updateScene.mockClear();

    const rect = rectangle();
    doc.getMap('elements').set(rect.id, rect);

    expect(updateScene).toHaveBeenCalledOnce();
    const [sceneData] = updateScene.mock.calls[0] as [{ elements: OrderedExcalidrawElement[] }];
    expect(sceneData.elements.map((element) => element.id)).toContain(rect.id);
  });
});

describe('ExcalidrawYjsBinding ties (#735)', () => {
  it('writes the scene element that wins a tie of version by its lower nonce, so the document and the screen agree', () => {
    const doc = new Y.Doc();
    const binding = new ExcalidrawYjsBinding(doc);
    const base = rectangle();
    const local = { ...base, version: 5, versionNonce: 50 } as OrderedExcalidrawElement;
    const stored = { ...base, version: 5, versionNonce: 100 };
    doc.getMap('elements').set(base.id, stored);
    const { api } = createMockApi([local]);

    binding.attach(api);

    expect((doc.getMap('elements').get(base.id) as { versionNonce: number }).versionNonce).toBe(50);
  });

  it('keeps the stored element when it wins the tie, and the scene takes it', () => {
    const doc = new Y.Doc();
    const binding = new ExcalidrawYjsBinding(doc);
    const base = rectangle();
    const local = { ...base, version: 5, versionNonce: 100 } as OrderedExcalidrawElement;
    const stored = { ...base, version: 5, versionNonce: 50 };
    doc.getMap('elements').set(base.id, stored);
    const { api, elements } = createMockApi([local]);

    binding.attach(api);

    expect((doc.getMap('elements').get(base.id) as { versionNonce: number }).versionNonce).toBe(50);
    expect(elements()[0].versionNonce).toBe(50);
  });
});

describe('ExcalidrawYjsBinding sticky note colors in the dark theme (#737)', () => {
  const stickyPaper = paperColor(STICKY_COLORS[0]);
  const stickyBorder = borderColor(STICKY_COLORS[0]);
  const note = () =>
    createStickyNote(STICKY_COLORS[0], { x: 0, y: 0 })[0] as OrderedExcalidrawElement;
  const stored = (doc: Y.Doc, id: string) =>
    doc.getMap('elements').get(id) as {
      backgroundColor: string;
      strokeColor: string;
      version: number;
    };

  it('brings a note into the dark scene in the dark colors and leaves the document as it is', () => {
    const doc = new Y.Doc();
    const binding = new ExcalidrawYjsBinding(doc);
    binding.setTheme('dark');
    const sticky = note();
    doc.getMap('elements').set(sticky.id, sticky);
    const { api, elements } = createMockApi([]);

    binding.attach(api);

    const shown = elements().find((element) => element.id === sticky.id)!;
    expect(shown.backgroundColor).toBe(storedToScene(stickyPaper));
    expect(shown.strokeColor).toBe(storedToScene(stickyBorder));
    expect(shown.version).toBe(sticky.version);
    expect(stored(doc, sticky.id).backgroundColor).toBe(stickyPaper);
  });

  it('shows the stored colors in the light theme', () => {
    const doc = new Y.Doc();
    const binding = new ExcalidrawYjsBinding(doc);
    const sticky = note();
    doc.getMap('elements').set(sticky.id, sticky);
    const { api, elements } = createMockApi([]);

    binding.attach(api);

    expect(elements().find((element) => element.id === sticky.id)!.backgroundColor).toBe(
      stickyPaper,
    );
  });

  it('writes the stored colors when a note of the dark scene is written', () => {
    const doc = new Y.Doc();
    const binding = new ExcalidrawYjsBinding(doc);
    binding.setTheme('dark');
    const sticky = note();
    const drawn = {
      ...sticky,
      backgroundColor: storedToScene(stickyPaper),
      strokeColor: storedToScene(stickyBorder),
    } as OrderedExcalidrawElement;

    binding.onLocalChange([drawn]);

    const written = stored(doc, sticky.id);
    expect(written.backgroundColor).toBe(stickyPaper);
    expect(written.strokeColor).toBe(stickyBorder);
    expect(drawn.backgroundColor).toBe(storedToScene(stickyPaper)); // the scene's element is not changed
  });

  it('maps the scene on a switch of the theme without writing to the document or changing a version', () => {
    const doc = new Y.Doc();
    const binding = new ExcalidrawYjsBinding(doc);
    const sticky = note();
    doc.getMap('elements').set(sticky.id, sticky);
    const { api, elements } = createMockApi([]);
    binding.attach(api);
    const setSpy = vi.spyOn(doc.getMap('elements'), 'set');

    binding.setTheme('dark');
    expect(elements()[0].backgroundColor).toBe(storedToScene(stickyPaper));
    binding.setTheme('light');
    expect(elements()[0].backgroundColor).toBe(stickyPaper);

    expect(setSpy).not.toHaveBeenCalled();
    expect(elements()[0].version).toBe(sticky.version);
  });

  it('puts a note that was drawn in the stored colors into the dark ones, after the change', async () => {
    const doc = new Y.Doc();
    const binding = new ExcalidrawYjsBinding(doc);
    binding.setTheme('dark');
    const sticky = note();
    const { api, elements } = createMockApi([sticky]);
    binding.attach(api);

    binding.onLocalChange(elements());
    await Promise.resolve();

    expect(elements()[0].backgroundColor).toBe(storedToScene(stickyPaper));
    expect(stored(doc, sticky.id).backgroundColor).toBe(stickyPaper);
  });

  it('puts a note with the dark colors, pasted into a light scene, back to the stored ones', async () => {
    const doc = new Y.Doc();
    const binding = new ExcalidrawYjsBinding(doc);
    const sticky = {
      ...note(),
      backgroundColor: storedToScene(stickyPaper),
      strokeColor: storedToScene(stickyBorder),
    } as OrderedExcalidrawElement;
    const { api, elements } = createMockApi([sticky]);
    binding.attach(api);

    binding.onLocalChange(elements());
    await Promise.resolve();

    expect(elements()[0].backgroundColor).toBe(sceneToStored(storedToScene(stickyPaper)));
    expect(stored(doc, sticky.id).backgroundColor).toBe(stickyPaper);
  });

  it('never touches the colors of anything else', () => {
    const doc = new Y.Doc();
    const binding = new ExcalidrawYjsBinding(doc);
    binding.setTheme('dark');
    const rect = rectangle();
    doc.getMap('elements').set(rect.id, rect);
    const { api, elements } = createMockApi([]);

    binding.attach(api);

    expect(elements()[0].strokeColor).toBe(rect.strokeColor);
    expect(elements()[0].backgroundColor).toBe(rect.backgroundColor);
  });
});

describe('ExcalidrawYjsBinding limit and replacement (ADR 0026)', () => {
  it('does not write an element that would take the board over the limit, takes it off the scene and says so', () => {
    const doc = new Y.Doc();
    const onLimit = vi.fn();
    const binding = new ExcalidrawYjsBinding(doc, { maxElements: () => 2, onLimit });
    const [a, b, c] = [rectangle(), rectangle(), rectangle()];
    const mock = createMockApi([a, b, c]);
    binding.attach(mock.api);

    binding.onLocalChange([a, b, c]);

    expect(doc.getMap('elements').size).toBe(2);
    expect(doc.getMap('elements').has(c.id)).toBe(false);
    expect(onLimit).toHaveBeenCalledOnce();
    expect(mock.elements().find((element) => element.id === c.id)?.isDeleted).toBe(true);
    expect(mock.elements().find((element) => element.id === a.id)?.isDeleted).toBe(false);
  });

  it('does not write the deletion of an element it refused, and does not say it twice', () => {
    const doc = new Y.Doc();
    const onLimit = vi.fn();
    const binding = new ExcalidrawYjsBinding(doc, { maxElements: () => 1, onLimit });
    const [a, b] = [rectangle(), rectangle()];
    const mock = createMockApi([a, b]);
    binding.attach(mock.api);
    binding.onLocalChange([a, b]);

    binding.onLocalChange(mock.elements());

    expect(doc.getMap('elements').has(b.id)).toBe(false);
    expect(onLimit).toHaveBeenCalledOnce();
  });

  it('counts deleted elements as free: deleting makes room', () => {
    const doc = new Y.Doc();
    const binding = new ExcalidrawYjsBinding(doc, { maxElements: () => 1 });
    const a = rectangle();
    binding.onLocalChange([a]);
    binding.onLocalChange([{ ...a, isDeleted: true, version: a.version + 1 }]);
    const b = rectangle();

    binding.onLocalChange([b]);

    expect(doc.getMap('elements').has(b.id)).toBe(true);
  });

  it('writes the scene into a new document: what it lacks, and what is newer than the stored version', () => {
    const doc = new Y.Doc();
    const binding = new ExcalidrawYjsBinding(doc);
    const [mine, theirs] = [rectangle(), rectangle()];
    const mock = createMockApi([mine, { ...theirs, version: 1 }]);
    doc.getMap('elements').set(theirs.id, { ...theirs, version: 5 }); // somebody changed it later, while this tab was away
    binding.attach(mock.api);

    binding.pushScene();

    expect(doc.getMap('elements').has(mine.id)).toBe(true);
    expect(
      (doc.getMap('elements').get(theirs.id) as { version: number }).version,
    ).toBeGreaterThanOrEqual(5);
  });
});

describe('ExcalidrawYjsBinding files (#702)', () => {
  // 1x1 transparent PNG
  const PNG =
    'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';
  const FILE_ID = 'abcdef0123456789abcdef0123456789abcdef01';

  function image(fileId = FILE_ID): OrderedExcalidrawElement {
    return {
      ...rectangle(),
      type: 'image',
      fileId,
      status: 'saved',
    } as unknown as OrderedExcalidrawElement;
  }

  function fileData(id = FILE_ID): BinaryFileData {
    return { id, dataURL: PNG, mimeType: 'image/png', created: 1700000000000 } as BinaryFileData;
  }

  function memoryStore() {
    const stored = new Map<string, Blob>();
    const store: FileStore = {
      put: vi.fn((file: Blob, id: string) => {
        stored.set(id, file);
        return Promise.resolve();
      }),
      get: vi.fn((id: string) => {
        const file = stored.get(id);
        return file ? Promise.resolve(file) : Promise.reject(new Error('not found'));
      }),
    };
    return { store, stored };
  }

  it('uploads a new file and shares a reference without its bytes', async () => {
    const doc = new Y.Doc();
    const { store, stored } = memoryStore();
    const binding = new ExcalidrawYjsBinding(doc, { fileStore: () => store });

    binding.onLocalChange([image()], { [FILE_ID]: fileData() });

    await vi.waitFor(() => expect(doc.getMap('files').get(FILE_ID)).toBeDefined());
    expect(stored.get(FILE_ID)?.type).toBe('image/png');
    expect(doc.getMap('files').get(FILE_ID)).toEqual({
      mimeType: 'image/png',
      created: 1700000000000,
    });
    expect(JSON.stringify(doc.getMap('files').toJSON())).not.toContain('data:');
    expect(JSON.stringify(doc.getMap('elements').toJSON())).not.toContain('data:');
  });

  it('uploads a file once however often the scene changes while it is uploading', async () => {
    const doc = new Y.Doc();
    const { store } = memoryStore();
    const binding = new ExcalidrawYjsBinding(doc, { fileStore: () => store });
    const scene = [image()];
    const files = { [FILE_ID]: fileData() } as BinaryFiles;

    binding.onLocalChange(scene, files);
    binding.onLocalChange(scene, files);
    await vi.waitFor(() => expect(doc.getMap('files').has(FILE_ID)).toBe(true));
    binding.onLocalChange(scene, files);

    expect(store.put).toHaveBeenCalledTimes(1);
  });

  it('does not upload a file the document already lists, or one no image shows', async () => {
    const doc = new Y.Doc();
    doc.getMap('files').set(FILE_ID, { mimeType: 'image/png', created: 1 });
    const { store } = memoryStore();
    const binding = new ExcalidrawYjsBinding(doc, { fileStore: () => store });

    binding.onLocalChange([image()], { [FILE_ID]: fileData() });
    binding.onLocalChange([rectangle()], { other0000: fileData('other0000') });
    await Promise.resolve();

    expect(store.put).not.toHaveBeenCalled();
  });

  it('uploads an image again that is inserted after its file and entry were removed (ADR 0039)', async () => {
    const doc = new Y.Doc();
    const { store, stored } = memoryStore();
    const binding = new ExcalidrawYjsBinding(doc, { fileStore: () => store });
    const files = { [FILE_ID]: fileData() } as BinaryFiles;
    binding.onLocalChange([image()], files);
    await vi.waitFor(() => expect(doc.getMap('files').has(FILE_ID)).toBe(true));

    binding.onLocalChange([{ ...image(), isDeleted: true, version: 2 }], files);
    doc.getMap('files').delete(FILE_ID);
    stored.clear();
    binding.onLocalChange([{ ...image(), version: 3 }], files);

    await vi.waitFor(() => expect(doc.getMap('files').has(FILE_ID)).toBe(true));
    expect(stored.has(FILE_ID)).toBe(true);
  });

  it('keeps images local when the host gave no file store', () => {
    const doc = new Y.Doc();
    const binding = new ExcalidrawYjsBinding(doc);

    binding.onLocalChange([image()], { [FILE_ID]: fileData() });

    expect(doc.getMap('files').size).toBe(0);
  });

  it('takes the image off the board and reports when the upload fails', async () => {
    const doc = new Y.Doc();
    const store: FileStore = {
      put: vi.fn(() => Promise.reject(new Error('A file is at most 10485760 bytes.'))),
      get: vi.fn(),
    };
    const onError = vi.fn();
    const binding = new ExcalidrawYjsBinding(doc, { fileStore: () => store, onError });
    const element = image();
    const { api, elements } = createMockApi([element]);
    binding.attach(api);

    binding.onLocalChange([element], { [FILE_ID]: fileData() });

    await vi.waitFor(() => expect(onError).toHaveBeenCalled());
    expect(onError.mock.calls[0][0].message).toBe('A file is at most 10485760 bytes.');
    expect(elements().find((e) => e.id === element.id)?.isDeleted).toBe(true);
    expect(doc.getMap('files').has(FILE_ID)).toBe(false);
  });

  const words = () => ({
    imageNotStored: 'nicht gespeichert',
    imageNotLoaded: 'nicht geladen',
    imageWaiting: 'wartet',
  });

  it.each([
    ['its own words', words, 'nicht gespeichert'],
    ['English without words', undefined, en.errorImageNotStored],
  ])('reports an upload that fails without an Error in %s', async (_, messages, expected) => {
    const store: FileStore = { put: vi.fn(() => Promise.reject({ status: 500 })), get: vi.fn() };
    const onError = vi.fn();
    const binding = new ExcalidrawYjsBinding(new Y.Doc(), {
      fileStore: () => store,
      onError,
      messages,
    });
    const element = image();
    const { api } = createMockApi([element]);
    binding.attach(api);

    binding.onLocalChange([element], { [FILE_ID]: fileData() });

    await vi.waitFor(() => expect(onError).toHaveBeenCalled());
    expect(onError.mock.calls[0][0].message).toBe(expected);
  });

  it.each([
    ['its own words', words, 'nicht geladen'],
    ['English without words', undefined, en.errorImageNotLoaded],
  ])('reports a download that fails in %s', async (_, messages, expected) => {
    const doc = new Y.Doc();
    const store: FileStore = {
      put: vi.fn(),
      get: vi.fn(() => Promise.reject(new Error('Http failure response: 500'))),
    };
    const onError = vi.fn();
    const element = image();
    doc.getMap('elements').set(element.id, element);
    doc.getMap('files').set(FILE_ID, { mimeType: 'image/png', created: 1 });
    const binding = new ExcalidrawYjsBinding(doc, { fileStore: () => store, onError, messages });
    const { api } = createMockApi([]);

    binding.attach(api);

    await vi.waitFor(() => expect(onError).toHaveBeenCalled());
    expect(onError.mock.calls[0][0].message).toBe(expected);
  });

  describe('an upload that fails for the moment (#1078)', () => {
    const later = () =>
      Object.assign(new Error('The image could not be saved.'), { retryable: true });

    beforeEach(() => {
      vi.useFakeTimers();
      vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    });
    afterEach(() => {
      vi.useRealTimers();
      vi.restoreAllMocks();
    });

    /** A binding with one image on its scene whose uploads fail for the moment until `put` is told otherwise. */
    function inserted({ connected = true } = {}) {
      const doc = new Y.Doc();
      const put = vi.fn<FileStore['put']>(() => Promise.reject(later()));
      const onError = vi.fn<(error: Error) => void>();
      const state = { connected };
      const binding = new ExcalidrawYjsBinding(doc, {
        fileStore: () => ({ put, get: vi.fn() }),
        onError,
        isConnected: () => state.connected,
      });
      const element = image();
      const scene = createMockApi([element]);
      binding.attach(scene.api);
      const change = () => binding.onLocalChange(scene.elements(), { [FILE_ID]: fileData() });
      const remove = () => {
        scene.api.updateScene({
          elements: [{ ...element, isDeleted: true, version: element.version + 1 }],
        });
        change();
      };
      change();
      return { doc, put, onError, state, binding, element, change, remove, ...scene };
    }

    const wait = (ms: number) => vi.advanceTimersByTimeAsync(ms);

    it('keeps the element and tries again with a growing delay, up to 30 s', async () => {
      const { put, elements, doc, element } = inserted();
      await wait(0);

      expect(elements().find((e) => e.id === element.id)?.isDeleted).toBe(false);
      expect(doc.getMap('elements').has(element.id)).toBe(true);
      let tries = 1;
      for (const delay of [2_000, 4_000, 8_000, 16_000, 30_000, 30_000]) {
        await wait(delay - 1);
        expect(put).toHaveBeenCalledTimes(tries);
        await wait(1);
        expect(put).toHaveBeenCalledTimes(++tries);
      }
    });

    it('shares the file once a later try stores it, and stops trying', async () => {
      const { put, doc } = inserted();
      await wait(0);
      put.mockResolvedValue(undefined);

      await wait(2_000);
      await wait(60_000);

      expect(put).toHaveBeenCalledTimes(2);
      expect(put.mock.calls[1][0].size).toBeGreaterThan(0);
      expect(doc.getMap('files').get(FILE_ID)).toEqual({
        mimeType: 'image/png',
        created: 1700000000000,
      });
    });

    it('starts no other attempt when the scene changes', async () => {
      const { put, change } = inserted();
      change();
      await wait(0);
      change();
      change();
      await wait(1_999);

      expect(put).toHaveBeenCalledTimes(1);
    });

    it('tells the person once per image while the board is connected', async () => {
      const { onError, binding } = inserted();
      await wait(2_000);
      binding.synced();
      await wait(10_000);

      expect(onError).toHaveBeenCalledTimes(1);
      expect(onError.mock.calls[0][0].message).toBe(en.errorImageWaiting);
    });

    it('says nothing during an outage', async () => {
      const { onError, put } = inserted({ connected: false });
      await wait(20_000);

      expect(put.mock.calls.length).toBeGreaterThan(1);
      expect(onError).not.toHaveBeenCalled();
      expect(console.warn).toHaveBeenCalled();
    });

    it('tries at once when the board is synced again, and starts the delays over', async () => {
      const { put, binding } = inserted({ connected: false });
      await wait(2_000 + 4_000 + 8_000);
      expect(put).toHaveBeenCalledTimes(4);

      binding.synced();
      await wait(0);
      expect(put).toHaveBeenCalledTimes(5);
      await wait(2_000);
      expect(put).toHaveBeenCalledTimes(6);
    });

    it('tries again at once when the board was synced during the attempt that failed', async () => {
      const { put, binding } = inserted({ connected: false });
      await wait(0);
      let fail: (error: Error) => void = () => undefined;
      put.mockImplementationOnce(() => new Promise((_, reject) => (fail = reject)));
      await wait(2_000);
      binding.synced();
      expect(put).toHaveBeenCalledTimes(2);

      fail(later());
      await wait(0);

      expect(put).toHaveBeenCalledTimes(3);
    });

    it('takes the image off the board when a later try is refused', async () => {
      const { put, onError, elements, element, doc } = inserted({ connected: false });
      await wait(0);
      put.mockRejectedValue(new Error('The image is too large.'));

      await wait(2_000);
      await wait(60_000);

      expect(put).toHaveBeenCalledTimes(2);
      expect(elements().find((e) => e.id === element.id)?.isDeleted).toBe(true);
      expect(onError.mock.calls.map(([error]) => error.message)).toEqual([
        'The image is too large.',
      ]);
      expect(doc.getMap('files').size).toBe(0);
    });

    it('uploads nothing more when the image is deleted while it waits', async () => {
      const { put, remove, binding } = inserted();
      await wait(0);

      remove();
      binding.synced();
      await wait(60_000);

      expect(put).toHaveBeenCalledTimes(1);
      expect(vi.getTimerCount()).toBe(0);
    });

    it('uploads nothing more when the image was deleted during the attempt that failed', async () => {
      const { put, remove, onError } = inserted();
      remove();
      await wait(60_000);

      expect(put).toHaveBeenCalledTimes(1);
      expect(onError).not.toHaveBeenCalled();
    });

    it('stops the attempts when the board is closed, also one that fails afterwards', async () => {
      const waiting = inserted();
      await wait(0);
      const running = inserted();

      waiting.binding.destroy();
      running.binding.destroy();
      await wait(60_000);

      expect(waiting.put).toHaveBeenCalledTimes(1);
      expect(running.put).toHaveBeenCalledTimes(1);
      expect(vi.getTimerCount()).toBe(0);
    });

    it('does not hold back what waits for running uploads, also while it is tried again', async () => {
      const { put, binding } = inserted();
      await wait(0);
      expect(binding.pending).toBe(0);
      put.mockImplementation(() => new Promise(() => undefined));

      await wait(2_000);

      expect(put).toHaveBeenCalledTimes(2);
      expect(binding.pending).toBe(0);
    });
  });

  describe('images kept on the device (#1151)', () => {
    beforeEach(() => {
      vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    });
    afterEach(() => {
      vi.restoreAllMocks();
    });

    /** A device that outlives the tabs, and a tab whose scene and document start as given. */
    function makeDevice() {
      const kept = new Map<string, BinaryFileData>();
      const storage: ImageStorage = {
        list: async () => [...kept.keys()],
        get: async (_board, id) => kept.get(id),
        put: async (_board, file) => void kept.set(file.id, file),
        remove: async (_board, id) => void kept.delete(id),
        close: () => undefined,
      };
      const openTab = ({
        doc = new Y.Doc(),
        put = vi.fn<FileStore['put']>(() => Promise.resolve()),
        elements = [] as OrderedExcalidrawElement[],
        access = { canWrite: true },
      } = {}) => {
        const binding = new ExcalidrawYjsBinding(doc, {
          fileStore: () => ({ put, get: vi.fn() }),
          canWrite: () => access.canWrite,
          waitingImages: new WaitingImages('b1', storage),
        });
        const scene = createMockApi(elements);
        binding.attach(scene.api);
        const insert = () => binding.onLocalChange(scene.elements(), { [FILE_ID]: fileData() });
        return { doc, put, binding, access, insert, ...scene };
      };
      return { kept, openTab };
    }
    const unreachable = () =>
      vi.fn<FileStore['put']>(() =>
        Promise.reject(Object.assign(new Error('No answer.'), { retryable: true })),
      );
    const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

    it('shows and uploads the image in the next tab, also when its element arrives after the sync', async () => {
      const { kept, openTab } = makeDevice();
      const element = image();
      const first = openTab({ elements: [element], put: unreachable() });
      first.insert();
      await vi.waitFor(() => expect(kept.has(FILE_ID)).toBe(true));
      await settle();
      first.binding.destroy();
      expect(kept.has(FILE_ID)).toBe(true); // the failed upload kept it

      const next = openTab();
      next.binding.synced();
      await settle();
      expect(next.put).not.toHaveBeenCalled(); // the board does not show it (yet)
      next.doc.getMap('elements').set(element.id, element); // the offline work is applied

      await vi.waitFor(() => expect(next.doc.getMap('files').has(FILE_ID)).toBe(true));
      expect(next.files[FILE_ID].dataURL).toBe(PNG);
      expect(next.put).toHaveBeenCalledTimes(1);
      await vi.waitFor(() => expect(kept.size).toBe(0));
    });

    it('removes the bytes when the image is deleted, and keeps them again when it comes back', async () => {
      const { kept, openTab } = makeDevice();
      const element = image();
      const tab = openTab({ elements: [element], put: unreachable() });
      tab.insert();
      await vi.waitFor(() => expect(kept.size).toBe(1));

      tab.api.updateScene({ elements: [{ ...element, isDeleted: true, version: 10 }] });
      tab.insert();
      await vi.waitFor(() => expect(kept.size).toBe(0));

      tab.api.updateScene({ elements: [{ ...element, version: 11 }] });
      tab.insert();
      await vi.waitFor(() => expect(kept.size).toBe(1));
      tab.binding.destroy();
    });

    it('keeps the bytes when the board is closed before the reference of an upload was written', async () => {
      const { kept, openTab } = makeDevice();
      let finish = () => {};
      const put = vi.fn<FileStore['put']>(() => new Promise((resolve) => (finish = resolve)));
      const tab = openTab({ elements: [image()], put });
      tab.insert();
      await vi.waitFor(() => expect(kept.size).toBe(1));

      tab.binding.destroy();
      finish();
      await settle();

      expect(kept.size).toBe(1);
    });

    it('stores and uploads nothing on a read-only canvas, and starts when it becomes writable', async () => {
      const { kept, openTab } = makeDevice();
      const tab = openTab({ elements: [image()], access: { canWrite: false } });
      tab.files[FILE_ID] = fileData();
      tab.insert();
      tab.binding.synced();
      await settle();
      expect(kept.size).toBe(0);
      expect(tab.put).not.toHaveBeenCalled();

      tab.access.canWrite = true;
      tab.binding.writable();

      await vi.waitFor(() => expect(tab.doc.getMap('files').has(FILE_ID)).toBe(true));
    });

    it('leaves the image on the board when an upload fails because the canvas became read-only', async () => {
      const { openTab } = makeDevice();
      const put = vi.fn<FileStore['put']>(() => Promise.reject(new Error('Not allowed.')));
      const tab = openTab({ elements: [image()], put });
      tab.insert();
      tab.access.canWrite = false;
      await settle();

      expect(tab.elements()[0].isDeleted).toBe(false);
    });
  });

  it('settles at once when nothing is being fetched or uploaded', async () => {
    const binding = new ExcalidrawYjsBinding(new Y.Doc());

    const started = Date.now();
    await binding.whenSettled(5_000, 10);

    expect(Date.now() - started).toBeLessThan(500);
    expect(binding.pending).toBe(0);
  });

  it('waits for a file that is being fetched, and gives up after the timeout when it never arrives', async () => {
    const doc = new Y.Doc();
    let release!: (blob: Blob) => void;
    const store: FileStore = {
      put: vi.fn(),
      get: vi.fn(() => new Promise<Blob>((resolve) => (release = resolve))),
    };
    const element = image();
    doc.getMap('elements').set(element.id, element);
    doc.getMap('files').set(FILE_ID, { mimeType: 'image/png', created: 42 });
    const binding = new ExcalidrawYjsBinding(doc, { fileStore: () => store });
    const { api } = createMockApi([]);
    binding.attach(api);
    expect(binding.pending).toBe(1);

    let settled = false;
    const waiting = binding.whenSettled(5_000, 10).then(() => (settled = true));
    await new Promise((resolve) => setTimeout(resolve, 60));
    expect(settled).toBe(false);

    release(new Blob([Uint8Array.from([137, 80, 78, 71])], { type: 'image/png' }));
    await waiting;
    expect(binding.pending).toBe(0);

    // A file that never comes: the wait ends at the timeout.
    const stuck = new ExcalidrawYjsBinding(doc, {
      fileStore: () => ({ put: vi.fn(), get: () => new Promise<Blob>(() => undefined) }),
    });
    stuck.attach(createMockApi([]).api);
    const before = Date.now();
    await stuck.whenSettled(80, 10);
    expect(Date.now() - before).toBeGreaterThanOrEqual(70);
  });

  it('loads the file of a remote image that the document lists', async () => {
    const doc = new Y.Doc();
    const { store, stored } = memoryStore();
    stored.set(FILE_ID, new Blob([Uint8Array.from([137, 80, 78, 71])], { type: 'image/png' }));
    const element = image();
    doc.getMap('elements').set(element.id, element);
    doc.getMap('files').set(FILE_ID, { mimeType: 'image/png', created: 42 });
    const binding = new ExcalidrawYjsBinding(doc, { fileStore: () => store });
    const { api, addFiles, files } = createMockApi([]);

    binding.attach(api);

    await vi.waitFor(() => expect(addFiles).toHaveBeenCalledTimes(1));
    expect(files[FILE_ID]).toMatchObject({
      id: FILE_ID,
      mimeType: 'image/png',
      created: 42,
      dataURL: expect.stringMatching(/^data:image\/png;base64,/),
    });
  });

  it('loads a file that is listed after its image arrived, and only once', async () => {
    const doc = new Y.Doc();
    const { store, stored } = memoryStore();
    stored.set(FILE_ID, new Blob([Uint8Array.from([1, 2, 3])], { type: 'image/png' }));
    const element = image();
    doc.getMap('elements').set(element.id, element);
    const binding = new ExcalidrawYjsBinding(doc, { fileStore: () => store });
    const { api, addFiles } = createMockApi([]);
    binding.attach(api);
    expect(store.get).not.toHaveBeenCalled(); // not listed yet: nothing to fetch, no 404

    doc.getMap('files').set(FILE_ID, { mimeType: 'image/png', created: 1 });

    await vi.waitFor(() => expect(addFiles).toHaveBeenCalledTimes(1));
    doc.getMap('files').set('another-id', { mimeType: 'image/png', created: 2 }); // a later change
    await Promise.resolve();
    expect(store.get).toHaveBeenCalledTimes(1);
  });

  it('reports a file that cannot be loaded and tries again at the next change', async () => {
    const doc = new Y.Doc();
    let fail = true;
    const store: FileStore = {
      put: vi.fn(),
      get: vi.fn(() =>
        fail
          ? Promise.reject(new Error('down'))
          : Promise.resolve(new Blob([new Uint8Array(3)], { type: 'image/png' })),
      ),
    };
    const onError = vi.fn();
    const element = image();
    doc.getMap('elements').set(element.id, element);
    doc.getMap('files').set(FILE_ID, { mimeType: 'image/png', created: 1 });
    const binding = new ExcalidrawYjsBinding(doc, { fileStore: () => store, onError });
    const { api, addFiles } = createMockApi([]);
    binding.attach(api);
    await vi.waitFor(() => expect(onError).toHaveBeenCalledTimes(1));

    fail = false;
    doc.getMap('files').set('another-id', { mimeType: 'image/png', created: 2 });

    await vi.waitFor(() => expect(addFiles).toHaveBeenCalledTimes(1));
  });

  it('carries an image from one client to the other through the store', async () => {
    const { store } = memoryStore();
    const docA = new Y.Doc();
    const docB = new Y.Doc();
    docA.on('update', (update: Uint8Array) => Y.applyUpdate(docB, update));
    const a = new ExcalidrawYjsBinding(docA, { fileStore: () => store });
    const b = new ExcalidrawYjsBinding(docB, { fileStore: () => store });
    const apiB = createMockApi([]);
    b.attach(apiB.api);

    const element = image();
    a.onLocalChange([element], { [FILE_ID]: fileData() });

    await vi.waitFor(() => expect(apiB.files[FILE_ID]?.dataURL).toBe(PNG));
  });
});
