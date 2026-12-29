import { EventEmitter } from 'node:events';
import type { IncomingMessage } from 'node:http';
import { Logger } from '@nestjs/common';
import { describe, expect, it, vi } from 'vitest';
import * as awarenessProtocol from 'y-protocols/awareness';
import * as Y from 'yjs';
import type { WebSocket } from 'ws';
import { InvalidWsTokenError, type WsTokenVerifier } from '../auth/ws-token-verifier.js';
import type { PresenceRelay } from '../presence/presence-relay.js';
import { InMemoryDocumentStore } from '../persistence/in-memory-document-store.js';
import { ConnectionMetrics } from '../metrics/connection-metrics.js';
import { inertDocumentRelay } from '../testing/fake-document-relay.js';
import * as decoding from 'lib0/decoding';
import * as encoding from 'lib0/encoding';
import * as syncProtocol from 'y-protocols/sync';
import { ClientSender } from './client-sender.js';
import { ConnectionWatcher } from './connection-watcher.js';
import { MESSAGE_HEARTBEAT, MESSAGE_ROLE, MESSAGE_SAVE_STATE } from './protocol.js';
import { MAX_DROPPED_VIEWER_WRITES, YjsGateway } from './yjs.gateway.js';
import { type YjsRoom, YjsRoomRegistry } from './yjs-room-registry.js';

function room(boardId: string): YjsRoom {
  const doc = new Y.Doc();
  return {
    boardId,
    doc,
    awareness: new awarenessProtocol.Awareness(doc),
    clients: new Set(),
    awarenessIdsBySocket: new Map(),
    sizeBytes: 0,
    memberBySocket: new Map(),
    saveFailing: false,
  };
}

function socket(): WebSocket {
  return Object.assign(new EventEmitter(), {
    readyState: 1,
    OPEN: 1,
    send: vi.fn(),
    close: vi.fn(),
  }) as unknown as WebSocket;
}

const request = (boardId: string, token: string | null = 'a-token') =>
  ({
    url: `/yjs?board=${boardId}${token === null ? '' : `&token=${token}`}`,
    headers: {},
  }) as IncomingMessage;

/** A verifier that accepts any token and says it is for `boardId`. */
const allowing = (boardId: string, role: 'owner' | 'editor' | 'viewer' = 'editor') =>
  ({
    verify: vi.fn(async () => ({ sub: 'kc-sub-1', boardId, role })),
  }) as unknown as WsTokenVerifier;
const flush = () => new Promise((resolve) => setTimeout(resolve, 0));

describe('YjsGateway joining a room', () => {
  it('reads the presence snapshot only after the presence subscription is active', async () => {
    const calls: string[] = [];
    let activate!: () => void;
    const presence = {
      subscribe: vi.fn(
        () =>
          new Promise<void>((resolve) => {
            calls.push('subscribe');
            activate = () => {
              calls.push('subscribed');
              resolve();
            };
          }),
      ),
      snapshot: vi.fn(async () => {
        calls.push('snapshot');
        return [];
      }),
    } as unknown as PresenceRelay;
    const registry = { getOrLoad: async (id: string) => room(id) } as unknown as YjsRoomRegistry;
    const gateway = new YjsGateway(registry, presence, allowing('board-1'));

    gateway.handleConnection(socket(), request('board-1'));
    await flush();
    expect(calls).toEqual(['subscribe']); // the snapshot waits for the subscription

    activate();
    await flush();

    expect(calls).toEqual(['subscribe', 'subscribed', 'snapshot']);
  });

  it('still reads the snapshot, and logs, when the subscription fails', async () => {
    const presence = {
      subscribe: vi.fn().mockRejectedValue(new Error('valkey down')),
      snapshot: vi.fn().mockResolvedValue([]),
    } as unknown as PresenceRelay;
    const registry = { getOrLoad: async (id: string) => room(id) } as unknown as YjsRoomRegistry;
    const gateway = new YjsGateway(registry, presence, allowing('board-1'));

    gateway.handleConnection(socket(), request('board-1'));
    await flush();

    expect(presence.snapshot).toHaveBeenCalledWith('board-1');
  });

  it('sends the sync handshake to the client before it waits for the subscription', async () => {
    const client = socket();
    const presence = {
      subscribe: vi.fn(() => new Promise<void>(() => undefined)), // never becomes active
      snapshot: vi.fn().mockResolvedValue([]),
    } as unknown as PresenceRelay;
    const registry = { getOrLoad: async (id: string) => room(id) } as unknown as YjsRoomRegistry;
    const gateway = new YjsGateway(registry, presence, allowing('board-1'));

    gateway.handleConnection(client, request('board-1'));
    await flush();

    expect(client.send).toHaveBeenCalledTimes(2); // sync step 1 and the role
  });
});

describe('YjsGateway admitting a connection', () => {
  const presence = {
    subscribe: vi.fn().mockResolvedValue(undefined),
    snapshot: vi.fn().mockResolvedValue([]),
  } as unknown as PresenceRelay;
  const setup = (verifier: WsTokenVerifier) => {
    const joined = room('board-1');
    const getOrLoad = vi.fn(async () => joined);
    const gateway = new YjsGateway(
      { getOrLoad, release: vi.fn().mockResolvedValue(undefined) } as unknown as YjsRoomRegistry,
      presence,
      verifier,
    );
    return { gateway, getOrLoad, joined };
  };

  it('lets a connection with a valid token for this board in and binds who it is', async () => {
    const { gateway, joined } = setup(allowing('board-1', 'viewer'));
    const client = socket();

    gateway.handleConnection(client, request('board-1'));
    await flush();

    expect(client.close).not.toHaveBeenCalled();
    expect(joined.clients.has(client)).toBe(true);
    expect(joined.memberBySocket.get(client)).toEqual({ sub: 'kc-sub-1', role: 'viewer' });
  });

  it('sends the role of the person once when the socket is admitted', async () => {
    const { gateway } = setup(allowing('board-1', 'viewer'));
    const client = socket();

    gateway.handleConnection(client, request('board-1'));
    await flush();

    const roles = vi
      .mocked(client.send)
      .mock.calls.map(([data]) => decoding.createDecoder(data as Uint8Array))
      .filter((decoder) => decoding.readVarUint(decoder) === MESSAGE_ROLE)
      .map((decoder) => JSON.parse(decoding.readVarString(decoder)) as unknown);
    expect(roles).toEqual([{ role: 'viewer' }]);
  });

  it.each([
    [30_000, [{ intervalMs: 30_000 }]],
    [0, []],
  ])(
    'sends the admitted socket one heartbeat with pings every %d ms, a refused one none',
    async (pingIntervalMs, expected) => {
      const sender = new ClientSender();
      const watcher = new ConnectionWatcher(
        new ConnectionMetrics(),
        {
          pingIntervalMs,
          maxBufferedBytes: 0,
          presenceMessagesPerSecond: 0,
          documentMessagesPerSecond: 0,
          lowestClientProtocol: 1,
        },
        sender,
      );
      const gateway = new YjsGateway(
        { getOrLoad: async () => room('board-1') } as unknown as YjsRoomRegistry,
        presence,
        allowing('board-1'),
        undefined,
        watcher,
        sender,
      );
      const heartbeats = (client: WebSocket) =>
        vi
          .mocked(client.send)
          .mock.calls.map(([data]) => decoding.createDecoder(data as Uint8Array))
          .filter((decoder) => decoding.readVarUint(decoder) === MESSAGE_HEARTBEAT)
          .map((decoder) => JSON.parse(decoding.readVarString(decoder)) as unknown);
      const [admitted, refused] = [socket(), socket()];

      gateway.handleConnection(admitted, request('board-1'));
      gateway.handleConnection(refused, request('board-2'));
      await flush();

      expect(heartbeats(admitted)).toEqual(expected);
      expect(heartbeats(refused)).toEqual([]);
    },
  );

  it('closes with 4401, without loading the board, when the token is missing or invalid', async () => {
    const rejecting = {
      verify: vi.fn(async () => {
        throw new InvalidWsTokenError('expired');
      }),
    } as unknown as WsTokenVerifier;
    const { gateway, getOrLoad } = setup(rejecting);
    const client = socket();

    gateway.handleConnection(client, request('board-1', null));
    await flush();

    expect(client.close).toHaveBeenCalledWith(4401, expect.any(String));
    expect(getOrLoad).not.toHaveBeenCalled();
  });

  it('closes with 4403, without loading the board, when the token is for another board', async () => {
    const { gateway, getOrLoad } = setup(allowing('other-board'));
    const client = socket();

    gateway.handleConnection(client, request('board-1'));
    await flush();

    expect(client.close).toHaveBeenCalledWith(4403, expect.any(String));
    expect(getOrLoad).not.toHaveBeenCalled();
  });

  describe('the protocol of the client (ADR 0037)', () => {
    const connect = async (query: string, boardOfToken = 'board-1') => {
      const joined = room('board-1');
      const getOrLoad = vi.fn(async () => joined);
      const gateway = new YjsGateway(
        { getOrLoad } as unknown as YjsRoomRegistry,
        presence,
        allowing(boardOfToken),
        undefined,
        undefined,
        undefined,
        undefined,
        {
          pingIntervalMs: 0,
          maxBufferedBytes: 0,
          presenceMessagesPerSecond: 0,
          documentMessagesPerSecond: 0,
          lowestClientProtocol: 2,
        },
      );
      const client = socket();
      gateway.handleConnection(client, {
        url: `/yjs?board=board-1&token=a-secret-token${query}`,
        headers: {},
      } as IncomingMessage);
      await flush();
      return { client, joined, getOrLoad };
    };

    it.each(['', '&protocol=1', '&protocol=new'])(
      'closes a client below the lowest number with 4410, without loading the board, and logs one line (%j)',
      async (query) => {
        const log = vi.spyOn(Logger.prototype, 'log');

        const { client, joined, getOrLoad } = await connect(query);

        expect(vi.mocked(client.close).mock.calls).toEqual([[4410, expect.any(String)]]);
        expect(getOrLoad).not.toHaveBeenCalled();
        expect(joined.clients.size).toBe(0);
        expect(log.mock.calls).toEqual([
          [{ boardId: 'board-1', protocol: 1, closeCode: 4410 }, expect.any(String)],
        ]);
        expect(JSON.stringify(log.mock.calls)).not.toContain('a-secret-token');
        log.mockRestore();
      },
    );

    it.each(['&protocol=2', '&protocol=3'])('lets a client with %s in', async (query) => {
      const { client, joined } = await connect(query);

      expect(client.close).not.toHaveBeenCalled();
      expect(joined.clients.has(client)).toBe(true);
    });

    it('checks the token first', async () => {
      const { client } = await connect('&protocol=1', 'other-board');

      expect(vi.mocked(client.close).mock.calls).toEqual([[4403, expect.any(String)]]);
    });
  });

  it('closes with 1011 when the check itself breaks, instead of letting the connection in', async () => {
    const broken = {
      verify: vi.fn(async () => {
        throw new Error('boom');
      }),
    } as unknown as WsTokenVerifier;
    const { gateway, joined } = setup(broken);
    const client = socket();

    gateway.handleConnection(client, request('board-1'));
    await flush();

    expect(client.close).toHaveBeenCalledWith(1011, expect.any(String));
    expect(joined.clients.size).toBe(0);
  });

  it('forgets who a connection was when it goes away', async () => {
    const { gateway, joined } = setup(allowing('board-1'));
    const client = socket();
    gateway.handleConnection(client, request('board-1'));
    await flush();

    gateway.handleDisconnect(client);

    expect(joined.memberBySocket.size).toBe(0);
  });

  it('still needs a board id, as before', async () => {
    const { gateway, getOrLoad } = setup(allowing('board-1'));
    const client = socket();

    gateway.handleConnection(client, { url: '/yjs?token=abc', headers: {} } as IncomingMessage);
    await flush();

    expect(client.close).toHaveBeenCalledWith(1008, 'Missing board id');
    expect(getOrLoad).not.toHaveBeenCalled();
  });
});

describe('YjsGateway and a save that keeps failing (#1091)', () => {
  it('tells a client that connects in between at its admission, a viewer too', async () => {
    const presence = {
      subscribe: vi.fn().mockResolvedValue(undefined),
      snapshot: vi.fn().mockResolvedValue([]),
      publish: vi.fn().mockResolvedValue(undefined),
      recordState: vi.fn().mockResolvedValue(undefined),
      removeState: vi.fn().mockResolvedValue(undefined),
    } as unknown as PresenceRelay;
    const store = new InMemoryDocumentStore();
    const save = vi.spyOn(store, 'save').mockRejectedValue(new Error('backend down'));
    const registry = new YjsRoomRegistry(presence, store, inertDocumentRelay(), {
      saveDebounceMs: 1,
      retryBaseMs: 1,
      retryMaxMs: 60_000,
    });
    const gateway = new YjsGateway(registry, presence, allowing('board-1', 'viewer'));
    const states = (client: WebSocket) =>
      vi
        .mocked(client.send)
        .mock.calls.map(([data]) => decoding.createDecoder(data as Uint8Array))
        .filter((decoder) => decoding.readVarUint(decoder) === MESSAGE_SAVE_STATE)
        .map((decoder) => JSON.parse(decoding.readVarString(decoder)) as unknown);

    const loaded = await registry.getOrLoad('board-1');
    const early = socket();
    gateway.handleConnection(early, request('board-1'));
    await flush();
    expect(states(early)).toEqual([]);

    loaded.doc.getMap('elements').set('a', '1');
    await vi.waitFor(() => expect(save.mock.calls.length).toBeGreaterThanOrEqual(3));
    await vi.waitFor(() => expect(states(early)).toEqual([{ failing: true }]));
    const late = socket();
    gateway.handleConnection(late, request('board-1'));
    await flush();

    expect(states(late)).toEqual([{ failing: true }]);
    save.mockRestore();
    await registry.onModuleDestroy();
  });
});

describe('YjsGateway and read-only viewers', () => {
  const presence = {
    subscribe: vi.fn().mockResolvedValue(undefined),
    snapshot: vi.fn().mockResolvedValue([]),
    publish: vi.fn().mockResolvedValue(undefined),
  } as unknown as PresenceRelay;

  async function join(role: 'owner' | 'editor' | 'viewer') {
    const joined = room('board-1');
    const gateway = new YjsGateway(
      {
        getOrLoad: async () => joined,
        release: vi.fn(),
        limits: { maxUpdateBytes: 2 * 1024 * 1024, maxDocumentBytes: 8 * 1024 * 1024 },
        fits: () => true,
        grew: () => undefined,
      } as unknown as YjsRoomRegistry,
      presence,
      allowing('board-1', role),
    );
    const client = socket();
    gateway.handleConnection(client, request('board-1'));
    await flush();
    (client.send as ReturnType<typeof vi.fn>).mockClear();
    return { client, joined };
  }

  /** What a client sends: a sync message of a given kind. */
  function syncMessage(write: (encoder: encoding.Encoder) => void): Buffer {
    const encoder = encoding.createEncoder();
    encoding.writeVarUint(encoder, 0); // MESSAGE_SYNC
    write(encoder);
    return Buffer.from(encoding.toUint8Array(encoder));
  }

  /** An update that sets a key in a document of its own. */
  function updateOf(key: string): Uint8Array {
    const source = new Y.Doc();
    let update!: Uint8Array;
    source.on('update', (u: Uint8Array) => (update = u));
    source.getMap('elements').set(key, 1);
    return update;
  }

  const send = async (client: WebSocket, data: Buffer) => {
    client.emit('message', data);
    await flush();
  };

  it('applies an update from an editor', async () => {
    const { client, joined } = await join('editor');

    await send(
      client,
      syncMessage((e) => syncProtocol.writeUpdate(e, updateOf('rect'))),
    );

    expect(joined.doc.getMap('elements').has('rect')).toBe(true);
  });

  it('drops an update from a viewer: not applied', async () => {
    const { client, joined } = await join('viewer');

    await send(
      client,
      syncMessage((e) => syncProtocol.writeUpdate(e, updateOf('rect'))),
    );

    expect(joined.doc.getMap('elements').has('rect')).toBe(false);
  });

  it('drops sync step 2 from a viewer too: it carries state, which is a write', async () => {
    const { client, joined } = await join('viewer');
    const source = new Y.Doc();
    source.getMap('elements').set('rect', 1);

    await send(
      client,
      syncMessage((e) => syncProtocol.writeSyncStep2(e, source)),
    );

    expect(joined.doc.getMap('elements').has('rect')).toBe(false);
  });

  it("answers a viewer's sync step 1 with the board state: viewing works", async () => {
    const { client, joined } = await join('viewer');
    joined.doc.getMap('elements').set('existing', 1);

    await send(
      client,
      syncMessage((e) => syncProtocol.writeSyncStep1(e, new Y.Doc())),
    );

    expect(client.send).toHaveBeenCalledTimes(1);
  });

  it("relays a viewer's awareness: cursors still work", async () => {
    const { client } = await join('viewer');
    const other = new awarenessProtocol.Awareness(new Y.Doc());
    other.setLocalState({ user: { name: 'Vera' } });
    const encoder = encoding.createEncoder();
    encoding.writeVarUint(encoder, 1); // MESSAGE_AWARENESS
    encoding.writeVarUint8Array(
      encoder,
      awarenessProtocol.encodeAwarenessUpdate(other, [other.clientID]),
    );

    await send(client, Buffer.from(encoding.toUint8Array(encoder)));

    expect(presence.publish).toHaveBeenCalledWith('board-1', expect.any(Uint8Array));
  });

  it('closes a viewer who keeps sending writes, with 4403, but not one who sent a few', async () => {
    const { client } = await join('viewer');
    const write = syncMessage((e) => syncProtocol.writeUpdate(e, updateOf('rect')));

    for (let i = 0; i < MAX_DROPPED_VIEWER_WRITES; i++) await send(client, write);
    expect(client.close).not.toHaveBeenCalled();
    await send(client, write);

    expect(client.close).toHaveBeenCalledWith(4403, 'Viewers cannot change the board');
  });
});

describe('YjsGateway limits and generations (ADR 0026)', () => {
  const presence = {
    subscribe: vi.fn().mockResolvedValue(undefined),
    snapshot: vi.fn().mockResolvedValue([]),
    publish: vi.fn().mockResolvedValue(undefined),
  } as unknown as PresenceRelay;

  const MAX_UPDATE = 1_000;
  async function join(
    options: { fits?: boolean; generation?: string | null; docGeneration?: string } = {},
  ) {
    const joined = room('board-1');
    if (options.docGeneration !== undefined) {
      joined.doc.getMap('meta').set('generation', options.docGeneration);
    }
    const release = vi.fn().mockResolvedValue(undefined);
    const gateway = new YjsGateway(
      {
        getOrLoad: async () => joined,
        release,
        limits: { maxUpdateBytes: MAX_UPDATE, maxDocumentBytes: 8 * 1024 * 1024 },
        fits: () => options.fits ?? true,
        grew: vi.fn(),
      } as unknown as YjsRoomRegistry,
      presence,
      allowing('board-1'),
    );
    const client = socket();
    const generation =
      options.generation === undefined || options.generation === null
        ? ''
        : `&generation=${encodeURIComponent(options.generation)}`;
    gateway.handleConnection(client, {
      url: `/yjs?board=board-1&token=t${generation}`,
      headers: {},
    } as IncomingMessage);
    await flush();
    (client.send as ReturnType<typeof vi.fn>).mockClear();
    return { client, joined, release };
  }

  const updateMessage = (update: Uint8Array): Buffer => {
    const encoder = encoding.createEncoder();
    encoding.writeVarUint(encoder, 0);
    syncProtocol.writeUpdate(encoder, update);
    return Buffer.from(encoding.toUint8Array(encoder));
  };
  const updateOf = (key: string, padding = 0): Uint8Array => {
    const source = new Y.Doc();
    let update!: Uint8Array;
    source.on('update', (u: Uint8Array) => (update = u));
    source.getMap('elements').set(key, 'x'.repeat(padding));
    return update;
  };
  const send = async (client: WebSocket, message: Buffer) => {
    (client as unknown as EventEmitter).emit('message', message);
    await flush();
  };

  it('closes a connection that sends an update over the size of one update, and does not apply it', async () => {
    const { client, joined } = await join();

    await send(client, updateMessage(updateOf('big', MAX_UPDATE * 2)));

    expect(client.close).toHaveBeenCalledWith(1009, expect.any(String));
    expect(joined.doc.getMap('elements').has('big')).toBe(false);
  });

  it('applies an update of the allowed size', async () => {
    const { client, joined } = await join();

    await send(client, updateMessage(updateOf('small', 100)));

    expect(client.close).not.toHaveBeenCalled();
    expect(joined.doc.getMap('elements').has('small')).toBe(true);
  });

  it('ignores a message of a type it does not know, and handles the next one', async () => {
    const { client, joined } = await join();
    const unknown = encoding.createEncoder();
    encoding.writeVarUint(unknown, 99);
    encoding.writeVarString(unknown, '{"new":true}');

    await send(client, Buffer.from(encoding.toUint8Array(unknown)));
    await send(client, updateMessage(updateOf('after')));

    expect(client.close).not.toHaveBeenCalled();
    expect(joined.doc.getMap('elements').has('after')).toBe(true);
  });

  it('answers an update that does not fit the board with board-full and does not apply it', async () => {
    const { client, joined } = await join({ fits: false });

    await send(client, updateMessage(updateOf('rect')));

    expect(client.close).not.toHaveBeenCalled();
    expect(joined.doc.getMap('elements').has('rect')).toBe(false);
    const sent = (client.send as ReturnType<typeof vi.fn>).mock.calls.map((call) => [
      ...(call[0] as Uint8Array),
    ]);
    expect(sent).toContainEqual([4]); // MESSAGE_BOARD_FULL
  });

  it('lets a first connection in, with or without a generation on the document', async () => {
    const plain = await join();
    const withDoc = await join({ docGeneration: 'g1' });

    expect(plain.client.close).not.toHaveBeenCalled();
    expect(withDoc.client.close).not.toHaveBeenCalled();
  });

  it('lets a client in that holds the generation of the document', async () => {
    const { client } = await join({ generation: 'g1', docGeneration: 'g1' });

    expect(client.close).not.toHaveBeenCalled();
  });

  it('closes a client that holds another generation with 4409, and lets the empty room go', async () => {
    const { client, joined, release } = await join({ generation: 'g1', docGeneration: 'g2' });

    expect(client.close).toHaveBeenCalledWith(4409, expect.any(String));
    expect(joined.clients.size).toBe(0);
    expect(release).toHaveBeenCalledWith(joined);
  });

  it('closes a client whose copy had no generation once the document has one', async () => {
    const { client } = await join({ generation: '', docGeneration: 'g2' });

    expect(client.close).toHaveBeenCalledWith(4409, expect.any(String));
  });

  it('lets a client whose copy had none in while the document has none either', async () => {
    const { client } = await join({ generation: '' });

    expect(client.close).not.toHaveBeenCalled();
  });
});

describe('YjsGateway and connections that are gone', () => {
  const presence = () =>
    ({
      publish: vi.fn().mockResolvedValue(undefined),
      subscribe: vi.fn().mockResolvedValue(undefined),
      snapshot: vi.fn().mockResolvedValue([]),
    }) as unknown as PresenceRelay;

  it('has a connection watched before its token is checked, and no longer after it closed', () => {
    const watcher = { watch: vi.fn(), unwatch: vi.fn() };
    const verifier = { verify: vi.fn(() => new Promise(() => undefined)) };
    const gateway = new YjsGateway(
      {} as YjsRoomRegistry,
      presence(),
      verifier as unknown as WsTokenVerifier,
      undefined,
      watcher as unknown as ConnectionWatcher,
    );
    const client = socket();

    gateway.handleConnection(client, request('board-1'));
    expect(watcher.watch).toHaveBeenCalledWith(client, undefined, expect.any(Object));

    gateway.handleDisconnect(client);
    expect(watcher.unwatch).toHaveBeenCalledWith(client);
  });

  it.each([
    ['the old', 0],
    ['the new', 1],
  ])(
    'keeps the presence another socket has announced too when %s socket closes first',
    async (_, first) => {
      const joined = room('board-1');
      const relay = presence();
      const gateway = new YjsGateway(
        {
          getOrLoad: async () => joined,
          release: vi.fn().mockResolvedValue(undefined),
        } as unknown as YjsRoomRegistry,
        relay,
        allowing('board-1'),
      );
      const sockets = [socket(), socket()];
      for (const client of sockets) gateway.handleConnection(client, request('board-1'));
      await flush();
      joined.awareness.setLocalState({ name: 'Ada' });
      const shared = joined.doc.clientID;
      for (const client of sockets) joined.awarenessIdsBySocket.set(client, new Set([shared]));
      const [closed, open] = [sockets[first], sockets[1 - first]];
      vi.mocked(open.send).mockClear();

      gateway.handleDisconnect(closed);

      expect(joined.awareness.getStates().has(shared)).toBe(true);
      expect(open.send).not.toHaveBeenCalled();
      expect(relay.publish).not.toHaveBeenCalled();

      gateway.handleDisconnect(open);

      expect(joined.awareness.getStates().has(shared)).toBe(false);
      expect(relay.publish).toHaveBeenCalledTimes(1);
    },
  );
});

describe('YjsGateway and the message budget of a connection', () => {
  /** Ten seconds' worth: ten presence messages and ten others. */
  const options = {
    pingIntervalMs: 0,
    maxBufferedBytes: 0,
    presenceMessagesPerSecond: 1,
    documentMessagesPerSecond: 1,
    lowestClientProtocol: 1,
  };

  async function connect(getOrLoadGate: Promise<void> = Promise.resolve()) {
    const joined = room('board-1');
    const publish = vi.fn().mockResolvedValue(undefined);
    const metrics = new ConnectionMetrics();
    const sender = { register: vi.fn(), send: vi.fn() } as unknown as ClientSender;
    const gateway = new YjsGateway(
      {
        getOrLoad: async () => {
          await getOrLoadGate;
          return joined;
        },
        release: vi.fn().mockResolvedValue(undefined),
        limits: { maxUpdateBytes: 1024, maxDocumentBytes: 1024 * 1024 },
        fits: () => true,
        grew: () => undefined,
      } as unknown as YjsRoomRegistry,
      {
        subscribe: vi.fn().mockResolvedValue(undefined),
        snapshot: vi.fn().mockResolvedValue([]),
        publish,
      } as unknown as PresenceRelay,
      allowing('board-1'),
      undefined,
      undefined,
      sender,
      metrics,
      options,
    );
    const other = socket();
    joined.clients.add(other);
    const client = socket();
    gateway.handleConnection(client, request('board-1'));
    await flush();
    const counted = async (sample: string) =>
      (await metrics.registry.metrics()).split('\n').find((line) => line.startsWith(`${sample} `));
    const sentToOther = () =>
      vi.mocked(sender.send).mock.calls.filter(([to]) => to === other).length;
    return { client, joined, publish, counted, sentToOther };
  }

  const presenceMessage = (() => {
    const awareness = new awarenessProtocol.Awareness(new Y.Doc());
    awareness.setLocalState({ name: 'Ada' });
    const encoder = encoding.createEncoder();
    encoding.writeVarUint(encoder, 1); // MESSAGE_AWARENESS
    encoding.writeVarUint8Array(
      encoder,
      awarenessProtocol.encodeAwarenessUpdate(awareness, [awareness.clientID]),
    );
    awareness.destroy();
    return Buffer.from(encoding.toUint8Array(encoder));
  })();

  /** An update that sets `key` in the elements, from a client of its own. */
  function updateMessage(key: string): Buffer {
    const doc = new Y.Doc();
    doc.getMap('elements').set(key, key);
    const encoder = encoding.createEncoder();
    encoding.writeVarUint(encoder, 0); // MESSAGE_SYNC
    syncProtocol.writeUpdate(encoder, Y.encodeStateAsUpdate(doc));
    return Buffer.from(encoding.toUint8Array(encoder));
  }

  const PRESENCE_DROPPED = 'elysion_realtime_presence_messages_dropped_total';
  const RATE_CLOSES = 'elysion_realtime_connections_closed_total{reason="rate"}';

  it('drops presence over the budget, and keeps the connection and its document messages', async () => {
    const warn = vi.spyOn(Logger.prototype, 'warn');
    const { client, joined, publish, counted, sentToOther } = await connect();
    expect(await counted(PRESENCE_DROPPED)).toBe(`${PRESENCE_DROPPED} 0`);
    expect(await counted(RATE_CLOSES)).toBe(`${RATE_CLOSES} 0`);

    for (let i = 0; i < 13; i += 1) client.emit('message', presenceMessage);
    client.emit('message', updateMessage('a'));
    await flush();

    expect(publish).toHaveBeenCalledTimes(10);
    expect(sentToOther()).toBe(10);
    expect(await counted(PRESENCE_DROPPED)).toBe(`${PRESENCE_DROPPED} 3`);
    expect(joined.doc.getMap('elements').get('a')).toBe('a');
    expect(client.close).not.toHaveBeenCalled();
    expect(warn).toHaveBeenCalledExactlyOnceWith(
      { boardId: 'board-1' },
      'Presence messages dropped: more than the budget',
    );
    warn.mockRestore();
  });

  it('closes a connection over the document budget once, with the messages before it applied', async () => {
    const warn = vi.spyOn(Logger.prototype, 'warn');
    const { client, joined, publish, counted } = await connect();

    for (let i = 0; i < 14; i += 1) client.emit('message', updateMessage(`k${i}`));
    client.emit('message', presenceMessage);
    await flush();

    expect([...joined.doc.getMap('elements').keys()]).toHaveLength(10);
    expect(joined.doc.getMap('elements').has('k10')).toBe(false);
    expect(publish).not.toHaveBeenCalled();
    expect(client.close).toHaveBeenCalledExactlyOnceWith(1013, expect.any(String));
    expect(await counted(RATE_CLOSES)).toBe(`${RATE_CLOSES} 1`);
    expect(warn).toHaveBeenCalledExactlyOnceWith(
      { boardId: 'board-1', closeCode: 1013 },
      'WebSocket connection closed: more messages than the budget',
    );
    warn.mockRestore();
  });

  it('counts messages before the admission, and handles those within the budget before it closes', async () => {
    let load!: () => void;
    const { client, joined } = await connect(new Promise<void>((resolve) => (load = resolve)));

    for (let i = 0; i < 11; i += 1) client.emit('message', updateMessage(`k${i}`));
    await flush();
    expect(client.close).not.toHaveBeenCalled();
    load();
    await flush();

    expect([...joined.doc.getMap('elements').keys()]).toHaveLength(10);
    expect(client.close).toHaveBeenCalledExactlyOnceWith(1013, expect.any(String));
  });
});
