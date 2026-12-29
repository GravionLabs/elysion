import 'fake-indexeddb/auto';
import { convertToExcalidrawElements } from '@excalidraw/excalidraw';
import type * as ExcalidrawModule from '@excalidraw/excalidraw';
import type { BinaryFileData } from '@excalidraw/excalidraw/types';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import { useEffect, useState } from 'react';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { CanvasApp } from './CanvasApp';
import type { FileStore } from './yjs/files';
import { startTestYjsServer, type TestYjsServer } from './yjs/test-yjs-server';
import { IndexedDbImageStorage } from './yjs/waiting-image-storage';

/** When Excalidraw is mounted: at once, unless a test holds it back (as a slow language file does). */
const excalidraw = vi.hoisted(() => ({ mayMount: Promise.resolve() }));
vi.mock('@excalidraw/excalidraw', async (importOriginal) => {
  const actual = await importOriginal<typeof ExcalidrawModule>();
  const Excalidraw: typeof actual.Excalidraw = Object.assign(
    (props: React.ComponentProps<typeof actual.Excalidraw>) => {
      const [mounted, setMounted] = useState(false);
      useEffect(() => {
        void excalidraw.mayMount.then(() => setMounted(true));
      }, []);
      return mounted ? <actual.Excalidraw {...props} /> : null;
    },
    actual.Excalidraw,
  );
  return { ...actual, Excalidraw };
});

const PNG =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';
const FILE_ID = 'abcdef0123456789abcdef0123456789abcdef01';

describe('a board whose waiting image an earlier tab left on the device (#1151)', () => {
  let server: TestYjsServer;
  const device = new IndexedDbImageStorage();
  beforeAll(async () => {
    server = await startTestYjsServer();
  });
  afterAll(async () => {
    device.close();
    await server.close();
  });
  afterEach(() => {
    cleanup();
    excalidraw.mayMount = Promise.resolve();
  });

  /** The server has the element, the device has the bytes, and nobody has the file. */
  async function leftBehind() {
    const board = `waiting-${crypto.randomUUID()}`;
    const doc = server.docOf(board);
    const [rectangle] = convertToExcalidrawElements([
      { type: 'rectangle', x: 0, y: 0, width: 10, height: 10 },
    ]);
    doc.getMap('elements').set(rectangle.id, {
      ...rectangle,
      type: 'image',
      fileId: FILE_ID,
      status: 'pending',
      scale: [1, 1],
      crop: null,
    });
    await device.put(board, {
      id: FILE_ID,
      dataURL: PNG,
      mimeType: 'image/png',
      created: 1700000000000,
    } as BinaryFileData);
    const put = vi.fn<FileStore['put']>(() => Promise.resolve());
    const synced = vi.fn();
    const canvas = (readOnly: boolean) => (
      <CanvasApp
        boardId={board}
        yjsServerUrl={server.url}
        readOnly={readOnly}
        imagesEnabled
        fileStore={{ put, get: () => Promise.reject(new Error('not found')) }}
        onSynced={synced}
      />
    );
    return { board, files: doc.getMap('files'), put, synced, canvas };
  }

  it('uploads it for everybody and removes it from the device', async () => {
    const { board, files, put, canvas } = await leftBehind();

    render(canvas(false));

    await waitFor(() =>
      expect(files.get(FILE_ID)).toEqual({ mimeType: 'image/png', created: 1700000000000 }),
    );
    expect(put).toHaveBeenCalledOnce();
    await waitFor(async () => expect(await device.list(board)).toEqual([]));
  });

  it('uploads it also when the board is synced before Excalidraw is there', async () => {
    const { files, put, synced, canvas } = await leftBehind();
    let mount = () => {};
    excalidraw.mayMount = new Promise((resolve) => (mount = resolve));
    render(canvas(false));
    await waitFor(() => expect(synced).toHaveBeenCalled());
    expect(put).not.toHaveBeenCalled();

    mount();

    await waitFor(() => expect(files.has(FILE_ID)).toBe(true));
    expect(put).toHaveBeenCalledOnce();
  });

  it('uploads nothing while the canvas is read-only, and does once it may write', async () => {
    const { board, files, put, synced, canvas } = await leftBehind();
    const { rerender } = render(canvas(true));
    await screen.findByTestId('elysion-zoom-in');
    await waitFor(() => expect(synced).toHaveBeenCalled());
    await new Promise((resolve) => setTimeout(resolve, 200)); // what a writer does would be under way
    expect(put).not.toHaveBeenCalled();
    expect(await device.list(board)).toEqual([FILE_ID]);

    rerender(canvas(false));

    await waitFor(() => expect(files.has(FILE_ID)).toBe(true));
    expect(put).toHaveBeenCalledOnce();
  });
});
