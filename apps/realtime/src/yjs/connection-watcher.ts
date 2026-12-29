import { type ConnectionContext, runInConnection } from '@elysion/node-logging';
import { Inject, Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import type { WebSocket } from 'ws';
import { ConnectionMetrics } from '../metrics/connection-metrics.js';
import { ClientSender } from './client-sender.js';
import { CONNECTION_OPTIONS, type ConnectionOptions } from './connection-options.js';
import { heartbeatMessage } from './messages.js';

/** A connection with this many pings in a row unanswered is ended. */
const MAX_UNANSWERED_PINGS = 2;

/** What can be seen of a connection from outside at one moment. */
export interface ConnectionReading {
  /** Every byte received so far. */
  readonly bytesRead: number;
  /** The output that still waits to be sent. */
  readonly bytesWaiting: number;
  /** What of the write in progress the operating system has not taken yet. */
  readonly bytesQueued: number;
}

/**
 * The network connection under a socket. `_handle` is internal to Node, which reads `writeQueueSize` itself to keep a
 * socket that is still writing from timing out; without it, only whole writes show as progress.
 */
export interface Connection {
  readonly bytesRead: number;
  readonly _handle?: { readonly writeQueueSize?: number } | null;
}

/**
 * Whether something happened on the connection between two readings: bytes arrived (a pong, or a part of a large
 * message that is still arriving) or the peer took some of what waited (a large download). `ws` writes a message in one
 * piece, so `bytesWaiting` stands still until all of it is out; `bytesQueued` falls while it goes.
 */
export function gaveSignOfLife(last: ConnectionReading, current: ConnectionReading): boolean {
  return (
    current.bytesRead > last.bytesRead ||
    current.bytesWaiting < last.bytesWaiting ||
    current.bytesQueued < last.bytesQueued
  );
}

interface Watched {
  /** The network connection under the socket: the `socket` of the upgrade request. */
  readonly connection: Connection;
  readonly context: ConnectionContext;
  /** The reading at the last ping; unset until the first one. */
  atPing?: ConnectionReading;
  unanswered: number;
  /** Let into its board: it gets the heartbeats. */
  admitted: boolean;
}

/**
 * A connection that vanished without a close (a laptop that sleeps, a lost network) stays open until TCP gives up, and
 * its person stays on the board for the others. So every open socket is pinged each
 * {@link ConnectionOptions.pingIntervalMs}, and one that gave no sign of life for two pings in a row is terminated: at
 * the latest three intervals after its last sign of life. Its `close` event then runs as for any lost connection.
 *
 * The page does not see the pings, so an admitted client also gets a heartbeat message with each of them, from which it
 * notices a server that went silent (#1204).
 */
@Injectable()
export class ConnectionWatcher implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(ConnectionWatcher.name);
  private readonly sockets = new Map<WebSocket, Watched>();
  private timer: NodeJS.Timeout | undefined;

  constructor(
    private readonly metrics: ConnectionMetrics,
    @Inject(CONNECTION_OPTIONS) private readonly options: ConnectionOptions,
    private readonly sender: ClientSender,
  ) {}

  onModuleInit(): void {
    if (this.options.pingIntervalMs > 0) {
      this.timer = setInterval(() => this.check(), this.options.pingIntervalMs);
      this.timer.unref();
    }
  }

  onModuleDestroy(): void {
    clearInterval(this.timer);
  }

  watch(socket: WebSocket, connection: Connection, context: ConnectionContext): void {
    this.sockets.set(socket, { connection, context, unanswered: 0, admitted: false });
  }

  /** The socket was let into its board: it gets its first heartbeat now and the next ones with the pings. */
  admit(socket: WebSocket): void {
    const watched = this.sockets.get(socket);
    if (watched && this.options.pingIntervalMs > 0) {
      watched.admitted = true;
      this.sendHeartbeat(socket);
    }
  }

  unwatch(socket: WebSocket): void {
    this.sockets.delete(socket);
  }

  /** One round over every socket. */
  private check(): void {
    for (const [socket, watched] of this.sockets) {
      // The timer runs outside the connection's context.
      runInConnection(watched.context, () => {
        try {
          this.checkSocket(socket, watched);
        } catch (error) {
          this.logger.warn(`Checking a WebSocket connection failed: ${String(error)}`);
        }
      });
    }
  }

  private checkSocket(socket: WebSocket, watched: Watched): void {
    if (socket.readyState !== socket.OPEN) {
      return; // closing already
    }
    if (watched.atPing) {
      watched.unanswered = gaveSignOfLife(watched.atPing, this.read(socket, watched))
        ? 0
        : watched.unanswered + 1;
    }
    if (watched.unanswered >= MAX_UNANSWERED_PINGS) {
      this.sockets.delete(socket);
      this.logger.log('WebSocket connection ended: it did not answer the pings');
      this.metrics.closed('silent');
      // Not `close()`: a close frame cannot reach the peer, and `ws` would wait for its answer.
      socket.terminate();
      return;
    }
    socket.ping();
    if (watched.admitted) {
      this.sendHeartbeat(socket);
    }
    // Read after both, so that their own bytes do not count as output that waits and then drains.
    watched.atPing = this.read(socket, watched);
  }

  private sendHeartbeat(socket: WebSocket): void {
    this.sender.send(socket, heartbeatMessage(this.options.pingIntervalMs));
  }

  private read(socket: WebSocket, watched: Watched): ConnectionReading {
    return {
      bytesRead: watched.connection.bytesRead,
      bytesWaiting: socket.bufferedAmount,
      // oxlint-disable-next-line no-underscore-dangle -- the name of Node's internal socket handle
      bytesQueued: watched.connection._handle?.writeQueueSize ?? 0,
    };
  }
}
