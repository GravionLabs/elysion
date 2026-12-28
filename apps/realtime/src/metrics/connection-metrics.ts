import { Injectable } from '@nestjs/common';
import { Counter, Registry } from '@prometheus-io/client';

/** Why the service itself ended a connection. */
export type ConnectionCloseReason = 'silent' | 'slow';

/**
 * What the service reports about the connections it ends. {@link ConnectionWatcher} and {@link ClientSender} write it,
 * {@link MetricsService} serves it.
 */
@Injectable()
export class ConnectionMetrics {
  readonly registry = new Registry();

  readonly #closed = new Counter({
    name: 'elysion_realtime_connections_closed_total',
    help: 'WebSocket connections the service ended, by reason (silent: the pings were not answered; slow: too much output waited).',
    labelNames: ['reason'],
    registers: [this.registry],
  });

  constructor() {
    // Served with 0 from the start, so that a rate over it sees the first end.
    this.#closed.inc({ reason: 'silent' }, 0);
    this.#closed.inc({ reason: 'slow' }, 0);
  }

  closed(reason: ConnectionCloseReason): void {
    this.#closed.inc({ reason });
  }
}
