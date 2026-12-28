import type { BoardRole } from '@elysion/shared-types';
import { describe, expect, it, vi } from 'vitest';
import type { WebSocket } from 'ws';
import * as Y from 'yjs';
import type { YjsRoomRegistry } from '../yjs/yjs-room-registry.js';
import { MembershipSource } from './membership-source.js';
import { MembershipWatcher } from './membership-watcher.js';

const socket = (send: () => void = () => undefined) =>
  ({ readyState: 1, OPEN: 1, send: vi.fn(send), close: vi.fn() }) as unknown as WebSocket;

const roomOf = (boardId: string, members: [WebSocket, string, BoardRole][]) => ({
  boardId,
  doc: new Y.Doc(),
  clients: new Set(members.map(([client]) => client)),
  memberBySocket: new Map(members.map(([client, sub, role]) => [client, { sub, role }])),
});

/** Answers per board with the given roles; a board without any fails. */
class FakeSource extends MembershipSource {
  readonly calls: [string, readonly string[]][] = [];

  constructor(private readonly answers: Record<string, Record<string, BoardRole | null>>) {
    super();
  }

  rolesOf(
    boardId: string,
    subs: readonly string[],
  ): Promise<ReadonlyMap<string, BoardRole | null>> {
    this.calls.push([boardId, subs]);
    const answer = this.answers[boardId];
    return answer
      ? Promise.resolve(new Map(Object.entries(answer)))
      : Promise.reject(new Error('backend down'));
  }
}

const watch = (rooms: ReturnType<typeof roomOf>[], source: MembershipSource) =>
  new MembershipWatcher({ activeRooms: () => rooms } as unknown as YjsRoomRegistry, source, {
    intervalMs: 0,
  });

describe('MembershipWatcher', () => {
  it('asks once per board and round about everybody on it, and not about a board without people', async () => {
    const source = new FakeSource({ a: { ann: 'owner', ed: 'editor' }, b: { ed: 'viewer' } });
    const watcher = watch(
      [
        roomOf('a', [
          [socket(), 'ann', 'owner'],
          [socket(), 'ed', 'editor'],
          [socket(), 'ed', 'editor'],
        ]),
        roomOf('b', [[socket(), 'ed', 'viewer']]),
        roomOf('empty', []),
      ],
      source,
    );

    await watcher.check();

    expect(source.calls).toEqual([
      ['a', ['ann', 'ed']],
      ['b', ['ed']],
    ]);
  });

  it('closes every socket of a person without a role with 4403, applies another role, and leaves the rest', async () => {
    const [gone1, gone2, lowered, same] = [socket(), socket(), socket(), socket()];
    const room = roomOf('b', [
      [gone1, 'gone', 'editor'],
      [gone2, 'gone', 'editor'],
      [lowered, 'ed', 'editor'],
      [same, 'ann', 'owner'],
    ]);

    await watch([room], new FakeSource({ b: { gone: null, ed: 'viewer', ann: 'owner' } })).check();

    for (const client of [gone1, gone2]) {
      expect(client.close).toHaveBeenCalledExactlyOnceWith(4403, expect.any(String));
    }
    expect(room.memberBySocket.get(lowered)?.role).toBe('viewer');
    expect(lowered.send).toHaveBeenCalledTimes(1);
    expect(lowered.close).not.toHaveBeenCalled();
    expect(same.send).not.toHaveBeenCalled();
    expect(same.close).not.toHaveBeenCalled();
  });

  it('keeps the connection and the role of a person the answer does not name', async () => {
    const [missing, gone] = [socket(), socket()];
    const room = roomOf('b', [
      [missing, 'ed', 'editor'],
      [gone, 'gone', 'editor'],
    ]);

    await watch([room], new FakeSource({ b: { gone: null } })).check();

    expect(missing.close).not.toHaveBeenCalled();
    expect(room.memberBySocket.get(missing)?.role).toBe('editor');
    expect(gone.close).toHaveBeenCalledTimes(1);
  });

  it('changes nothing on a board whose call failed, and still checks the others', async () => {
    const [kept, gone] = [socket(), socket()];
    const failing = roomOf('down', [[kept, 'ed', 'editor']]);

    await watch(
      [failing, roomOf('b', [[gone, 'ed', 'editor']])],
      new FakeSource({ b: { ed: null } }),
    ).check();

    expect(kept.close).not.toHaveBeenCalled();
    expect(failing.memberBySocket.get(kept)?.role).toBe('editor');
    expect(gone.close).toHaveBeenCalledTimes(1);
  });

  it('keeps the new role and goes on with the other sockets when a send fails', async () => {
    const broken = socket(() => {
      throw new Error('gone');
    });
    const fine = socket();
    const room = roomOf('b', [
      [broken, 'ed', 'editor'],
      [fine, 'ed', 'editor'],
    ]);

    await watch([room], new FakeSource({ b: { ed: 'viewer' } })).check();

    expect([...room.memberBySocket.values()].map((member) => member.role)).toEqual([
      'viewer',
      'viewer',
    ]);
    expect(fine.send).toHaveBeenCalledTimes(1);
  });
});
