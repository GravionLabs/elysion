import 'fake-indexeddb/auto';
import { waitFor } from '@testing-library/react';
import * as Y from 'yjs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { resetIndexedDbProbe } from '../yjs/offline-work';
import { YjsWebsocketClient } from '../yjs/YjsWebsocketClient';
import { LOCAL_BOARD_RESET_EVENT, LocalBoardSocket } from './local-board-socket';
import {
  copyLocalBoard,
  readLocalBoard,
  removeLocalBoard,
  restoreLocalBoard,
  writeLocalBoard,
} from './local-boards';

const clients: YjsWebsocketClient[] = [];
let boards = 0;
const nextBoard = () => `stored-${++boards}`;

/** Opens a board as the canvas does. */
async function join(boardId: string): Promise<YjsWebsocketClient> {
  let synced = false;
  const client = new YjsWebsocketClient(`ws://board.invalid/yjs?board=${boardId}`, new Y.Doc(), {
    WebSocketImpl: LocalBoardSocket,
    onSynced: () => (synced = true),
  });
  clients.push(client);
  await waitFor(() => expect(synced).toBe(true));
  return client;
}
const leave = () => clients.splice(0).forEach((client) => client.destroy());

const shown = (client: YjsWebsocketClient) => client.doc.getMap('board').toJSON();
const stored = async (boardId: string) => {
  const document = await readLocalBoard(boardId);
  if (!document) return null;
  const doc = new Y.Doc();
  Y.applyUpdate(doc, document);
  return doc.getMap('board').toJSON();
};
const documentWith = (key: string, value: unknown) => {
  const doc = new Y.Doc();
  doc.getMap('board').set(key, value);
  return Y.encodeStateAsUpdate(doc);
};

afterEach(leave);

describe.each([
  ['in IndexedDB', false],
  ['in the page, where the browser blocks IndexedDB', true],
])('the local boards %s', (_, blocked) => {
  beforeEach(() => {
    resetIndexedDbProbe();
    if (blocked) vi.stubGlobal('indexedDB', undefined);
  });
  afterEach(() => {
    leave();
    vi.unstubAllGlobals();
    resetIndexedDbProbe();
  });

  it('reads what was drawn, and nothing of a board that was never opened', async () => {
    const boardId = nextBoard();
    (await join(boardId)).doc.getMap('board').set('note', 'kept');
    leave();

    await waitFor(async () => expect(await stored(boardId)).toEqual({ note: 'kept' }));
    expect(await readLocalBoard(nextBoard())).toBeNull();
  });

  it('copies a board, and the two go their own ways', async () => {
    const source = nextBoard();
    const copy = nextBoard();
    await writeLocalBoard(source, documentWith('note', 'both'));

    await copyLocalBoard(source, copy);
    (await join(copy)).doc.getMap('board').set('more', 'copy only');
    leave();

    expect(await stored(source)).toEqual({ note: 'both' });
    expect(shown(await join(copy))).toEqual({ note: 'both', more: 'copy only' });
  });

  it('removes a board for good, also while it is open', async () => {
    const boardId = nextBoard();
    await writeLocalBoard(boardId, documentWith('note', 'old'));
    const open = await join(boardId);
    const reset = new Promise((resolve) =>
      window.addEventListener(LOCAL_BOARD_RESET_EVENT, resolve, { once: true }),
    );

    await removeLocalBoard(boardId);
    await reset;
    open.doc.getMap('board').set('late', true);
    leave();

    expect(await readLocalBoard(boardId)).toBeNull();
    expect(shown(await join(boardId))).toEqual({});
  });

  it('shows a written change in an open board and keeps what was there', async () => {
    const boardId = nextBoard();
    const open = await join(boardId);
    open.doc.getMap('board').set('mine', 1);

    await writeLocalBoard(boardId, documentWith('written', 2));

    await waitFor(() => expect(shown(open)).toEqual({ mine: 1, written: 2 }));
    leave();
    expect(shown(await join(boardId))).toEqual({ mine: 1, written: 2 });
  });

  it('restores a version in every open socket of the board, and can go back', async () => {
    const boardId = nextBoard();
    const tabs = [await join(boardId), await join(boardId)];
    const draw = (id: string, version: number, x: number) =>
      tabs[0].doc.getMap('elements').set(id, { x, version, isDeleted: false });
    const expectEverywhere = async (elements: Record<string, unknown>) => {
      for (const tab of tabs) {
        await waitFor(() => expect(tab.doc.getMap('elements').toJSON()).toMatchObject(elements));
      }
    };
    draw('a', 1, 10);
    await waitFor(async () => expect(await readLocalBoard(boardId)).not.toBeNull());
    const version = (await readLocalBoard(boardId))!;
    draw('a', 2, 500);
    draw('b', 1, 20);
    await expectEverywhere({ a: { x: 500 }, b: { x: 20 } });
    const before = (await readLocalBoard(boardId))!;

    await restoreLocalBoard(boardId, version);
    await expectEverywhere({ a: { x: 10 }, b: { isDeleted: true } });

    await restoreLocalBoard(boardId, before);
    await expectEverywhere({ a: { x: 500 }, b: { x: 20, isDeleted: false } });
    leave();
    expect((await join(boardId)).doc.getMap('elements').toJSON()).toMatchObject({
      a: { x: 500 },
      b: { isDeleted: false },
    });
  });
});

it('makes no database for a board that is only looked at', async () => {
  const boardId = nextBoard();

  await readLocalBoard(boardId);
  await copyLocalBoard(boardId, nextBoard());

  const names = (await indexedDB.databases()).map(({ name }) => name);
  expect(names.filter((name) => name?.endsWith(boardId))).toEqual([]);
});
