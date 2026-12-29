import * as encoding from 'lib0/encoding';
import * as awarenessProtocol from 'y-protocols/awareness';
import * as syncProtocol from 'y-protocols/sync';
import * as Y from 'yjs';
import { WebSocket as NodeWebSocketClient } from 'ws';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MESSAGE_AWARENESS, MESSAGE_HEARTBEAT, MESSAGE_SYNC } from './protocol.js';
import { startTestYjsServer, waitUntil, type TestYjsServer } from './test-yjs-server.js';
import { YjsWebsocketClient } from './YjsWebsocketClient.js';

const WebSocketImpl = NodeWebSocketClient as unknown as typeof WebSocket;

/** A socket that does nothing by itself: the test says when it syncs and when it closes. */
class FakeSocket extends EventTarget {
  static readonly OPEN = 1;
  static opened: FakeSocket[] = [];
  binaryType = 'blob';
  readyState = 0;

  constructor() {
    super();
    FakeSocket.opened.push(this);
  }

  send(): void {}

  close(code = 1006): void {
    this.readyState = 3;
    this.dispatchEvent(Object.assign(new Event('close'), { code }));
  }

  sync(): void {
    this.readyState = FakeSocket.OPEN;
    this.dispatchEvent(new Event('open'));
    const encoder = encoding.createEncoder();
    encoding.writeVarUint(encoder, MESSAGE_SYNC);
    syncProtocol.writeSyncStep2(encoder, new Y.Doc());
    this.receive(encoder);
  }

  receive(encoder: encoding.Encoder): void {
    const data = new Uint8Array(encoding.toUint8Array(encoder)).buffer;
    this.dispatchEvent(Object.assign(new Event('message'), { data }));
  }

  heartbeat(json = '{"intervalMs":1000}'): void {
    const encoder = encoding.createEncoder();
    encoding.writeVarUint(encoder, MESSAGE_HEARTBEAT);
    encoding.writeVarString(encoder, json);
    this.receive(encoder);
  }
}

describe('YjsWebsocketClient', () => {
  let server: TestYjsServer;

  beforeEach(async () => {
    server = await startTestYjsServer();
  });

  afterEach(async () => {
    await server.close();
  });

  it('converges two clients after either applies an update', async () => {
    const clientA = new YjsWebsocketClient(server.url, new Y.Doc(), { WebSocketImpl });
    const clientB = new YjsWebsocketClient(server.url, new Y.Doc(), { WebSocketImpl });

    clientA.doc.getMap('board').set('hello', 'world');
    await waitUntil(() => clientB.doc.getMap('board').get('hello') === 'world');
    expect(clientB.doc.getMap('board').get('hello')).toBe('world');

    clientB.doc.getMap('board').set('from', 'b');
    await waitUntil(() => clientA.doc.getMap('board').get('from') === 'b');
    expect(clientA.doc.getMap('board').get('from')).toBe('b');

    clientA.destroy();
    clientB.destroy();
  });

  it('reports connection status transitions', async () => {
    const statuses: string[] = [];
    const client = new YjsWebsocketClient(server.url, new Y.Doc(), {
      onStatusChange: (status) => statuses.push(status),
      WebSocketImpl,
    });

    await waitUntil(() => statuses.includes('connected'));
    expect(statuses).toEqual(['connecting', 'connected']);

    client.destroy();
  });

  describe('token provider', () => {
    const options = { WebSocketImpl, reconnectDelayMs: 30 };
    const tokenOf = (url: string) => new URL(url, 'http://x').searchParams.get('token');

    it('asks for a token before connecting and puts it on the URL', async () => {
      const client = new YjsWebsocketClient(`${server.url}?board=b1`, new Y.Doc(), {
        ...options,
        tokenProvider: async () => 'token-1',
      });

      await waitUntil(() => server.connectionUrls().length === 1);

      expect(server.connectionUrls()[0]).toContain('board=b1');
      expect(tokenOf(server.connectionUrls()[0])).toBe('token-1');
      client.destroy();
    });

    it('asks again before every reconnect: a token of a minute would be useless at the next one', async () => {
      let issued = 0;
      const statuses: string[] = [];
      const client = new YjsWebsocketClient(`${server.url}?board=b1`, new Y.Doc(), {
        ...options,
        onStatusChange: (status) => statuses.push(status),
        tokenProvider: async () => `token-${++issued}`,
      });
      await waitUntil(() => statuses.includes('connected'));

      server.dropConnections();
      await waitUntil(() => server.connectionUrls().length === 2);

      expect(server.connectionUrls().map(tokenOf)).toEqual(['token-1', 'token-2']);
      client.destroy();
    });

    it('does not open the socket before the token is there, and shows it as connecting meanwhile', async () => {
      let release!: (token: string) => void;
      const statuses: string[] = [];
      const client = new YjsWebsocketClient(`${server.url}?board=b1`, new Y.Doc(), {
        ...options,
        onStatusChange: (status) => statuses.push(status),
        tokenProvider: () => new Promise((resolve) => (release = resolve)),
      });

      await new Promise((resolve) => setTimeout(resolve, 100));
      expect(server.connectionUrls()).toEqual([]);
      expect(statuses).toEqual(['connecting']);

      release('late-token');
      await waitUntil(() => statuses.includes('connected'));
      expect(tokenOf(server.connectionUrls()[0])).toBe('late-token');
      client.destroy();
    });

    it('connects without a token when the provider has none to give (a gateway without authentication)', async () => {
      const client = new YjsWebsocketClient(`${server.url}?board=b1`, new Y.Doc(), {
        ...options,
        tokenProvider: async () => undefined,
      });

      await waitUntil(() => server.connectionUrls().length === 1);

      expect(tokenOf(server.connectionUrls()[0])).toBeNull();
      client.destroy();
    });

    it('replaces a token that is on the URL already, and keeps the other parameters', async () => {
      const client = new YjsWebsocketClient(`${server.url}?board=b1&token=old&x=1`, new Y.Doc(), {
        ...options,
        tokenProvider: async () => 'fresh',
      });

      await waitUntil(() => server.connectionUrls().length === 1);

      const url = new URL(server.connectionUrls()[0], 'http://x');
      expect([...url.searchParams.getAll('token')]).toEqual(['fresh']);
      expect(url.searchParams.get('board')).toBe('b1');
      expect(url.searchParams.get('x')).toBe('1');
      client.destroy();
    });

    it('encodes a token that needs it', async () => {
      const client = new YjsWebsocketClient(`${server.url}?board=b1`, new Y.Doc(), {
        ...options,
        tokenProvider: async () => 'a b&c=d',
      });

      await waitUntil(() => server.connectionUrls().length === 1);

      expect(tokenOf(server.connectionUrls()[0])).toBe('a b&c=d');
      client.destroy();
    });

    it('stays disconnected, and does not retry, when the provider says null: the host does not want a connection', async () => {
      const statuses: string[] = [];
      let asked = 0;
      const client = new YjsWebsocketClient(`${server.url}?board=b1`, new Y.Doc(), {
        ...options,
        onStatusChange: (status) => statuses.push(status),
        tokenProvider: async () => {
          asked += 1;
          return null;
        },
      });

      await waitUntil(() => statuses.includes('disconnected'));
      await new Promise((resolve) => setTimeout(resolve, 250));

      expect(statuses).toEqual(['connecting', 'disconnected']);
      expect(asked).toBe(1);
      expect(server.connectionUrls()).toEqual([]);
      client.destroy();
    });

    it('retries with a growing delay when the provider fails, reports it once, and connects when it works again', async () => {
      let calls = 0;
      const callTimes: number[] = [];
      const errors: Error[] = [];
      const random = vi.spyOn(Math, 'random').mockReturnValue(0.5); // no jitter between the gaps
      const client = new YjsWebsocketClient(`${server.url}?board=b1`, new Y.Doc(), {
        WebSocketImpl,
        reconnectDelayMs: 40,
        onError: (error) => errors.push(error),
        tokenProvider: async () => {
          callTimes.push(Date.now());
          calls += 1;
          if (calls <= 3) throw new Error('the BFF is down');
          return 'token-ok';
        },
      });

      await waitUntil(() => server.connectionUrls().length === 1, 5000);

      expect(calls).toBe(4);
      const gaps = callTimes.slice(1).map((t, i) => t - callTimes[i]);
      expect(gaps[1]).toBeGreaterThan(gaps[0]); // 40 ms, then 80 ms, then 160 ms
      expect(gaps[2]).toBeGreaterThan(gaps[1]);
      expect(errors).toHaveLength(1);
      expect(errors[0].message).toContain('token');
      client.destroy();
      random.mockRestore();
    });

    it('does not connect after it was destroyed while waiting for the token', async () => {
      let release!: (token: string) => void;
      const client = new YjsWebsocketClient(`${server.url}?board=b1`, new Y.Doc(), {
        ...options,
        tokenProvider: () => new Promise((resolve) => (release = resolve)),
      });

      client.destroy();
      release('too-late');
      await new Promise((resolve) => setTimeout(resolve, 100));

      expect(server.connectionUrls()).toEqual([]);
    });
  });

  describe('failures', () => {
    const options = { WebSocketImpl, reconnectDelayMs: 30 };

    it('reports a connection that cannot be opened once, not on every retry', async () => {
      const unused = await startTestYjsServer();
      const url = unused.url;
      await unused.close(); // nobody listens on this port now
      const errors: Error[] = [];
      const client = new YjsWebsocketClient(url, new Y.Doc(), {
        ...options,
        onError: (error) => errors.push(error),
      });

      await waitUntil(() => errors.length > 0);
      await new Promise((resolve) => setTimeout(resolve, 200)); // several retries later
      client.destroy();

      expect(errors).toHaveLength(1);
      expect(errors[0].message).toContain('connection');
    });

    it('reports a failure again after the connection was up in between', async () => {
      const errors: Error[] = [];
      const statuses: string[] = [];
      const client = new YjsWebsocketClient(`${server.url}?board=failing`, new Y.Doc(), {
        ...options,
        onStatusChange: (status) => statuses.push(status),
        onError: (error) => errors.push(error),
      });
      await waitUntil(() => statuses.includes('connected'));

      server.closeConnections(1011);
      await waitUntil(() => errors.length === 1);
      await waitUntil(() => statuses.filter((status) => status === 'connected').length === 2);
      server.closeConnections(1011);
      await waitUntil(() => errors.length === 2);

      client.destroy();
    });

    it('says the server could not serve the board when it closes with 1011', async () => {
      const errors: Error[] = [];
      const client = new YjsWebsocketClient(`${server.url}?board=unloadable`, new Y.Doc(), {
        ...options,
        onError: (error) => errors.push(error),
      });
      await waitUntil(() => client.awareness.getStates().size > 0);

      server.closeConnections(1011);
      await waitUntil(() => errors.length > 0);

      expect(errors[0].message).toContain('could not serve the board');
      client.destroy();
    });

    it('connects again without an error after 1013: the server closed a connection that did not keep up', async () => {
      const errors: Error[] = [];
      const statuses: string[] = [];
      const client = new YjsWebsocketClient(server.url, new Y.Doc(), {
        WebSocketImpl,
        reconnectDelayMs: 30,
        onError: (error) => errors.push(error),
        onStatusChange: (status) => statuses.push(status),
      });
      await waitUntil(() => client.isSynced);

      server.closeConnections(1013);
      await waitUntil(() => server.connectionUrls().length === 2 && client.isSynced);

      expect(statuses).toEqual([
        'connecting',
        'connected',
        'disconnected',
        'connecting',
        'connected',
      ]);
      expect(errors).toEqual([]);
      client.destroy();
    });

    it('does not call it a failure when the connection just drops or the caller leaves', async () => {
      const errors: Error[] = [];
      const statuses: string[] = [];
      const client = new YjsWebsocketClient(`${server.url}?board=dropping`, new Y.Doc(), {
        ...options,
        onStatusChange: (status) => statuses.push(status),
        onError: (error) => errors.push(error),
      });
      await waitUntil(() => statuses.includes('connected'));

      server.dropConnections();
      await waitUntil(() => statuses.includes('disconnected'));
      client.destroy();
      await new Promise((resolve) => setTimeout(resolve, 100));

      expect(errors).toEqual([]);
    });
  });

  describe('awareness', () => {
    const options = { WebSocketImpl, reconnectDelayMs: 50 };
    const board = (name: string) => `${server.url}?board=${name}`;
    const stateOf = (client: YjsWebsocketClient, of: YjsWebsocketClient) =>
      client.awareness.getStates().get(of.doc.clientID);

    it('shows one client the state another one sets', async () => {
      const a = new YjsWebsocketClient(board('one'), new Y.Doc(), options);
      const b = new YjsWebsocketClient(board('one'), new Y.Doc(), options);
      await waitUntil(() => a.awareness.getStates().size > 0 && b.awareness.getStates().size > 0);

      a.awareness.setLocalState({ user: { name: 'Ada' }, pointer: { x: 1, y: 2 } });

      await waitUntil(() => stateOf(b, a) !== undefined);
      expect(stateOf(b, a)).toEqual({ user: { name: 'Ada' }, pointer: { x: 1, y: 2 } });
      a.destroy();
      b.destroy();
    });

    it('sends changes of a state without the caller sending anything by hand', async () => {
      const a = new YjsWebsocketClient(board('two'), new Y.Doc(), options);
      const b = new YjsWebsocketClient(board('two'), new Y.Doc(), options);
      a.awareness.setLocalState({ pointer: { x: 1, y: 1 } });
      await waitUntil(() => stateOf(b, a) !== undefined);

      a.awareness.setLocalStateField('pointer', { x: 50, y: 60 });

      await waitUntil(() => (stateOf(b, a) as { pointer: { x: number } }).pointer.x === 50);
      a.destroy();
      b.destroy();
    });

    it('applies the snapshot of who is already there when joining, without waiting for a move', async () => {
      const a = new YjsWebsocketClient(board('three'), new Y.Doc(), options);
      a.awareness.setLocalState({ user: { name: 'Grace' } });
      await new Promise((resolve) => setTimeout(resolve, 150)); // the server has it

      const late = new YjsWebsocketClient(board('three'), new Y.Doc(), options);

      await waitUntil(() => stateOf(late, a) !== undefined);
      expect(stateOf(late, a)).toEqual({ user: { name: 'Grace' } });
      a.destroy();
      late.destroy();
    });

    it('keeps boards apart', async () => {
      const a = new YjsWebsocketClient(board('left'), new Y.Doc(), options);
      const b = new YjsWebsocketClient(board('right'), new Y.Doc(), options);
      a.awareness.setLocalState({ user: { name: 'Ada' } });
      await new Promise((resolve) => setTimeout(resolve, 200));

      expect(stateOf(b, a)).toBeUndefined();
      a.destroy();
      b.destroy();
    });

    it('does not echo what it applied back to the server', async () => {
      const a = new YjsWebsocketClient(board('quiet'), new Y.Doc(), options);
      const b = new YjsWebsocketClient(board('quiet'), new Y.Doc(), options);
      await new Promise((resolve) => setTimeout(resolve, 100));
      const before = server.awarenessMessagesReceived();

      a.awareness.setLocalState({ user: { name: 'Ada' } });
      await waitUntil(() => stateOf(b, a) !== undefined);
      await new Promise((resolve) => setTimeout(resolve, 150));

      expect(server.awarenessMessagesReceived() - before).toBe(1); // only A's own announcement
      a.destroy();
      b.destroy();
    });

    it('tells the others when it is destroyed, and drops its own state', async () => {
      const a = new YjsWebsocketClient(board('bye'), new Y.Doc(), options);
      const b = new YjsWebsocketClient(board('bye'), new Y.Doc(), options);
      a.awareness.setLocalState({ user: { name: 'Ada' } });
      await waitUntil(() => stateOf(b, a) !== undefined);

      a.destroy();

      await waitUntil(() => stateOf(b, a) === undefined);
      expect(a.awareness.getLocalState()).toBeNull();
      b.destroy();
    });

    it('forgets the others when the connection drops and announces its own state again after the reconnect', async () => {
      const a = new YjsWebsocketClient(board('flaky'), new Y.Doc(), options);
      const b = new YjsWebsocketClient(board('flaky'), new Y.Doc(), options);
      a.awareness.setLocalState({ user: { name: 'Ada' } });
      b.awareness.setLocalState({ user: { name: 'Linus' } });
      await waitUntil(() => stateOf(a, b) !== undefined && stateOf(b, a) !== undefined);

      // The window in which nobody is known is short, so record it instead of polling for it.
      let bLostA = false;
      let aLostB = false;
      b.awareness.on('change', () => (bLostA ||= stateOf(b, a) === undefined));
      a.awareness.on('change', () => (aLostB ||= stateOf(a, b) === undefined));

      server.dropConnections();

      await waitUntil(() => bLostA && aLostB);
      expect(a.awareness.getLocalState()).toEqual({ user: { name: 'Ada' } }); // one's own state stays

      // Back online: both announce themselves again and see each other.
      await waitUntil(() => stateOf(b, a) !== undefined && stateOf(a, b) !== undefined);
      expect(stateOf(b, a)).toEqual({ user: { name: 'Ada' } });
      expect(stateOf(a, b)).toEqual({ user: { name: 'Linus' } });
      a.destroy();
      b.destroy();
    });

    it('does not announce a client that has no state', async () => {
      const a = new YjsWebsocketClient(board('empty'), new Y.Doc(), options);
      a.awareness.setLocalState(null);
      await new Promise((resolve) => setTimeout(resolve, 200));
      const before = server.awarenessMessagesReceived();

      server.dropConnections();
      await new Promise((resolve) => setTimeout(resolve, 400)); // reconnected by now

      expect(server.awarenessMessagesReceived()).toBe(before);
      a.destroy();
    });
  });

  describe('the generation of the document (ADR 0026)', () => {
    const options = { WebSocketImpl, reconnectDelayMs: 30 };
    const generationOf = (url: string) => new URL(url, 'http://x').searchParams.get('generation');

    it('sends no generation on the first connection', async () => {
      const client = new YjsWebsocketClient(`${server.url}?board=g1`, new Y.Doc(), options);

      await waitUntil(() => server.connectionUrls().length === 1);

      expect(generationOf(server.connectionUrls()[0])).toBeNull();
      client.destroy();
    });

    it('sends the generation it learned after the first sync on every reconnect', async () => {
      server.docOf('g2').getMap('meta').set('generation', 'gen-1');
      const synced: number[] = [];
      const client = new YjsWebsocketClient(`${server.url}?board=g2`, new Y.Doc(), {
        ...options,
        onSynced: () => synced.push(1),
      });
      await waitUntil(() => synced.length === 1);
      expect(client.generation).toBe('gen-1');

      server.dropConnections();
      await waitUntil(() => server.connectionUrls().length === 2);

      expect(generationOf(server.connectionUrls()[1])).toBe('gen-1');
      client.destroy();
    });

    it('sends an empty generation when the document had none, so that a later rebuild is noticed', async () => {
      const synced: number[] = [];
      const client = new YjsWebsocketClient(`${server.url}?board=g3`, new Y.Doc(), {
        ...options,
        onSynced: () => synced.push(1),
      });
      await waitUntil(() => synced.length === 1);

      server.dropConnections();
      await waitUntil(() => server.connectionUrls().length === 2);

      expect(generationOf(server.connectionUrls()[1])).toBe('');
      client.destroy();
    });

    it('reports a stale copy (4409) and does not reconnect', async () => {
      const stale: number[] = [];
      const statuses: string[] = [];
      const client = new YjsWebsocketClient(`${server.url}?board=g4`, new Y.Doc(), {
        ...options,
        onStaleCopy: () => stale.push(1),
        onStatusChange: (status) => statuses.push(status),
      });
      await waitUntil(() => statuses.includes('connected'));

      server.closeConnections(4409);
      await waitUntil(() => stale.length === 1);
      await new Promise((resolve) => setTimeout(resolve, 200));

      expect(server.connectionUrls()).toHaveLength(1);
      expect(statuses.at(-1)).toBe('disconnected');
      client.destroy();
    });

    it('sends the number of its protocol on every connection, also on a reconnect', async () => {
      const synced: number[] = [];
      const client = new YjsWebsocketClient(`${server.url}?board=p1`, new Y.Doc(), {
        ...options,
        tokenProvider: async () => 'a-token',
        onSynced: () => synced.push(1),
      });
      await waitUntil(() => synced.length === 1);
      server.dropConnections();
      await waitUntil(() => server.connectionUrls().length === 2);

      const parameters = server
        .connectionUrls()
        .map((url) => new URL(url, 'http://localhost').searchParams);
      expect(parameters.map((p) => p.getAll('protocol'))).toEqual([['1'], ['1']]);
      expect(parameters.map((p) => p.get('token'))).toEqual(['a-token', 'a-token']);
      client.destroy();
    });

    it('ignores a message of a type it does not know, stays connected and handles the next one', async () => {
      const synced: number[] = [];
      const statuses: string[] = [];
      const client = new YjsWebsocketClient(`${server.url}?board=p2`, new Y.Doc(), {
        ...options,
        onSynced: () => synced.push(1),
        onStatusChange: (status) => statuses.push(status),
      });
      await waitUntil(() => synced.length === 1);

      server.sendUnknownType();
      server.docOf('p2').getMap('board').set('after', 1);
      await waitUntil(() => client.doc.getMap('board').has('after'));

      expect(statuses).toEqual(['connecting', 'connected']);
      client.destroy();
    });

    it('hands a restored message (type 6) to the host as parsed JSON', async () => {
      const payloads: unknown[] = [];
      const client = new YjsWebsocketClient(`${server.url}?board=g6-restored`, new Y.Doc(), {
        ...options,
        onRestored: (payload) => payloads.push(payload),
      });
      await waitUntil(() => server.connectionUrls().length === 1);
      await new Promise((resolve) => setTimeout(resolve, 100));

      server.sendRestored({ by: 'Ada', at: '2026-10-31T10:00:00Z', snapshotId: 's1' });
      await waitUntil(() => payloads.length === 1);

      expect(payloads).toEqual([{ by: 'Ada', at: '2026-10-31T10:00:00Z', snapshotId: 's1' }]);
      client.destroy();
    });

    it('hands the role of a role message (type 7) to the host and ignores one it cannot read (#1076)', async () => {
      const roles: unknown[] = [];
      const client = new YjsWebsocketClient(`${server.url}?board=g7-role`, new Y.Doc(), {
        ...options,
        onRole: (role) => roles.push(role),
      });
      await waitUntil(() => server.connectionUrls().length === 1);
      await new Promise((resolve) => setTimeout(resolve, 100));

      server.sendRole('nonsense');
      server.sendRole(null);
      server.sendRole({ role: 'admin' });
      server.sendRole({ role: 'viewer' });
      server.sendRole({ role: 'editor' });
      await waitUntil(() => roles.length === 2);

      expect(roles).toEqual(['viewer', 'editor']);
      client.destroy();
    });

    it('hands a save state message (type 8) to the host and ignores one it cannot read and an unknown type (#1091)', async () => {
      const states: boolean[] = [];
      const client = new YjsWebsocketClient(`${server.url}?board=g8-save`, new Y.Doc(), {
        ...options,
        onSaveState: (failing) => states.push(failing),
      });
      await waitUntil(() => server.connectionUrls().length === 1);
      await new Promise((resolve) => setTimeout(resolve, 100));

      server.sendUnknownType();
      server.sendSaveState('not json');
      server.sendSaveState('null');
      server.sendSaveState('{"failing":"yes"}');
      server.sendSaveState('{"failing":true}');
      server.sendSaveState('{"failing":false}');
      await waitUntil(() => states.length === 2);

      expect(states).toEqual([true, false]);
      client.destroy();
    });

    it.each(['string', 'rest'] as const)(
      'hands a voting message (type 5, payload %s-framed) to the host as parsed JSON',
      async (framing) => {
        const payloads: unknown[] = [];
        const client = new YjsWebsocketClient(`${server.url}?board=g6${framing}`, new Y.Doc(), {
          ...options,
          onVoting: (payload) => payloads.push(payload),
        });
        await waitUntil(() => server.connectionUrls().length === 1);
        await new Promise((resolve) => setTimeout(resolve, 100));

        server.sendVoting({ event: 'close', voting: null }, framing);
        await waitUntil(() => payloads.length === 1);

        expect(payloads).toEqual([{ event: 'close', voting: null }]);
        client.destroy();
      },
    );

    it('reports a refused update (1009) and a full board (message 4)', async () => {
      const events: string[] = [];
      const client = new YjsWebsocketClient(`${server.url}?board=g5`, new Y.Doc(), {
        ...options,
        onUpdateTooLarge: () => events.push('too-large'),
        onBoardFull: () => events.push('full'),
      });
      await waitUntil(() => server.connectionUrls().length === 1);
      await new Promise((resolve) => setTimeout(resolve, 100));

      server.sendBoardFull();
      await waitUntil(() => events.includes('full'));
      server.closeConnections(1009);
      await waitUntil(() => events.includes('too-large'));

      expect(events).toEqual(['full', 'too-large']);
      client.destroy();
    });
  });

  describe('the delay between attempts', () => {
    const fake = FakeSocket as unknown as typeof WebSocket;
    const attempts = () => FakeSocket.opened.length;
    const socket = () => FakeSocket.opened.at(-1)!;
    let client: YjsWebsocketClient;

    function start(options: ConstructorParameters<typeof YjsWebsocketClient>[2] = {}) {
      client = new YjsWebsocketClient('ws://x/yjs', new Y.Doc(), {
        WebSocketImpl: fake,
        ...options,
      });
    }

    /** Fails the socket that is open and expects the next attempt after exactly `delayMs`. */
    async function failAndExpect(delayMs: number) {
      const before = attempts();
      socket().close();
      await vi.advanceTimersByTimeAsync(delayMs - 1);
      expect(attempts()).toBe(before);
      await vi.advanceTimersByTimeAsync(1);
      expect(attempts()).toBe(before + 1);
    }

    function setVisibility(state: DocumentVisibilityState) {
      vi.spyOn(document, 'visibilityState', 'get').mockReturnValue(state);
      document.dispatchEvent(new Event('visibilitychange'));
    }

    const signals = [
      ['the online event', () => window.dispatchEvent(new Event('online'))],
      ['a tab that becomes visible', () => setVisibility('visible')],
    ] as const;

    beforeEach(() => {
      vi.useFakeTimers();
      vi.spyOn(Math, 'random').mockReturnValue(1); // the longest wait
      FakeSocket.opened = [];
    });

    afterEach(() => {
      client.destroy();
      vi.useRealTimers();
      vi.restoreAllMocks();
    });

    it('doubles with every socket failure in a row, up to 30 s', async () => {
      start();
      for (const delay of [1000, 2000, 4000, 8000, 16_000, 30_000, 30_000]) {
        await failAndExpect(delay);
      }
      expect(attempts()).toBe(8);
    });

    it('waits a random part, at least half of it', async () => {
      vi.mocked(Math.random).mockReturnValue(0);
      start();
      await failAndExpect(500);
      await failAndExpect(1000);
      vi.mocked(Math.random).mockReturnValue(0.5);
      await failAndExpect(3000);
      expect(attempts()).toBe(4);
    });

    it('starts over after a connection that synced, not after one that only opened', async () => {
      start();
      await failAndExpect(1000);
      socket().readyState = FakeSocket.OPEN;
      socket().dispatchEvent(new Event('open'));
      await failAndExpect(2000);
      socket().sync();
      await failAndExpect(1000);
      expect(attempts()).toBe(4);
    });

    it('counts failed token requests and failed sockets together', async () => {
      let calls = 0;
      start({
        tokenProvider: async () => {
          if (++calls === 1) throw new Error('the BFF is down');
          return 'token';
        },
      });
      await vi.advanceTimersByTimeAsync(1000);
      expect(attempts()).toBe(1);
      await failAndExpect(2000);
    });

    describe.each(signals)('%s', (_, signal) => {
      it('starts the waiting attempt at once, and only once', async () => {
        start();
        await failAndExpect(1000);
        socket().close();

        signal();
        await vi.advanceTimersByTimeAsync(0);
        expect(attempts()).toBe(3);

        socket().sync();
        await vi.advanceTimersByTimeAsync(60_000);
        expect(attempts()).toBe(3); // the timer that was waiting is gone
      });

      it('lets the next attempt follow at once when one is under way and fails', async () => {
        start();
        signal();
        expect(attempts()).toBe(1); // no second one next to it

        socket().close();
        await vi.advanceTimersByTimeAsync(0);
        expect(attempts()).toBe(2);
        await failAndExpect(2000); // only that one
      });

      it('leaves a synced connection alone, also for its next drop', async () => {
        start();
        socket().sync();
        signal();
        await vi.advanceTimersByTimeAsync(60_000);
        expect(attempts()).toBe(1);
        await failAndExpect(1000);
      });

      it('does not connect again after a stale copy (4409)', async () => {
        start();
        socket().close(4409);
        signal();
        await vi.advanceTimersByTimeAsync(60_000);
        expect(attempts()).toBe(1);
      });

      it('does not connect again when it is too old (4410), and says so once', async () => {
        const events: string[] = [];
        start({
          onStatusChange: (status) => events.push(status),
          onOutdated: () => events.push('outdated'),
          onStaleCopy: () => events.push('stale'),
          onError: () => events.push('error'),
        });
        signal(); // an attempt is under way: another failure of it would be followed at once
        socket().close(4410);
        signal();
        await vi.advanceTimersByTimeAsync(60_000);
        expect(attempts()).toBe(1);
        expect(events).toEqual(['connecting', 'disconnected', 'outdated']);
      });

      it('does not ask again after the host wanted no connection', async () => {
        const tokenProvider = vi.fn(async () => null);
        start({ tokenProvider });
        await vi.advanceTimersByTimeAsync(0);
        signal();
        await vi.advanceTimersByTimeAsync(60_000);
        expect(tokenProvider).toHaveBeenCalledTimes(1);
        expect(attempts()).toBe(0);
      });

      it('does nothing once the client is destroyed', async () => {
        start();
        socket().close();
        client.destroy();
        signal();
        await vi.advanceTimersByTimeAsync(60_000);
        expect(attempts()).toBe(1);
      });
    });

    it('does not start an attempt for a tab that becomes hidden', async () => {
      start();
      socket().close();
      setVisibility('hidden');
      await vi.advanceTimersByTimeAsync(999);
      expect(attempts()).toBe(1);
    });
  });

  describe('a server that went silent (#1204)', () => {
    /** A dead connection: `close()` is taken, but the browser raises no event for it. */
    class DeadSocket extends FakeSocket {
      override close(): void {
        this.readyState = 2;
      }
    }

    const socket = () => FakeSocket.opened.at(-1)!;
    const attempts = () => FakeSocket.opened.length;
    let client: YjsWebsocketClient;
    let statuses: string[];
    const onError = vi.fn();
    const onStaleCopy = vi.fn();

    function start(WebSocketClass: typeof FakeSocket = DeadSocket) {
      client = new YjsWebsocketClient('ws://x/yjs', new Y.Doc(), {
        WebSocketImpl: WebSocketClass as unknown as typeof WebSocket,
        onStatusChange: (status) => statuses.push(status),
        onError,
        onStaleCopy,
      });
      socket().sync();
    }

    /** An update of another client that sets `key`, as the server sends it. */
    function updateMessage(key: string): encoding.Encoder {
      const other = new Y.Doc();
      other.getMap('board').set(key, 1);
      const encoder = encoding.createEncoder();
      encoding.writeVarUint(encoder, MESSAGE_SYNC);
      syncProtocol.writeUpdate(encoder, Y.encodeStateAsUpdate(other));
      return encoder;
    }

    beforeEach(() => {
      vi.useFakeTimers();
      vi.spyOn(Math, 'random').mockReturnValue(1); // the longest wait
      FakeSocket.opened = [];
      statuses = [];
      onError.mockClear();
      onStaleCopy.mockClear();
    });

    afterEach(() => {
      client.destroy();
      vi.useRealTimers();
      vi.restoreAllMocks();
    });

    it('drops the connection after 2.5 intervals without a close event, and connects again after the usual delay', async () => {
      start();
      socket().heartbeat();

      await vi.advanceTimersByTimeAsync(2499);
      expect(statuses).toEqual(['connecting', 'connected']);
      await vi.advanceTimersByTimeAsync(1);
      expect(statuses).toEqual(['connecting', 'connected', 'disconnected']);
      expect(client.isSynced).toBe(false);

      await vi.advanceTimersByTimeAsync(999);
      expect(attempts()).toBe(1);
      await vi.advanceTimersByTimeAsync(1);
      expect(attempts()).toBe(2);
      expect(FakeSocket.opened[0].readyState).toBe(2); // told to close
      expect(onError).not.toHaveBeenCalled();
    });

    it('forgets the others on the board and keeps its own state', async () => {
      start();
      client.awareness.setLocalState({ name: 'Ada' });
      const other = new awarenessProtocol.Awareness(new Y.Doc());
      other.setLocalState({ name: 'Linus' });
      const encoder = encoding.createEncoder();
      encoding.writeVarUint(encoder, MESSAGE_AWARENESS);
      encoding.writeVarUint8Array(
        encoder,
        awarenessProtocol.encodeAwarenessUpdate(other, [other.clientID]),
      );
      other.destroy();
      socket().receive(encoder);
      expect(client.awareness.getStates().size).toBe(2);
      socket().heartbeat();

      await vi.advanceTimersByTimeAsync(2500);

      expect([...client.awareness.getStates().values()]).toEqual([{ name: 'Ada' }]);
    });

    it.each([
      ['an update', () => socket().receive(updateMessage('a'))],
      ['a heartbeat', () => socket().heartbeat()],
      ['a heartbeat that cannot be read', () => socket().heartbeat('not json')],
    ])('starts the wait over with %s', async (_, receive) => {
      start();
      socket().heartbeat();
      await vi.advanceTimersByTimeAsync(2000);
      receive();

      await vi.advanceTimersByTimeAsync(2499);
      expect(statuses.at(-1)).toBe('connected');
      await vi.advanceTimersByTimeAsync(1);
      expect(statuses.at(-1)).toBe('disconnected');
    });

    it.each([
      'not json',
      'null',
      '{}',
      '{"intervalMs":"1000"}',
      '{"intervalMs":0}',
      '{"intervalMs":-1}',
      '{"intervalMs":1e999}',
    ])('does not watch after a heartbeat with %s', async (json) => {
      start();
      socket().heartbeat(json);

      await vi.advanceTimersByTimeAsync(600_000);

      expect(statuses).toEqual(['connecting', 'connected']);
    });

    it('does not watch a connection that got no heartbeat, also after one that did', async () => {
      start();
      socket().heartbeat();
      await vi.advanceTimersByTimeAsync(3500);
      socket().sync();

      await vi.advanceTimersByTimeAsync(600_000);

      expect(attempts()).toBe(2);
      expect(statuses.at(-1)).toBe('connected');
    });

    it('ignores what the abandoned socket still raises', async () => {
      start();
      const old = socket();
      old.heartbeat();
      await vi.advanceTimersByTimeAsync(3500);
      socket().sync();
      const before = [...statuses];

      old.receive(updateMessage('late'));
      old.heartbeat();
      old.dispatchEvent(new Event('open'));
      old.dispatchEvent(new Event('error'));
      for (const code of [1006, 1011, 4409]) {
        old.dispatchEvent(Object.assign(new Event('close'), { code }));
      }
      await vi.advanceTimersByTimeAsync(60_000);

      expect(client.doc.getMap('board').has('late')).toBe(false);
      expect(statuses).toEqual(before);
      expect(client.isSynced).toBe(true);
      expect(attempts()).toBe(2);
      expect(onError).not.toHaveBeenCalled();
      expect(onStaleCopy).not.toHaveBeenCalled();
    });

    it('reports one loss once when the close event of the old socket comes during the wait', async () => {
      start();
      const old = socket();
      old.heartbeat();
      await vi.advanceTimersByTimeAsync(2500);

      old.dispatchEvent(Object.assign(new Event('close'), { code: 1006 }));
      await vi.advanceTimersByTimeAsync(1000);

      expect(statuses).toEqual(['connecting', 'connected', 'disconnected', 'connecting']);
      expect(attempts()).toBe(2);
    });

    it('reports one loss once when the browser noticed it first', async () => {
      start(FakeSocket);
      socket().heartbeat();
      socket().close();

      await vi.advanceTimersByTimeAsync(60_000);

      expect(statuses).toEqual(['connecting', 'connected', 'disconnected', 'connecting']);
      expect(attempts()).toBe(2);
    });

    it.each([
      ['destroy()', () => client.destroy(), 0],
      ['a stale copy', () => socket().close(4409), 0],
      ['a normal close', () => socket().close(1000), 1], // the next attempt
    ])('leaves no timer of the watch after %s', (_, end, left) => {
      start(FakeSocket);
      client.awareness.destroy(); // it has a timer of its own
      expect(vi.getTimerCount()).toBe(0);
      socket().heartbeat();
      expect(vi.getTimerCount()).toBe(1);

      end();

      expect(vi.getTimerCount()).toBe(left);
    });
  });

  it('brings what was drawn after the connection went silent to the board after the reconnect (#1204)', async () => {
    const statuses: string[] = [];
    const client = new YjsWebsocketClient(`${server.url}?board=silent`, new Y.Doc(), {
      WebSocketImpl,
      reconnectDelayMs: 30,
      onStatusChange: (status) => statuses.push(status),
    });
    await waitUntil(() => client.isSynced);
    server.sendHeartbeat('{"intervalMs":100}');
    server.silenceConnections();

    client.doc.getMap('board').set('drawn', 'in the silence');
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(statuses.at(-1)).toBe('connected');
    expect(server.docOf('silent').getMap('board').has('drawn')).toBe(false);

    await waitUntil(() => server.docOf('silent').getMap('board').has('drawn'));
    expect(server.docOf('silent').getMap('board').get('drawn')).toBe('in the silence');
    expect(statuses.slice(0, 4)).toEqual(['connecting', 'connected', 'disconnected', 'connecting']);
    client.destroy();
    server.dropConnections();
  });
});
