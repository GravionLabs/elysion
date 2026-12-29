import { Writable } from 'node:stream';
import type { AddressInfo } from 'node:net';
import * as decoding from 'lib0/decoding';
import * as encoding from 'lib0/encoding';
import * as awarenessProtocol from 'y-protocols/awareness';
import * as Y from 'yjs';
import { type RawData, WebSocket } from 'ws';
import { InMemoryDocumentStore } from '../src/persistence/in-memory-document-store.js';
import { MESSAGE_AWARENESS } from '../src/yjs/protocol.js';
import { startInstance, SyncClient, waitUntil } from './helpers.js';
import { boardUrl } from './ws-token.js';

/**
 * A connection that vanished without a close is ended because it answers no ping (docs/specs/realtime.md, "Limits of a
 * connection"). Real sockets: a client with `autoPong: false` is such a connection, as far as the server can tell.
 */
describe('a connection that is gone (e2e)', () => {
  const INTERVAL_MS = 100;
  let app: Awaited<ReturnType<typeof startInstance>>['app'];
  let url: string;
  let origin: string;
  const logLines: Array<Record<string, unknown>> = [];
  const logs = new Writable({
    write(chunk: Buffer, _encoding, done) {
      for (const line of chunk.toString().split('\n').filter(Boolean)) {
        logLines.push(JSON.parse(line) as Record<string, unknown>);
      }
      done();
    },
  });

  beforeAll(async () => {
    ({ app, url } = await startInstance(
      new InMemoryDocumentStore(),
      {},
      logs,
      undefined,
      undefined,
      { pingIntervalMs: INTERVAL_MS },
    ));
    origin = `http://127.0.0.1:${(app.getHttpServer().address() as AddressInfo).port}`;
  });

  afterAll(async () => {
    await app.close();
  });

  const metric = async (name: string) => {
    const text = await (await fetch(`${origin}/metrics`)).text();
    return Number(
      text
        .split('\n')
        .find((line) => line.startsWith(`${name} `))
        ?.split(' ')[1],
    );
  };
  const SILENT_ENDS = 'elysion_realtime_connections_closed_total{reason="silent"}';

  /** A client that announces `name` when given one, and keeps the awareness states it is sent. */
  async function connect(boardId: string, sub: string, autoPong: boolean, name?: string) {
    const awareness = new awarenessProtocol.Awareness(new Y.Doc());
    awareness.setLocalState(null);
    const socket = new WebSocket(boardUrl(url, boardId, { sub }), { autoPong });
    socket.on('message', (data: RawData) => {
      const decoder = decoding.createDecoder(new Uint8Array(data as Buffer));
      if (decoding.readVarUint(decoder) !== MESSAGE_AWARENESS) return;
      awarenessProtocol.applyAwarenessUpdate(
        awareness,
        decoding.readVarUint8Array(decoder),
        socket,
      );
    });
    const closed = new Promise<number>((resolve) => socket.once('close', resolve));
    await new Promise((resolve, reject) => socket.once('open', resolve).once('error', reject));
    if (name) {
      awareness.setLocalState({ name });
      const encoder = encoding.createEncoder();
      encoding.writeVarUint(encoder, MESSAGE_AWARENESS);
      encoding.writeVarUint8Array(
        encoder,
        awarenessProtocol.encodeAwarenessUpdate(awareness, [awareness.clientID]),
      );
      socket.send(encoding.toUint8Array(encoder));
    }
    return { socket, awareness, closed };
  }

  it('is noticed by the client too: it gets a heartbeat at its admission and with every ping', async () => {
    const client = new SyncClient(boardUrl(url, 'heartbeat', { sub: 'listener' }));

    await waitUntil(() => client.heartbeats.length >= 3);

    expect(client.heartbeats.slice(0, 3)).toEqual([
      { intervalMs: 100 },
      { intervalMs: 100 },
      { intervalMs: 100 },
    ]);
    client.close();
    await client.closed;
    // The next test counts the rooms.
    const start = Date.now();
    while ((await metric('elysion_realtime_rooms')) > 0 && Date.now() - start < 3000) {
      await new Promise((resolve) => setTimeout(resolve, 50));
    }
  });

  it('is ended: the others are told, the gauge goes down and the room is unloaded; one that answers stays', async () => {
    expect(await metric(SILENT_ENDS)).toBe(0);
    const listener = await connect('gone', 'listener', true);
    const silent = await connect('gone', 'silent', false, 'Ada');
    const id = silent.awareness.clientID;
    await waitUntil(() => listener.awareness.getStates().has(id));
    const alone = await connect('alone', 'silent-too', false);

    await Promise.all([silent.closed, alone.closed]);
    await waitUntil(() => !listener.awareness.getStates().has(id));
    await new Promise((resolve) => setTimeout(resolve, 5 * INTERVAL_MS));

    expect(listener.socket.readyState).toBe(WebSocket.OPEN);
    expect(await metric('elysion_realtime_websocket_connections')).toBe(1);
    expect(await metric('elysion_realtime_rooms')).toBe(1); // `alone` is unloaded
    expect(await metric(SILENT_ENDS)).toBe(2);
    expect(logLines).toContainEqual(
      expect.objectContaining({
        level: 'info',
        message: 'WebSocket connection ended: it did not answer the pings',
        requestId: expect.any(String),
        userId: 'silent',
      }),
    );

    listener.socket.close();
    await listener.closed;
    const start = Date.now();
    while ((await metric('elysion_realtime_rooms')) > 0 && Date.now() - start < 3000) {
      await new Promise((resolve) => setTimeout(resolve, 50));
    }
    expect(await metric('elysion_realtime_websocket_connections')).toBe(0);
    expect(await metric('elysion_realtime_rooms')).toBe(0);
  });
});
