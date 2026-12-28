import { Injectable } from '@nestjs/common';
import { Gauge, Registry, collectDefaultMetrics } from '@prometheus-io/client';
import { YjsRoomRegistry } from '../yjs/yjs-room-registry.js';
import { ConnectionMetrics } from './connection-metrics.js';
import { SaveMetrics } from './save-metrics.js';

/**
 * Prometheus metrics of the realtime service, served at `GET /metrics` (docs/specs/gateway.md): the process's
 * own (CPU, memory, event loop) plus the open WebSocket connections and the rooms held in memory. The gauges
 * read the registry when they are scraped, so there is nothing to keep in step.
 */
@Injectable()
export class MetricsService {
  readonly registry = new Registry();

  constructor(
    rooms: YjsRoomRegistry,
    private readonly saveMetrics: SaveMetrics,
    private readonly connectionMetrics: ConnectionMetrics,
  ) {
    collectDefaultMetrics({ register: this.registry });
    // oxlint-disable-next-line no-new -- a gauge registers itself in `registers` and is read by its `collect`
    new Gauge({
      name: 'elysion_realtime_websocket_connections',
      help: 'Open WebSocket connections that were admitted to a room.',
      registers: [this.registry],
      collect() {
        this.set(rooms.stats().connections);
      },
    });
    // oxlint-disable-next-line no-new -- a gauge registers itself in `registers` and is read by its `collect`
    new Gauge({
      name: 'elysion_realtime_rooms',
      help: 'Boards whose document is held in memory.',
      registers: [this.registry],
      collect() {
        this.set(rooms.stats().rooms);
      },
    });
  }

  render(): Promise<string> {
    return Registry.merge([
      this.registry,
      this.saveMetrics.registry,
      this.connectionMetrics.registry,
    ]).metrics();
  }
}
