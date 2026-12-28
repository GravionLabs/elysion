import 'fake-indexeddb/auto';
import type { OrderedExcalidrawElement } from '@excalidraw/excalidraw/element/types';
import type { BinaryFileData } from '@excalidraw/excalidraw/types';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { IndexedDbImageStorage, WAITING_IMAGES_DB } from './waiting-image-storage';
import { type ImageStorage, WaitingImages } from './waiting-images';

const file = (id: string) =>
  ({
    id,
    dataURL: `data:image/png;base64,${id}`,
    mimeType: 'image/png',
    created: 1,
  }) as BinaryFileData;

const image = (fileId: string, isDeleted = false) =>
  ({ type: 'image', fileId, isDeleted }) as unknown as OrderedExcalidrawElement;

/** A device in memory; `failing` makes every access fail. */
class MemoryDevice implements ImageStorage {
  readonly files = new Map<string, BinaryFileData>();
  failing = false;

  async list(boardId: string) {
    this.#check();
    const prefix = `${boardId}/`;
    return [...this.files.keys()]
      .filter((key) => key.startsWith(prefix))
      .map((key) => key.slice(prefix.length));
  }
  async get(boardId: string, fileId: string) {
    this.#check();
    return this.files.get(`${boardId}/${fileId}`);
  }
  async put(boardId: string, added: BinaryFileData) {
    this.#check();
    this.files.set(`${boardId}/${added.id}`, added);
  }
  async remove(boardId: string, fileId: string) {
    this.#check();
    this.files.delete(`${boardId}/${fileId}`);
  }
  close() {}

  #check() {
    if (this.failing) throw new Error('QuotaExceededError');
  }
}

const settle = () => new Promise((resolve) => setTimeout(resolve, 0));
const never = () => false;

describe('WaitingImages', () => {
  it('gives a later tab the images of its board only', async () => {
    const device = new MemoryDevice();
    await new WaitingImages('b1', device).keep(file('f1'));
    await new WaitingImages('b2', device).keep(file('f2'));

    const later = new WaitingImages('b1', device);
    await later.find();

    expect(later.review(() => [image('f1'), image('f2')], never)).toEqual(['f1']);
    expect(await later.read('f1')).toEqual(file('f1'));
  });

  it.each([
    ['was uploaded', [image('f1')], true, false],
    ['was deleted from the board', [image('f1', true)], false, false],
    ['is still shown by another element', [image('f1', true), image('f1')], false, true],
    ['is not known to the board (a rebuilt document)', [], false, true],
  ])('an image that %s', async (_case, elements, uploaded, kept) => {
    const device = new MemoryDevice();
    const images = new WaitingImages('b1', device);
    await images.keep(file('f1'));

    images.review(
      () => elements,
      () => uploaded,
    );
    await settle();

    expect(device.files.has('b1/f1')).toBe(kept);
  });

  it('removes an image whose write was still running', async () => {
    const device = new MemoryDevice();
    const images = new WaitingImages('b1', device);

    const keeping = images.keep(file('f1'));
    images.review(() => [image('f1', true)], never);
    await keeping;
    await settle();

    expect(device.files.size).toBe(0);
  });

  it('does not fail when the device cannot store, and stores at a later try', async () => {
    const device = new MemoryDevice();
    device.failing = true;
    const images = new WaitingImages('b1', device);

    await images.keep(file('f1'));
    await images.find();
    expect(await images.read('f1')).toBeUndefined();

    device.failing = false;
    await images.keep(file('f1'));
    expect(device.files.has('b1/f1')).toBe(true);
  });

  it('leaves the images on the device when the canvas is taken down, and stores nothing more', async () => {
    const device = new MemoryDevice();
    const images = new WaitingImages('b1', device);
    void images.keep(file('f1'));

    images.destroy();
    await images.keep(file('f2'));
    await settle();

    expect([...device.files.keys()]).toEqual(['b1/f1']);
  });
});

describe('IndexedDbImageStorage', () => {
  const open: IndexedDbImageStorage[] = [];
  const storage = () => {
    const made = new IndexedDbImageStorage();
    open.push(made);
    return made;
  };
  const deleteDatabase = () =>
    new Promise<string>((resolve, reject) => {
      const request = indexedDB.deleteDatabase(WAITING_IMAGES_DB);
      request.onsuccess = () => resolve('deleted');
      request.onblocked = () => resolve('blocked');
      request.onerror = () => reject(request.error);
    });

  afterEach(async () => {
    for (const made of open.splice(0)) made.close();
    await deleteDatabase();
    vi.unstubAllGlobals();
  });

  it('keeps the files per board over a closed connection', async () => {
    const first = storage();
    await first.put('b1', file('f1'));
    await first.put('b1', file('f2'));
    await first.put('b10', file('f3'));
    await first.remove('b1', 'f2');
    first.close();

    const second = storage();
    expect(await second.list('b1')).toEqual(['f1']);
    expect(await second.get('b1', 'f1')).toEqual(file('f1'));
    expect(await second.get('b1', 'f3')).toBeUndefined();
  });

  it('makes way for the logout while a board is open, and stores nothing after it', async () => {
    const images = new WaitingImages('b1', storage());
    await images.keep(file('f1'));

    expect(await deleteDatabase()).toBe('deleted');
    await images.keep(file('f2'));

    expect(await storage().list('b1')).toEqual([]);
  });

  it('rejects where the browser has no IndexedDB', async () => {
    vi.stubGlobal('indexedDB', undefined);
    await expect(storage().put('b1', file('f1'))).rejects.toThrow(TypeError);
    vi.unstubAllGlobals();
  });
});
