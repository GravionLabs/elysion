import { cleanup, render, screen, waitFor } from '@testing-library/react';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import * as Y from 'yjs';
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

  it('leaves the map of the comments to the next sync when it becomes writable during an outage', async () => {
    const synced = vi.fn();
    const status = vi.fn();
    const board = `writable-offline-${crypto.randomUUID()}`;
    const doc = server.docOf(board);
    const session = doc.getMap<Y.Map<unknown>>('session');
    const canvas = (readOnly: boolean) => (
      <CanvasApp
        boardId={board}
        yjsServerUrl={server.url}
        readOnly={readOnly}
        onSynced={synced}
        onStatusChange={status}
      />
    );
    const { rerender } = render(canvas(true));
    await screen.findByTestId('elysion-zoom-in');
    await waitFor(() => expect(synced).toHaveBeenCalled());

    server.dropConnections();
    await waitFor(() => expect(status).toHaveBeenLastCalledWith('disconnected'));
    rerender(canvas(false));
    // Somebody else comments first. Of two maps made concurrently the higher client id wins: the canvas's.
    doc.clientID = 1;
    const comments = new Y.Map<unknown>();
    comments.set('thread', new Y.Map());
    session.set('comments', comments);

    await waitFor(() => expect(synced).toHaveBeenCalledTimes(2), { timeout: 5000 });
    // What the canvas answers to the server's state may still be on its way.
    await new Promise((resolve) => setTimeout(resolve, 200));
    expect(session.get('comments')?.has('thread')).toBe(true);
  });
});
