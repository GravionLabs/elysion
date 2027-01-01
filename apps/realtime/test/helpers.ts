import type { AddressInfo } from 'node:net';
import type { Writable } from 'node:stream';
import { INestApplication } from '@nestjs/common';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { WsAdapter } from '@nestjs/platform-ws';
import { Test } from '@nestjs/testing';
import { Logger } from 'nestjs-pino';
import * as decoding from 'lib0/decoding';
import * as encoding from 'lib0/encoding';
import * as syncProtocol from 'y-protocols/sync';
import * as Y from 'yjs';
import type { ClientOptions, RawData } from 'ws';
import { WebSocket } from 'ws';
import { AppModule } from '../src/app.module.js';
import { applyHttpLimits } from '../src/http-limits.js';
import {
  CONNECTION_OPTIONS,
  type ConnectionOptions,
  DEFAULT_DOCUMENT_MESSAGES_PER_SECOND,
  DEFAULT_MAX_BUFFERED_BYTES,
  DEFAULT_PRESENCE_MESSAGES_PER_SECOND,
  LOWEST_CLIENT_PROTOCOL,
} from '../src/yjs/connection-options.js';
import { LOG_STREAM } from '../src/logging/logging.module.js';
import { MembershipSource } from '../src/membership/membership-source.js';
import { MEMBERSHIP_OPTIONS } from '../src/membership/membership-watcher.js';
import { DocumentStore } from '../src/persistence/document-store.js';
import { InMemorySnapshotSource, SnapshotSource } from '../src/persistence/snapshot-source.js';
import {
  MESSAGE_HEARTBEAT,
  MESSAGE_RESTORED,
  MESSAGE_ROLE,
  MESSAGE_SYNC,
} from '../src/yjs/protocol.js';
import { PERSISTENCE_OPTIONS } from '../src/yjs/yjs-room-registry.js';

/** Helpers shared by the e2e suites that drive the real app with real WebSocket clients. */

function toUint8Array(data: RawData): Uint8Array {
  if (Array.isArray(data)) return new Uint8Array(Buffer.concat(data));
  if (data instanceof ArrayBuffer) return new Uint8Array(data);
  return new Uint8Array(data.buffer, data.byteOffset, data.byteLength);
}

/** Speaks the sync protocol both ways: asks for the server's state on open and sends its own updates. */
export class SyncClient {
  readonly doc = new Y.Doc();
  readonly closed: Promise<number>;
  /** The announcements of restores (message type 6) this client received. */
  readonly restored: unknown[] = [];
  /** The role messages (type 7) this client received. */
  readonly roles: unknown[] = [];
  /** The heartbeats (type 9) this client received. */
  readonly heartbeats: unknown[] = [];
  private readonly socket: WebSocket;

  constructor(url: string, options?: ClientOptions) {
    this.socket = new WebSocket(url, options);
    this.closed = new Promise((resolve) => this.socket.once('close', (code) => resolve(code)));
    this.socket.on('open', () => {
      const encoder = encoding.createEncoder();
      encoding.writeVarUint(encoder, MESSAGE_SYNC);
      syncProtocol.writeSyncStep1(encoder, this.doc);
      this.socket.send(encoding.toUint8Array(encoder));
    });
    this.socket.on('message', (data: RawData) => {
      const decoder = decoding.createDecoder(toUint8Array(data));
      const type = decoding.readVarUint(decoder);
      if (type === MESSAGE_RESTORED)
        this.restored.push(JSON.parse(decoding.readVarString(decoder)));
      if (type === MESSAGE_HEARTBEAT)
        this.heartbeats.push(JSON.parse(decoding.readVarString(decoder)));
      if (type === MESSAGE_ROLE) this.roles.push(JSON.parse(decoding.readVarString(decoder)));
      if (type !== MESSAGE_SYNC) return;
      const encoder = encoding.createEncoder();
      encoding.writeVarUint(encoder, MESSAGE_SYNC);
      syncProtocol.readSyncMessage(decoder, encoder, this.doc, this);
      if (encoding.length(encoder) > 1) this.socket.send(encoding.toUint8Array(encoder));
    });
    this.doc.on('update', (update: Uint8Array, origin: unknown) => {
      if (origin === this || this.socket.readyState !== WebSocket.OPEN) return;
      const encoder = encoding.createEncoder();
      encoding.writeVarUint(encoder, MESSAGE_SYNC);
      syncProtocol.writeUpdate(encoder, update);
      this.socket.send(encoding.toUint8Array(encoder));
    });
  }

  waitForOpen(): Promise<void> {
    return new Promise((resolve, reject) => {
      this.socket.once('open', () => resolve());
      this.socket.once('error', reject);
    });
  }

  /** Stops reading from the network, as a client that cannot keep up does. */
  pause(): void {
    this.socket.pause();
  }

  resume(): void {
    this.socket.resume();
  }

  close(): void {
    this.socket.close();
  }
}

export function waitUntil(check: () => boolean, timeoutMs = 3000): Promise<void> {
  return new Promise((resolve, reject) => {
    const start = Date.now();
    const timer = setInterval(() => {
      if (check()) {
        clearInterval(timer);
        resolve();
      } else if (Date.now() - start > timeoutMs) {
        clearInterval(timer);
        reject(new Error('Timed out waiting for condition'));
      }
    }, 20);
  });
}

export async function startInstance(
  store: DocumentStore,
  options: Record<string, number> = {},
  /** Where the JSON log lines go, for a test that reads them; stdout when unset. */
  logStream?: Writable,
  /** Who still has a role on a board; the check is off (`intervalMs: 0`) unless a test turns it on. */
  membership?: { source: MembershipSource; intervalMs: number },
  /** Where the bytes of a version come from for a restore (ADR 0032). */
  snapshots: SnapshotSource = new InMemorySnapshotSource(),
  /** The pings are off unless a test turns them on; the limits of a connection are the default ones. */
  connections: Partial<ConnectionOptions> = {},
): Promise<{ app: INestApplication; url: string }> {
  const moduleFixture = await Test.createTestingModule({ imports: [AppModule] })
    .overrideProvider(DocumentStore)
    .useValue(store)
    .overrideProvider(SnapshotSource)
    .useValue(snapshots)
    .overrideProvider(LOG_STREAM)
    .useValue(logStream)
    .overrideProvider(MembershipSource)
    .useValue(membership?.source ?? { rolesOf: () => Promise.reject(new Error('not used')) })
    .overrideProvider(CONNECTION_OPTIONS)
    .useValue({
      pingIntervalMs: 0,
      maxBufferedBytes: DEFAULT_MAX_BUFFERED_BYTES,
      presenceMessagesPerSecond: DEFAULT_PRESENCE_MESSAGES_PER_SECOND,
      documentMessagesPerSecond: DEFAULT_DOCUMENT_MESSAGES_PER_SECOND,
      lowestClientProtocol: LOWEST_CLIENT_PROTOCOL,
      ...connections,
    })
    .overrideProvider(MEMBERSHIP_OPTIONS)
    .useValue({ intervalMs: membership?.intervalMs ?? 0 })
    .overrideProvider(PERSISTENCE_OPTIONS)
    .useValue({
      saveDebounceMs: 50,
      saveMaxWaitMs: 500,
      retryBaseMs: 50,
      retryMaxMs: 200,
      evictAfterMs: 300,
      ...options,
    })
    .compile();
  const app = moduleFixture.createNestApplication<NestExpressApplication>();
  applyHttpLimits(app);
  app.useWebSocketAdapter(new WsAdapter(app));
  // As main.ts does: Nest's own logger calls go through pino. Only when a test reads the log lines.
  if (logStream) app.useLogger(app.get(Logger));
  await app.listen(0);
  const address = app.getHttpServer().address() as AddressInfo;
  return { app, url: `ws://127.0.0.1:${address.port}/yjs` };
}
