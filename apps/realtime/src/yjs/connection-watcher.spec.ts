import { createConnectionContext, currentRequestId } from '@elysion/node-logging';
import { Logger } from '@nestjs/common';
import type { IncomingMessage } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as decoding from 'lib0/decoding';
import { WebSocket, WebSocketServer } from 'ws';
import { ConnectionMetrics } from '../metrics/connection-metrics.js';
import { ClientSender } from './client-sender.js';
import { connectionOptionsFromEnv } from './connection-options.js';
import { ConnectionWatcher, gaveSignOfLife } from './connection-watcher.js';

const INTERVAL_MS = 1000;

/** A socket and the network connection under it, with everything the watcher reads and does. */
function fakeConnection() {
  const connection = { bytesRead: 100 };
  const socket = {
    OPEN: 1,
    readyState: 1,
    bufferedAmount: 0,
    ping: vi.fn(),
    send: vi.fn(),
    terminate: vi.fn(),
  };
  return { connection, socket, ws: socket as unknown as WebSocket };
}

/** The heartbeats (message type 9) a fake socket was sent, as their JSON. */
const heartbeats = ({ send }: ReturnType<typeof fakeConnection>['socket']) =>
  send.mock.calls.map(([data]) => {
    const decoder = decoding.createDecoder(data as Uint8Array);
    expect(decoding.readVarUint(decoder)).toBe(9);
    return JSON.parse(decoding.readVarString(decoder)) as unknown;
  });

describe('gaveSignOfLife', () => {
  const last = { bytesRead: 10, bytesWaiting: 50, bytesQueued: 30 };

  it.each([
    ['bytes arrived', { ...last, bytesRead: 11 }, true],
    ['waiting output became less', { ...last, bytesWaiting: 49 }, true],
    ['the write in progress went on', { ...last, bytesQueued: 29 }, true],
    ['nothing moved', { ...last }, false],
    ['more output waits', { ...last, bytesWaiting: 80, bytesQueued: 60 }, false],
  ])('%s', (_, current, alive) => {
    expect(gaveSignOfLife(last, current)).toBe(alive);
  });
});

describe('ConnectionWatcher', () => {
  let metrics: ConnectionMetrics;
  let watcher: ConnectionWatcher;
  const rounds = (count: number) => vi.advanceTimersByTime(count * INTERVAL_MS);
  const silentEnds = async () =>
    (await metrics.registry.metrics()).match(
      /elysion_realtime_connections_closed_total\{reason="silent"\} (\d+)/,
    )?.[1];

  function start(pingIntervalMs = INTERVAL_MS): void {
    const options = {
      pingIntervalMs,
      maxBufferedBytes: 0,
      presenceMessagesPerSecond: 0,
      documentMessagesPerSecond: 0,
      lowestClientProtocol: 1,
    };
    watcher = new ConnectionWatcher(metrics, options, new ClientSender(metrics, options));
    watcher.onModuleInit();
  }

  function watched(requestId = 'conn-12345678') {
    const fake = fakeConnection();
    const upgrade = { headers: { 'x-request-id': requestId } } as unknown as IncomingMessage;
    watcher.watch(fake.ws, fake.connection, createConnectionContext(upgrade));
    return fake;
  }

  beforeEach(() => {
    vi.useFakeTimers();
    metrics = new ConnectionMetrics();
  });

  afterEach(() => {
    watcher?.onModuleDestroy();
    // In this order: restoring a spy on a faked timer after the real ones are back would put the fake one back.
    vi.restoreAllMocks();
    vi.useRealTimers();
  });

  it('keeps a connection that answers every ping', async () => {
    start();
    const { socket, connection } = watched();
    socket.ping.mockImplementation(() => setTimeout(() => (connection.bytesRead += 6), 1));

    rounds(10);

    expect(socket.ping).toHaveBeenCalledTimes(10);
    expect(socket.terminate).not.toHaveBeenCalled();
    expect(await silentEnds()).toBe('0');
  });

  it('keeps a connection with one unanswered ping, and starts over when it answers', () => {
    start();
    const { socket, connection } = watched();

    rounds(2); // the first ping went unanswered
    connection.bytesRead += 6;
    rounds(2);

    expect(socket.terminate).not.toHaveBeenCalled();
  });

  it('ends a connection once, after two unanswered pings, and counts and logs it', async () => {
    let requestId: string | undefined;
    const log = vi.spyOn(Logger.prototype, 'log').mockImplementation(() => {
      requestId = currentRequestId();
    });
    start();
    const { socket } = watched();

    rounds(2);
    expect(socket.terminate).not.toHaveBeenCalled();
    rounds(5);

    expect(socket.ping).toHaveBeenCalledTimes(2);
    expect(socket.terminate).toHaveBeenCalledTimes(1);
    expect(await silentEnds()).toBe('1');
    expect(log).toHaveBeenCalledTimes(1);
    expect(requestId).toBe('conn-12345678');
  });

  it('keeps a connection whose waiting output drains, without a pong', () => {
    start();
    const { socket } = watched();
    socket.bufferedAmount = 10_000;

    for (let i = 0; i < 6; i++) {
      rounds(1);
      socket.bufferedAmount -= 100;
    }

    expect(socket.terminate).not.toHaveBeenCalled();
  });

  it('leaves a socket that is closing already alone', () => {
    start();
    const { socket } = watched();
    socket.readyState = 2;

    rounds(5);

    expect(socket.ping).not.toHaveBeenCalled();
    expect(socket.terminate).not.toHaveBeenCalled();
  });

  it('goes on with the other sockets when one fails, and logs it', () => {
    const warn = vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    start();
    const broken = watched();
    broken.socket.ping.mockImplementation(() => {
      throw new Error('broken');
    });
    const other = watched();

    rounds(1);

    expect(other.socket.ping).toHaveBeenCalledTimes(1);
    expect(warn).toHaveBeenCalledWith('Checking a WebSocket connection failed: Error: broken');
  });

  it('forgets a socket that closed', () => {
    start();
    const { socket, ws } = watched();

    watcher.unwatch(ws);
    rounds(5);

    expect(socket.ping).not.toHaveBeenCalled();
  });

  it('neither pings nor ends anything when it is switched off', () => {
    start(0);
    const { socket } = watched();

    rounds(10);

    expect(socket.ping).not.toHaveBeenCalled();
    expect(socket.terminate).not.toHaveBeenCalled();
  });

  it('sends a heartbeat with the interval at the admission and then with every ping', () => {
    start();
    const { socket, connection, ws } = watched();
    socket.ping.mockImplementation(() => (connection.bytesRead += 6));

    watcher.admit(ws);
    expect(heartbeats(socket)).toEqual([{ intervalMs: 1000 }]);
    rounds(2);

    expect(socket.ping).toHaveBeenCalledTimes(2);
    expect(heartbeats(socket)).toEqual([
      { intervalMs: 1000 },
      { intervalMs: 1000 },
      { intervalMs: 1000 },
    ]);
  });

  it('pings a connection that is not admitted without a heartbeat', () => {
    start();
    const { socket } = watched();

    rounds(1);

    expect(socket.ping).toHaveBeenCalledTimes(1);
    expect(socket.send).not.toHaveBeenCalled();
  });

  it('sends no heartbeat when the pings are switched off', () => {
    start(0);
    const { socket, ws } = watched();

    watcher.admit(ws);
    rounds(10);

    expect(socket.send).not.toHaveBeenCalled();
  });

  it('sends no heartbeat to a socket that closed before its admission', () => {
    start();
    const { socket, ws } = watched();
    watcher.unwatch(ws);

    watcher.admit(ws);
    rounds(1);

    expect(socket.send).not.toHaveBeenCalled();
  });

  it('ends a silent connection also when it gets heartbeats', () => {
    start();
    const { socket, ws } = watched();
    // What was sent waits until the peer takes it: it must not look like output that drains.
    socket.send.mockImplementation(() => (socket.bufferedAmount += 20));

    watcher.admit(ws);
    rounds(3);

    expect(socket.terminate).toHaveBeenCalledTimes(1);
  });

  it('does not keep the process alive', () => {
    const unref = vi.fn();
    vi.spyOn(globalThis, 'setInterval').mockReturnValue({ unref } as unknown as NodeJS.Timeout);

    start();

    expect(unref).toHaveBeenCalledTimes(1);
  });

  it('stops its rounds when the service stops', () => {
    start();
    const { socket } = watched();

    watcher.onModuleDestroy();
    rounds(5);

    expect(socket.ping).not.toHaveBeenCalled();
  });
});

describe('connectionOptionsFromEnv', () => {
  afterEach(() => vi.unstubAllEnvs());

  it.each([
    [undefined, 30_000],
    ['', 30_000],
    ['soon', 30_000],
    ['-1', 30_000],
    ['0', 0],
    [' 5000 ', 5000],
    ['1e12', 2 ** 31 - 1],
  ])('reads WS_PING_INTERVAL_MS=%j as %d ms', (value, expected) => {
    vi.stubEnv('WS_PING_INTERVAL_MS', value);

    expect(connectionOptionsFromEnv().pingIntervalMs).toBe(expected);
  });

  it.each([
    [undefined, 16_777_216],
    ['', 16_777_216],
    ['lots', 16_777_216],
    ['-1', 16_777_216],
    ['0', 0],
    [' 1024 ', 1024],
  ])('reads WS_MAX_BUFFERED_BYTES=%j as %d bytes', (value, expected) => {
    vi.stubEnv('WS_MAX_BUFFERED_BYTES', value);

    expect(connectionOptionsFromEnv().maxBufferedBytes).toBe(expected);
  });

  it.each([
    ['WS_PRESENCE_MESSAGES_PER_SECOND', 'presenceMessagesPerSecond', 100],
    ['WS_DOCUMENT_MESSAGES_PER_SECOND', 'documentMessagesPerSecond', 300],
  ] as const)('reads %s, and takes %s as %d when it is not set', (name, option, byDefault) => {
    const read = (value: string | undefined) => {
      vi.stubEnv(name, value);
      return connectionOptionsFromEnv()[option];
    };

    expect([undefined, '', 'many', '-1'].map(read)).toEqual(Array(4).fill(byDefault));
    expect(['0', ' 25 ', '0.5'].map(read)).toEqual([0, 25, 0.5]);
  });
});

describe('ConnectionWatcher with a real socket', () => {
  it('keeps a connection that is slowly taking one large message', async () => {
    const message = Buffer.alloc(16 * 1024 * 1024);
    const watcher = new ConnectionWatcher(
      new ConnectionMetrics(),
      {
        pingIntervalMs: 500,
        maxBufferedBytes: 0,
        presenceMessagesPerSecond: 0,
        documentMessagesPerSecond: 0,
        lowestClientProtocol: 1,
      },
      new ClientSender(),
    );
    const server = new WebSocketServer({ port: 0 });
    server.on('connection', (socket, request) => {
      watcher.watch(socket, request.socket, createConnectionContext(request));
      socket.send(message);
    });
    watcher.onModuleInit();
    const client = new WebSocket(`ws://127.0.0.1:${(server.address() as AddressInfo).port}`);
    // One piece every 10 ms: the message takes seconds, and the pong waits behind it.
    client.once('upgrade', ({ socket }) => {
      // After `open`: `ws` listens to the socket by then, so no piece gets past it.
      client.once('open', () => {
        socket.on('data', () => {
          socket.pause();
          setTimeout(() => socket.resume(), 10);
        });
      });
    });

    try {
      const received = await new Promise<number>((resolve, reject) => {
        client.once('message', (data: Buffer) => resolve(data.length));
        client.once('close', (code) => reject(new Error(`ended with ${code} in the download`)));
      });

      expect(received).toBe(message.length);
    } finally {
      watcher.onModuleDestroy();
      client.terminate();
      server.close();
    }
  }, 30_000);
});
