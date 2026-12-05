import { render, screen, waitFor } from '@testing-library/react';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { convertToExcalidrawElements } from '@excalidraw/excalidraw';
import { CanvasApp } from './CanvasApp';
import * as zoom from './zoom';
import { startTestYjsServer, type TestYjsServer } from './yjs/test-yjs-server';

// jsdom has no layout (the canvas is 0 by 0), so the zoom itself cannot be read: the spies see what is asked of Excalidraw.
vi.mock('./zoom', async (importOriginal) => {
  const actual = await importOriginal<typeof zoom>();
  return { ...actual, fitOnOpen: vi.fn(actual.fitOnOpen) };
});

describe('the view a board opens at (#954)', () => {
  let server: TestYjsServer;
  beforeAll(async () => {
    server = await startTestYjsServer();
  });
  afterAll(async () => {
    await server.close();
  });

  const open = async (rectangles: { x: number; width: number; height: number }[]) => {
    const board = `open-${crypto.randomUUID()}`;
    const elements = server.docOf(board).getMap('elements');
    for (const element of convertToExcalidrawElements(
      rectangles.map((r) => ({ type: 'rectangle' as const, y: 0, ...r })),
    ))
      elements.set(element.id, element);
    render(<CanvasApp boardId={board} yjsServerUrl={server.url} />);
    await screen.findByTestId('toolbar-rectangle');
    // The connection is up and the board is synced once the server has accepted it.
    await waitFor(() => expect(server.connectionUrls().length).toBeGreaterThan(0));
    await new Promise((resolve) => setTimeout(resolve, 200));
  };

  it('fits the elements of a board into the view once it is synced', async () => {
    vi.mocked(zoom.fitOnOpen).mockClear();
    await open([
      { x: 0, width: 20000, height: 10000 },
      { x: 30000, width: 20000, height: 10000 },
    ]);

    await waitFor(() => expect(zoom.fitOnOpen).toHaveBeenCalledTimes(1));
    const api = vi.mocked(zoom.fitOnOpen).mock.calls[0][0];
    expect(api.getSceneElements()).toHaveLength(2);
  });

  it('opens an empty board through the same path, which resets it to 100%', async () => {
    vi.mocked(zoom.fitOnOpen).mockClear();
    await open([]);

    await waitFor(() => expect(zoom.fitOnOpen).toHaveBeenCalledTimes(1));
    expect(vi.mocked(zoom.fitOnOpen).mock.calls[0][0].getSceneElements()).toHaveLength(0);
    expect(screen.getByTestId('elysion-zoom-reset').textContent?.trim()).toBe('100%');
  });
});
