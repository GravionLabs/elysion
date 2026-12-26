import { cleanup, render, screen, waitFor } from '@testing-library/react';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { CanvasApp } from './CanvasApp';
import { OfflineWork } from './yjs/offline-work';
import { startTestYjsServer, type TestYjsServer } from './yjs/test-yjs-server';

describe('a canvas that becomes writable after its first sync (#1077)', () => {
  let server: TestYjsServer;
  beforeAll(async () => {
    server = await startTestYjsServer();
  });
  afterAll(async () => {
    await server.close();
  });
  afterEach(cleanup);

  it('restores the work kept on the device and makes the map of the comments', async () => {
    const writable = vi.spyOn(OfflineWork.prototype, 'writable');
    const synced = vi.fn();
    const board = `writable-${crypto.randomUUID()}`;
    const session = server.docOf(board).getMap('session');
    const canvas = (readOnly: boolean) => (
      <CanvasApp boardId={board} yjsServerUrl={server.url} readOnly={readOnly} onSynced={synced} />
    );
    const { rerender } = render(canvas(true));
    await screen.findByTestId('elysion-zoom-in');
    await waitFor(() => expect(synced).toHaveBeenCalled());
    expect(writable).not.toHaveBeenCalled();
    expect(session.has('comments')).toBe(false);

    rerender(canvas(false));

    expect(writable).toHaveBeenCalledOnce();
    await waitFor(() => expect(session.has('comments')).toBe(true));
  });
});
