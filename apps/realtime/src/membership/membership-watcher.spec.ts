import { describe, expect, it, vi } from 'vitest';
import type { WebSocket } from 'ws';
import * as Y from 'yjs';
import type { YjsRoomRegistry } from '../yjs/yjs-room-registry.js';
import type { MembershipSource } from './membership-source.js';
import { MembershipWatcher } from './membership-watcher.js';

const socket = (send: () => void) =>
  ({ readyState: 1, OPEN: 1, send: vi.fn(send), close: vi.fn() }) as unknown as WebSocket;

describe('MembershipWatcher telling a socket its new role', () => {
  it('keeps the new role and goes on with the other sockets when a send fails', async () => {
    const broken = socket(() => {
      throw new Error('gone');
    });
    const fine = socket(() => undefined);
    const memberBySocket = new Map([
      [broken, { sub: 'ed', role: 'editor' }],
      [fine, { sub: 'ed', role: 'editor' }],
    ]);
    const room = {
      boardId: 'b',
      doc: new Y.Doc(),
      clients: new Set([broken, fine]),
      memberBySocket,
    };
    const watcher = new MembershipWatcher(
      { activeRooms: () => [room] } as unknown as YjsRoomRegistry,
      { roleOf: async () => 'viewer' } as unknown as MembershipSource,
      { intervalMs: 0 },
    );

    await watcher.check();

    expect([...memberBySocket.values()].map((member) => member.role)).toEqual(['viewer', 'viewer']);
    expect(fine.send).toHaveBeenCalledTimes(1);
  });
});
