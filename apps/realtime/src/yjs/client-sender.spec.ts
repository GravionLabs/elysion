import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { WebSocket } from 'ws';
import { ConnectionMetrics } from '../metrics/connection-metrics.js';
import { ClientSender, WS_CLOSE_TRY_AGAIN_LATER } from './client-sender.js';

const LIMIT = 100;

/** A socket with `bufferedAmount` bytes waiting; `close` ends its being open, as `ws` does. */
function fakeSocket(bufferedAmount?: number) {
  const socket = {
    OPEN: 1,
    readyState: 1,
    bufferedAmount,
    send: vi.fn(),
    close: vi.fn(() => {
      socket.readyState = 2;
    }),
  };
  return socket;
}

const asSocket = (socket: ReturnType<typeof fakeSocket>) => socket as unknown as WebSocket;

describe('ClientSender', () => {
  const message = new Uint8Array([1, 2, 3]);
  let metrics: ConnectionMetrics;
  let sender: ClientSender;

  const slowCloses = async () =>
    Number(
      /elysion_realtime_connections_closed_total\{reason="slow"\} (\d+)/.exec(
        await metrics.registry.metrics(),
      )?.[1],
    );

  const senderWith = (maxBufferedBytes: number) =>
    new ClientSender(metrics, {
      pingIntervalMs: 0,
      maxBufferedBytes,
      presenceMessagesPerSecond: 0,
      documentMessagesPerSecond: 0,
      lowestClientProtocol: 1,
    });

  beforeEach(() => {
    metrics = new ConnectionMetrics();
    sender = senderWith(LIMIT);
  });

  it.each([0, LIMIT - 1, LIMIT])('sends with %d bytes waiting', async (waiting) => {
    const socket = fakeSocket(waiting);

    sender.send(asSocket(socket), message);

    expect(socket.send).toHaveBeenCalledExactlyOnceWith(message);
    expect(socket.close).not.toHaveBeenCalled();
    expect(await slowCloses()).toBe(0);
  });

  it('closes a connection above the limit with 1013 instead of sending, once and counted once', async () => {
    const socket = fakeSocket(LIMIT + 1);

    sender.send(asSocket(socket), message);
    sender.send(asSocket(socket), message);
    sender.send(asSocket(socket), message);

    expect(socket.send).not.toHaveBeenCalled();
    expect(socket.close).toHaveBeenCalledExactlyOnceWith(
      WS_CLOSE_TRY_AGAIN_LATER,
      expect.any(String),
    );
    expect(WS_CLOSE_TRY_AGAIN_LATER).toBe(1013);
    expect(await slowCloses()).toBe(1);
  });

  it('sends a message larger than the limit to a connection with nothing waiting', () => {
    const socket = fakeSocket(0);
    const large = new Uint8Array(10 * LIMIT);

    sender.send(asSocket(socket), large);

    expect(socket.send).toHaveBeenCalledExactlyOnceWith(large);
  });

  it('has no limit with 0', () => {
    const socket = fakeSocket(Number.MAX_SAFE_INTEGER);

    senderWith(0).send(asSocket(socket), message);

    expect(socket.send).toHaveBeenCalledExactlyOnceWith(message);
    expect(socket.close).not.toHaveBeenCalled();
  });

  it('leaves a socket alone that is not open', async () => {
    const socket = fakeSocket(LIMIT + 1);
    socket.readyState = 3;

    sender.send(asSocket(socket), message);

    expect(socket.send).not.toHaveBeenCalled();
    expect(socket.close).not.toHaveBeenCalled();
    expect(await slowCloses()).toBe(0);
  });

  describe('without options and metrics', () => {
    afterEach(() => vi.restoreAllMocks());

    it('limits at 16 MiB, and takes a socket without `bufferedAmount` for one with nothing waiting', () => {
      const unknown = fakeSocket();
      const full = fakeSocket(16 * 1024 * 1024);
      const over = fakeSocket(16 * 1024 * 1024 + 1);
      const plain = new ClientSender();

      for (const socket of [unknown, full, over]) plain.send(asSocket(socket), message);

      expect(unknown.send).toHaveBeenCalledExactlyOnceWith(message);
      expect(full.send).toHaveBeenCalledExactlyOnceWith(message);
      expect(over.close).toHaveBeenCalledExactlyOnceWith(1013, expect.any(String));
    });
  });
});
