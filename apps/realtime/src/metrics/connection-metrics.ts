import { Injectable } from '@nestjs/common';
import { Counter, Registry } from '@prometheus-io/client';

/** Why the service itself ended a connection. */
export type ConnectionCloseReason = 'silent' | 'slow' | 'rate';

/**
 * What the service reports about its connections: the ones it ends and the presence messages it drops.
 * {@link ConnectionWatcher}, {@link ClientSender} and {@link YjsGateway} write it, {@link MetricsService} serves it.
 */
@Injectable()
export class ConnectionMetrics {
  readonly registry = new Registry();

  readonly #closed = new Counter({
    name: 'elysion_realtime_connections_closed_total',
    help: 'WebSocket connections the service ended, by reason (silent: the pings were not answered; slow: too much output waited; rate: more messages than the budget).',
    labelNames: ['reason'],
    registers: [this.registry],
  });

  readonly #presenceDropped = new Counter({
    name: 'elysion_realtime_presence_messages_dropped_total',
    help: 'Presence messages dropped because their connection sent more than its budget.',
    registers: [this.registry],
  });

  constructor() {
    // Served with 0 from the start, so that a rate over it sees the first end.
    this.#closed.inc({ reason: 'silent' }, 0);
    this.#closed.inc({ reason: 'slow' }, 0);
    this.#closed.inc({ reason: 'rate' }, 0);
  }

  closed(reason: ConnectionCloseReason): void {
    this.#closed.inc({ reason });
  }

  presenceDropped(): void {
    this.#presenceDropped.inc();
  }
}
