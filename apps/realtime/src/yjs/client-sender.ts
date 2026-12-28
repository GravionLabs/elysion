import { type ConnectionContext, runInConnection } from '@elysion/node-logging';
import { Inject, Injectable, Logger, Optional } from '@nestjs/common';
import { AsyncLocalStorage } from 'node:async_hooks';
import type { WebSocket } from 'ws';
import { ConnectionMetrics } from '../metrics/connection-metrics.js';
import {
  CONNECTION_OPTIONS,
  type ConnectionOptions,
  DEFAULT_MAX_BUFFERED_BYTES,
} from './connection-options.js';

/** "Try again later": the canvas connects again, without an error, and asks for what it lacks. */
export const WS_CLOSE_TRY_AGAIN_LATER = 1013;

/** Whether more output waits for a connection than the limit allows; a limit of `0` is none. */
export function exceedsLimit(waitingBytes: number, maxBytes: number): boolean {
  return maxBytes > 0 && waitingBytes > maxBytes;
}

/**
 * The one place that sends to a client. `ws` keeps what a client has not read yet in the memory of the process, without
 * a limit of its own, so a connection with more than {@link ConnectionOptions.maxBufferedBytes} waiting is closed
 * instead of being sent more. The limit is compared before the message is added: one message is always sent, whatever
 * its size.
 */
@Injectable()
export class ClientSender {
  private readonly logger = new Logger(ClientSender.name);
  private readonly contexts = new WeakMap<WebSocket, ConnectionContext>();
  /**
   * Runs outside whatever is running now: a send can be part of an HTTP request (a voting notification), whose logger
   * would add that request's id to the line about the connection.
   */
  private readonly outsideRequests = AsyncLocalStorage.snapshot();
  private readonly maxBufferedBytes: number;

  constructor(
    @Optional() private readonly metrics?: ConnectionMetrics,
    @Optional() @Inject(CONNECTION_OPTIONS) options?: ConnectionOptions,
  ) {
    this.maxBufferedBytes = options?.maxBufferedBytes ?? DEFAULT_MAX_BUFFERED_BYTES;
  }

  /** Whose log context the line about closing this socket gets. */
  register(client: WebSocket, context: ConnectionContext): void {
    this.contexts.set(client, context);
  }

  /** Sends to an open socket; one that has too much waiting is closed, once: it is not open any more afterwards. */
  send(client: WebSocket, message: Uint8Array): void {
    if (client.readyState !== client.OPEN) {
      return;
    }
    const waitingBytes = client.bufferedAmount;
    if (exceedsLimit(waitingBytes, this.maxBufferedBytes)) {
      this.closeSlow(client, waitingBytes);
      return;
    }
    client.send(message);
  }

  private closeSlow(client: WebSocket, waitingBytes: number): void {
    client.close(WS_CLOSE_TRY_AGAIN_LATER, 'Too much output is waiting');
    this.metrics?.closed('slow');
    const warn = () =>
      this.logger.warn(
        { waitingBytes, closeCode: WS_CLOSE_TRY_AGAIN_LATER },
        'WebSocket connection closed: more output waits than the limit',
      );
    const context = this.contexts.get(client);
    this.outsideRequests(() => (context ? runInConnection(context, warn) : warn()));
  }
}
