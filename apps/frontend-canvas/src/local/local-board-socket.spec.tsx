import 'fake-indexeddb/auto';
import { render, waitFor } from '@testing-library/react';
import * as awarenessProtocol from 'y-protocols/awareness';
import * as Y from 'yjs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { CanvasApp } from '../CanvasApp';
import { YjsWebsocketClient } from '../yjs/YjsWebsocketClient';
import { LOCAL_BOARD_RESET_EVENT, LocalBoardSocket } from './local-board-socket';

const clients: YjsWebsocketClient[] = [];
let boards = 0;
const nextBoard = () => `local-${++boards}`;

/** A client of a board on the local server, synced. */
async function join(boardId: string, doc = new Y.Doc()): Promise<YjsWebsocketClient> {
  let synced = false;
  const client = new YjsWebsocketClient(`ws://board.invalid/yjs?board=${boardId}`, doc, {
    WebSocketImpl: LocalBoardSocket,
    onSynced: () => (synced = true),
  });
  clients.push(client);
  await waitFor(() => expect(synced).toBe(true));
  return client;
}

const content = (client: YjsWebsocketClient) => client.doc.getMap('board').toJSON();

afterEach(() => {
  for (const client of clients.splice(0)) client.destroy();
});

describe('LocalBoardSocket', () => {
  it('keeps a change for the next client and server of the same board id', async () => {
    const boardId = nextBoard();
    const first = await join(boardId);
    first.doc.getMap('board').set('note', 'kept');
    clients.splice(0).forEach((client) => client.destroy());

    const again = await join(boardId);

    expect(content(again)).toEqual({ note: 'kept' });
  });

  it('brings in what a document held before it connected', async () => {
    const boardId = nextBoard();
    const doc = new Y.Doc();
    doc.getMap('board').set('early', 1);
    await join(boardId, doc);

    const other = await join(boardId);

    await waitFor(() => expect(content(other)).toEqual({ early: 1 }));
  });

  it('converges two clients that both changed the board', async () => {
    const boardId = nextBoard();
    const a = await join(boardId);
    const b = await join(boardId);

    a.doc.getMap('board').set('a', 1);
    b.doc.getMap('board').set('b', 2);

    await waitFor(() => {
      expect(content(a)).toEqual({ a: 1, b: 2 });
      expect(content(b)).toEqual({ a: 1, b: 2 });
    });
  });

  it("shows each client the other's awareness state and drops the one that closed", async () => {
    const boardId = nextBoard();
    const a = await join(boardId);
    a.awareness.setLocalStateField('name', 'Ada');
    const b = await join(boardId);
    b.awareness.setLocalStateField('name', 'Ben');
    const names = (client: YjsWebsocketClient) =>
      [...client.awareness.getStates().values()].map((state) => state['name'] as string).sort();

    await waitFor(() => {
      expect(names(a)).toEqual(['Ada', 'Ben']);
      expect(names(b)).toEqual(['Ada', 'Ben']);
    });
    b.destroy();

    await waitFor(() => expect(names(a)).toEqual(['Ada']));
  });

  it('tells the others that a client is gone when its page goes away', async () => {
    const boardId = nextBoard();
    const a = await join(boardId);
    const b = await join(boardId);
    await waitFor(() => expect(a.awareness.getStates().size).toBe(2));

    window.dispatchEvent(new Event('pagehide'));

    await waitFor(() => {
      expect([...a.awareness.getStates().keys()]).toEqual([a.doc.clientID]);
      expect([...b.awareness.getStates().keys()]).toEqual([b.doc.clientID]);
    });
  });

  it('keeps a client that another one timed out when that one closes', async () => {
    const boardId = nextBoard();
    const a = await join(boardId);
    const b = await join(boardId);
    const c = await join(boardId);
    b.awareness.setLocalStateField('name', 'Ben');
    const sees = (client: YjsWebsocketClient) => client.awareness.getStates().has(b.doc.clientID);
    await waitFor(() => expect(sees(a) && sees(c)).toBe(true));

    // What y-protocols does with a client that did not renew in time; the client sends it on.
    awarenessProtocol.removeAwarenessStates(a.awareness, [b.doc.clientID], 'timeout');
    await waitFor(() => expect(sees(c)).toBe(false));
    b.awareness.setLocalStateField('name', 'Ben');
    await waitFor(() => expect(sees(a) && sees(c)).toBe(true));
    const removed: number[] = [];
    c.awareness.on('change', (changes: { removed: number[] }) => removed.push(...changes.removed));

    a.destroy();
    // A change sent after the close arrives after everything the close sent.
    b.doc.getMap('board').set('after', true);

    await waitFor(() => expect(content(c)).toEqual({ after: true }));
    expect(removed).toEqual([a.doc.clientID]);
    expect(sees(c)).toBe(true);
  });

  it('keeps two board ids apart', async () => {
    const one = nextBoard();
    const two = nextBoard();
    const a = await join(one);
    const b = await join(two);

    a.doc.getMap('board').set('only', 'one');
    const alsoTwo = await join(two);
    const alsoOne = await join(one);

    await waitFor(() => expect(content(alsoOne)).toEqual({ only: 'one' }));
    expect(content(b)).toEqual({});
    expect(content(alsoTwo)).toEqual({});
    expect(b.awareness.getStates().has(a.doc.clientID)).toBe(false);
  });

  it('removes the stored board of one board id with a reset and cuts off who shows it', async () => {
    const gone = nextBoard();
    const stays = nextBoard();
    const open = await join(gone);
    open.doc.getMap('board').set('old', true);
    (await join(stays)).doc.getMap('board').set('other', true);
    const resets = vi.fn();
    const listener = (event: Event) => resets((event as CustomEvent).detail);
    window.addEventListener(LOCAL_BOARD_RESET_EVENT, listener);

    await LocalBoardSocket.reset(gone);
    await waitFor(() => expect(resets).toHaveBeenCalledWith({ boardId: gone }));
    window.removeEventListener(LOCAL_BOARD_RESET_EVENT, listener);
    open.doc.getMap('board').set('late', true);
    clients.splice(0).forEach((client) => client.destroy());

    expect(content(await join(gone))).toEqual({});
    expect(content(await join(stays))).toEqual({ other: true });
  });

  it('raises close for a socket that is closed, also before it opened', async () => {
    const socket = new LocalBoardSocket(`ws://board.invalid/yjs?board=${nextBoard()}`);
    const opened = vi.fn();
    const closed = vi.fn();
    socket.onopen = opened;
    socket.onclose = closed;

    expect(() => socket.send(new ArrayBuffer(0))).toThrow();
    socket.close(1000);

    await waitFor(() => expect(closed).toHaveBeenCalledOnce());
    expect(opened).not.toHaveBeenCalled();
    expect(socket.readyState).toBe(LocalBoardSocket.CLOSED);
  });
});

describe('CanvasApp on the local board server', () => {
  it('is connected and synced without a socket to /yjs', async () => {
    const network = vi.fn();
    vi.stubGlobal('WebSocket', network);
    const fetched = vi.spyOn(globalThis, 'fetch');
    const statuses: string[] = [];
    const synced = vi.fn();

    const view = render(
      <CanvasApp
        boardId={nextBoard()}
        webSocketImpl={LocalBoardSocket}
        onStatusChange={(status) => statuses.push(status)}
        onSynced={synced}
      />,
    );

    await waitFor(() => expect(synced).toHaveBeenCalled());
    expect(statuses).toEqual(['connecting', 'connected']);
    expect(network).not.toHaveBeenCalled();
    const requested = fetched.mock.calls.map(([input]) =>
      input instanceof Request ? input.url : input.toString(),
    );
    expect(requested.filter((url) => url.includes('/yjs'))).toEqual([]);
    view.unmount();
    vi.unstubAllGlobals();
    fetched.mockRestore();
  });
});
