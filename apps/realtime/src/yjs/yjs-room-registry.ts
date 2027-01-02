import { type ConnectionContext, currentConnection, runInConnection } from '@elysion/node-logging';
import { Inject, Injectable, Logger, OnModuleDestroy, Optional } from '@nestjs/common';
import * as encoding from 'lib0/encoding';
import * as awarenessProtocol from 'y-protocols/awareness';
import * as syncProtocol from 'y-protocols/sync';
import * as Y from 'yjs';
import type { WebSocket } from 'ws';
import { DocumentRelay, type DocumentMessage } from '../document/document-relay.js';
import {
  CommentEventReporter,
  CommentEventsRejectedError,
} from '../persistence/comment-event-reporter.js';
import {
  DocumentRejectedError,
  DocumentStore,
  type StoredDocument,
} from '../persistence/document-store.js';
import { FileReferenceReporter } from '../persistence/file-reference-reporter.js';
import { SnapshotSource } from '../persistence/snapshot-source.js';
import {
  type CommentsSummary,
  MAX_EVENTS_PER_REPORT,
  diffComments,
  summarizeComments,
} from './comment-diff.js';
import { PresenceRelay } from '../presence/presence-relay.js';
import { ClientSender } from './client-sender.js';
import { type BoardRole, WS_CLOSE_FORBIDDEN } from '@elysion/shared-types';
import { SaveMetrics } from '../metrics/save-metrics.js';
import { MESSAGE_RESTORED, MESSAGE_SYNC } from './protocol.js';
import { planAgenda } from './plan-agenda.js';
import { type RestoreResult, restoreSnapshot } from './restore.js';
import {
  ElementsRejectedError,
  type WriteElementsResult,
  type WriteMode,
  encodeWrites,
  planElementsWrite,
} from './write-elements.js';
import { encodeVotingMessage } from '../voting/voting-broadcast.js';
import { rebuildDocument } from './compaction.js';
import { saveStateMessage } from './messages.js';
import { FILES_KEY, fileReferences, listedFiles, storedFileReferences } from './file-references.js';
import { readGeneration } from './generation.js';

export interface PersistenceOptions {
  /** A room is saved this long after its last change... */
  readonly saveDebounceMs: number;
  /** ...but at the latest this long after the first unsaved change. */
  readonly saveMaxWaitMs: number;
  /** A failed save is retried after this long, doubling up to {@link retryMaxMs}. */
  readonly retryBaseMs: number;
  readonly retryMaxMs: number;
  /** A room without clients is unloaded this long after its last client left. */
  readonly evictAfterMs: number;
  /** A room without clients whose save failed this many times in a row is given up: its unsaved state is dropped and it is unloaded. */
  readonly maxFailuresWithoutClients: number;
  /** A board whose stored state is larger than this is rebuilt when nobody has it open any more (ADR 0026); `0` switches compaction off. */
  readonly compactAboveBytes: number;
  /** The largest Yjs update a client may send (ADR 0026). */
  readonly maxUpdateBytes: number;
  /** The largest encoded state of a board; above it updates are refused (ADR 0026). */
  readonly maxDocumentBytes: number;
  /** How long a requested save waits for the state the other instances hold (the backend gives the whole call 5 s). */
  readonly peerStateTimeoutMs: number;
}

export const PERSISTENCE_OPTIONS = Symbol('PERSISTENCE_OPTIONS');

const DEFAULT_PERSISTENCE_OPTIONS: PersistenceOptions = {
  saveDebounceMs: 2_000,
  saveMaxWaitMs: 10_000,
  retryBaseMs: 1_000,
  retryMaxMs: 30_000,
  evictAfterMs: 30_000,
  maxFailuresWithoutClients: 30,
  compactAboveBytes: 1024 * 1024,
  maxUpdateBytes: 2 * 1024 * 1024,
  maxDocumentBytes: 8 * 1024 * 1024,
  peerStateTimeoutMs: 2_000,
};

/** The defaults, with the settings of the environment: `ROOM_EVICT_AFTER_MS`, `COMPACT_THRESHOLD_BYTES` (0: no compaction), `MAX_UPDATE_BYTES` and `MAX_DOCUMENT_BYTES`. */
export function persistenceOptionsFromEnv(): PersistenceOptions {
  const number = (name: string): number | undefined => {
    const raw = process.env[name]?.trim();
    const value = raw ? Number(raw) : Number.NaN;
    return Number.isFinite(value) && value >= 0 ? value : undefined;
  };
  const evictAfterMs = number('ROOM_EVICT_AFTER_MS');
  const compactAboveBytes = number('COMPACT_THRESHOLD_BYTES');
  const maxUpdateBytes = number('MAX_UPDATE_BYTES');
  const maxDocumentBytes = number('MAX_DOCUMENT_BYTES');
  return {
    ...DEFAULT_PERSISTENCE_OPTIONS,
    ...(evictAfterMs === undefined ? {} : { evictAfterMs }),
    ...(compactAboveBytes === undefined ? {} : { compactAboveBytes }),
    ...(maxUpdateBytes ? { maxUpdateBytes } : {}),
    ...(maxDocumentBytes ? { maxDocumentBytes } : {}),
  };
}

/**
 * Origin of updates that came from another instance. They are broadcast to this instance's clients but neither
 * published again (no ping-pong) nor saved by the debounce: the instance that received them from a client saves them.
 * They are counted, so this instance stores what the store still lacks when it is asked to or unloads the room.
 */
const RELAY_ORIGIN = 'document-relay';

/** Origin of updates merged in from the store; they are broadcast to clients but not saved again by themselves. */
const STORE_ORIGIN = 'document-store';

/** The origin of the update a restore makes: it goes to every client and is relayed and saved like an edit. */
const RESTORE_ORIGIN = 'snapshot-restore';

/** The origin of a write of the public API (#961): like a restore, it goes to every client and is relayed and saved like an edit. */
const ELEMENTS_WRITE_ORIGIN = 'public-api-elements';

/** The origin of the removal of `files` entries (ADR 0039): sent, relayed and saved like an edit. */
const FILE_CLEANUP_ORIGIN = 'file-cleanup';

/** After this many failed saves in a row the clients of the board are told that saving fails (#1091). */
const FAILURES_BEFORE_CLIENTS_ARE_TOLD = 3;

/** The file ids of a document: those its canvas uses and those its `files` map lists. */
interface BoardFiles {
  readonly used: string[];
  readonly listed: string[];
}

/** What the registry tracks per room to keep the stored document up to date. */
interface SaveState {
  /** The stored version the next save is based on; `null` while the board has no stored document. */
  version: string | null;
  dirty: boolean;
  firstDirtyAt: number | null;
  timer: NodeJS.Timeout | null;
  saving: Promise<boolean> | null;
  /** True while the running save is due only to relayed updates: it is not unsaved work of this instance. */
  savingRelayedOnly?: boolean;
  /** How many relayed updates the room has taken in, and how many of them the store is known to have. */
  relayed: number;
  relayedStored: number;
  /** The subscription to the board's relay channel; unset after it failed. */
  following?: Promise<unknown>;
  /** The state of the other instances was asked for and did not arrive: the next requested save asks again. */
  behind?: boolean;
  failures: number;
  /** True when the last save attempt failed and the unsaved state was given up (not dirty, yet not stored). */
  lost?: boolean;
  evictionTimer: NodeJS.Timeout | null;
  /** Bumped whenever someone asks for the room, so an eviction that was already under way notices and stops. */
  usage: number;
  /** A rebuild of the document that is under way: whoever asks for the room meanwhile waits for it, because the room is dropped when it succeeds. */
  compaction?: Promise<void> | null;
  /** The connection whose change is waiting to be saved: the save is logged and sent to the backend as its request (ADR 0025). */
  connection?: ConnectionContext;
  /** The comments as of the last save that was reported (or the load), to find what the next save changed (#963). */
  comments?: CommentsSummary;
}

export interface YjsRoom {
  readonly boardId: string;
  readonly doc: Y.Doc;
  readonly awareness: awarenessProtocol.Awareness;
  readonly clients: Set<WebSocket>;
  /** The awareness client ids each socket announced, so they can be removed when it goes away. */
  readonly awarenessIdsBySocket: Map<WebSocket, Set<number>>;
  /** Who each connected socket is and what it may do, from its verified WS token. */
  readonly memberBySocket: Map<WebSocket, ConnectionMember>;
  /** What the encoded state is, about: measured at load and at every save, and grown by the size of each update in between (for the limit on the document). */
  sizeBytes: number;
  /** True from the moment the clients were told that the save keeps failing until a save works (#1091). */
  saveFailing: boolean;
}

/** The identity bound to a connection at the handshake. */
export interface ConnectionMember {
  /** The user's id at the identity provider. */
  readonly sub: string;
  /** The role on this board; a viewer is read-only. */
  readonly role: BoardRole;
}

/** A requested save that waits for the state of the other instances. */
interface PeerWaiter {
  readonly expected: number;
  readonly answered: Set<string>;
  readonly done: () => void;
}

const hasUnstoredRelayed = (state: SaveState): boolean => state.relayed > state.relayedStored;

/** Whether `doc` has integrated everything the state vector names. */
function covers(doc: Y.Doc, stateVector: Uint8Array): boolean {
  const own = Y.decodeStateVector(Y.encodeStateVector(doc));
  return [...Y.decodeStateVector(stateVector)].every(
    ([client, clock]) => (own.get(client) ?? 0) >= clock,
  );
}

function withTimeout<T>(work: Promise<T>, ms: number): Promise<T> {
  let timer: NodeJS.Timeout | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error(`No answer within ${ms} ms`)), ms);
    timer.unref();
  });
  return Promise.race([work, timeout]).finally(() => clearTimeout(timer));
}

/**
 * One in-memory Y.Doc per board id, loaded from the {@link DocumentStore} on first use and kept for the
 * process lifetime (ADR 0011). Docs are shared by reference across all connections for the same board id,
 * so applying an update on one connection updates every client's view of the same object. Changes are
 * saved back a few seconds after the last one, and when the last client leaves.
 */
@Injectable()
export class YjsRoomRegistry implements OnModuleDestroy {
  private readonly logger = new Logger(YjsRoomRegistry.name);
  private readonly rooms = new Map<string, YjsRoom>();
  private readonly loading = new Map<string, Promise<YjsRoom>>();
  private readonly saves = new Map<string, SaveState>();
  private readonly options: PersistenceOptions;
  private readonly peerWaiters = new Map<YjsRoom, Set<PeerWaiter>>();
  /** Requested saves that are fetching the state of the other instances, per board. */
  private readonly catchingUp = new Map<string, Promise<boolean>>();
  /** The file reports under way, per board, one after the other. */
  private readonly fileReports = new Map<string, Promise<void>>();
  /** The lists of kept versions being worked out, per board. */
  private readonly versionLists = new Map<string, Promise<void>>();
  /** Set when the service stops: no further version is read, its list stays unknown. */
  private stopping = false;

  constructor(
    private readonly presence: PresenceRelay,
    private readonly store: DocumentStore,
    private readonly relay: DocumentRelay,
    @Optional() @Inject(PERSISTENCE_OPTIONS) options?: Partial<PersistenceOptions>,
    @Optional() private readonly metrics?: SaveMetrics,
    @Optional() private readonly commentEvents?: CommentEventReporter,
    @Optional() private readonly fileReferenceReporter?: FileReferenceReporter,
    @Optional() private readonly snapshotSource?: SnapshotSource,
    @Optional() private readonly sender: ClientSender = new ClientSender(),
  ) {
    this.options = { ...DEFAULT_PERSISTENCE_OPTIONS, ...options };
  }

  /**
   * The room for a board, loading its stored state first. Concurrent callers for one board share a single
   * load. Rejects when the store cannot be reached: the caller must not serve an empty board then, because
   * the next save would overwrite the real content.
   */
  getOrLoad(boardId: string): Promise<YjsRoom> {
    const existing = this.rooms.get(boardId);
    if (existing) {
      const compaction = this.saves.get(boardId)?.compaction;
      if (compaction) {
        // The room is dropped when the rebuild succeeds: ask again afterwards, and get the rebuilt document.
        return compaction.then(() => this.getOrLoad(boardId));
      }
      this.cancelEviction(boardId);
      return Promise.resolve(existing);
    }
    const pending = this.loading.get(boardId);
    if (pending) {
      return pending;
    }

    const load = this.load(boardId).finally(() => this.loading.delete(boardId));
    this.loading.set(boardId, load);
    return load;
  }

  /** The rooms held in memory right now (a snapshot, safe to iterate while rooms come and go). */
  activeRooms(): YjsRoom[] {
    return [...this.rooms.values()];
  }

  /** What is held in memory right now: the rooms and the connections admitted to them (for the metrics). */
  stats(): { rooms: number; connections: number } {
    let connections = 0;
    for (const room of this.rooms.values()) {
      connections += room.clients.size;
    }
    return { rooms: this.rooms.size, connections };
  }

  /**
   * Stores the board's state now (the backend asks before it keeps a version, ADR 0032), with what the other instances
   * hold of it. Resolves `true` when the store has it, also when no instance has the board open (nothing is loaded then).
   * Resolves `false`, and never rejects, when the state of the other instances did not arrive in time or Valkey or the
   * store failed.
   */
  async saveNow(boardId: string): Promise<boolean> {
    try {
      const pending = this.catchingUp.get(boardId);
      if (pending) {
        // Rejects when that catch-up fails: then this call answers false too.
        return (await pending) ? await this.saveNow(boardId) : false;
      }
      const room = this.rooms.get(boardId);
      if (room && !this.saves.get(boardId)?.behind) {
        return await this.save(room, { relayed: true });
      }
      if (
        !room &&
        (await withTimeout(this.relay.subscribers(boardId), this.options.peerStateTimeoutMs)) === 0
      ) {
        return true;
      }
      // Another call may have started while Valkey was asked.
      if (this.catchingUp.has(boardId)) {
        return await this.saveNow(boardId);
      }
      const saving = this.saveWithPeerState(boardId).finally(() => this.catchingUp.delete(boardId));
      this.catchingUp.set(boardId, saving);
      return await saving;
    } catch (error) {
      this.logger.warn(`Saving board ${boardId} on request failed: ${String(error)}`);
      return false;
    }
  }

  /** Loads the board if needed, takes in what the other instances hold, and stores what the store lacks. */
  private async saveWithPeerState(boardId: string): Promise<boolean> {
    const room = await this.getOrLoad(boardId);
    const state = this.saves.get(boardId);
    try {
      if (state) state.behind = true;
      if (state && !state.following) this.followRelay(room); // the last subscribe failed
      await this.fetchPeerState(room, state?.following);
      if (state) state.behind = false;
      return await this.save(room, { relayed: true });
    } finally {
      if (room.clients.size === 0 && this.rooms.get(boardId) === room) this.scheduleEviction(room);
    }
  }

  /**
   * Asks the other instances for what this room lacks and resolves once each of them has answered: a peer's `update`
   * arrives before its `hello-ack` on one connection. Rejects when that takes too long or Valkey fails.
   */
  private async fetchPeerState(room: YjsRoom, following?: Promise<unknown>): Promise<void> {
    let waiter: PeerWaiter | undefined;
    const exchange = async (): Promise<void> => {
      await following;
      const expected = (await this.relay.subscribers(room.boardId)) - 1; // not this instance
      if (expected <= 0) return;
      await new Promise<void>((done, reject) => {
        waiter = { expected, answered: new Set(), done };
        const waiters = this.peerWaiters.get(room) ?? new Set<PeerWaiter>();
        this.peerWaiters.set(room, waiters.add(waiter));
        this.relay
          .publish(room.boardId, { type: 'hello', data: Y.encodeStateVector(room.doc) })
          .catch(reject);
      });
    };
    try {
      await withTimeout(exchange(), this.options.peerStateTimeoutMs);
    } finally {
      const waiters = this.peerWaiters.get(room);
      if (waiter) waiters?.delete(waiter);
      if (waiters?.size === 0) this.peerWaiters.delete(room);
    }
  }

  /** Counts a peer's `hello-ack` once the room has everything the peer says it holds. */
  private peerAnswered(room: YjsRoom, from: string, stateVector: Uint8Array): void {
    const waiters = this.peerWaiters.get(room);
    // An ack that answers somebody else's hello may name more than came with it: ours is still under way then.
    if (!waiters || !covers(room.doc, stateVector)) return;
    for (const waiter of waiters) {
      waiter.answered.add(from);
      if (waiter.answered.size >= waiter.expected) waiter.done();
    }
  }

  /** Saves the room now if it has unsaved changes (used when its last client leaves). */
  async flush(room: YjsRoom): Promise<void> {
    await this.save(room);
  }

  /**
   * Called when the last client of a room has left: saves it now and unloads it after the grace period
   * unless someone connects again. The room is kept while its final save keeps failing.
   */
  async release(room: YjsRoom): Promise<void> {
    await this.save(room);
    if (room.clients.size === 0) {
      this.scheduleEviction(room);
    }
  }

  private scheduleEviction(room: YjsRoom): void {
    const state = this.saves.get(room.boardId);
    if (!state) {
      return;
    }
    if (state.evictionTimer) clearTimeout(state.evictionTimer);
    state.evictionTimer = setTimeout(() => void this.evict(room), this.options.evictAfterMs);
    state.evictionTimer.unref();
  }

  private cancelEviction(boardId: string): void {
    const state = this.saves.get(boardId);
    if (!state) {
      return;
    }
    state.usage += 1;
    if (state.evictionTimer) clearTimeout(state.evictionTimer);
    state.evictionTimer = null;
  }

  private async evict(room: YjsRoom): Promise<void> {
    const state = this.saves.get(room.boardId);
    if (!state || this.rooms.get(room.boardId) !== room) {
      return;
    }
    state.evictionTimer = null;
    const usage = state.usage;
    await this.save(room, { relayed: true });
    if (this.rooms.get(room.boardId) !== room || state.usage !== usage || room.clients.size > 0) {
      return; // someone asked for the room meanwhile, or a reset dropped it
    }
    if (state.dirty || hasUnstoredRelayed(state)) {
      this.scheduleEviction(room); // the final save failed: keep the content and try again later
      return;
    }

    let rebuilt = false;
    state.compaction = this.compact(room, state)
      .then((done) => {
        rebuilt = done;
      })
      .finally(() => {
        state.compaction = null;
      });
    await state.compaction;
    if (state.usage !== usage || room.clients.size > 0) {
      return;
    }
    if (!rebuilt && hasUnstoredRelayed(state)) {
      this.scheduleEviction(room); // more arrived from another instance meanwhile
      return;
    }
    await this.teardown(room, state);
    this.logger.log(`Unloaded idle board ${room.boardId}`);
  }

  /** Removes a room from memory: its timers, its document and its subscriptions. */
  private async teardown(room: YjsRoom, state: SaveState): Promise<void> {
    if (state.timer) clearTimeout(state.timer);
    if (state.evictionTimer) clearTimeout(state.evictionTimer);
    this.rooms.delete(room.boardId);
    this.saves.delete(room.boardId);
    room.awareness.destroy();
    room.doc.destroy();
    await this.relay
      .unsubscribe(room.boardId)
      .catch((error: unknown) =>
        this.logger.warn(`Document unsubscribe failed for board ${room.boardId}: ${String(error)}`),
      );
    await this.presence
      .unsubscribe(room.boardId)
      .catch((error: unknown) =>
        this.logger.warn(`Presence unsubscribe failed for board ${room.boardId}: ${String(error)}`),
      );
  }

  /**
   * Rebuilds a board's document from its live elements when it is large, nobody has it open, and the rebuild is at most half
   * the size (ADR 0026). Called when an idle room is about to be unloaded, so the store gets the small document and the next
   * load starts from it. Never while anybody is connected, on any instance: the presence entries in Valkey say who is.
   * Best effort: whatever goes wrong, the room is unloaded as before and the board is as it was.
   */
  private async compact(room: YjsRoom, state: SaveState): Promise<boolean> {
    const threshold = this.options.compactAboveBytes;
    if (threshold <= 0 || state.dirty) {
      return false;
    }
    try {
      const current = Y.encodeStateAsUpdate(room.doc);
      if (current.byteLength <= threshold) {
        return false;
      }
      const rebuilt = rebuildDocument(room.doc);
      const files = this.filesOf(room);
      if (rebuilt === null || rebuilt.byteLength * 2 > current.byteLength) {
        return false;
      }
      if ((await this.presence.snapshot(room.boardId)).length > 0) {
        return false; // somebody, on another instance, still has the board open
      }
      if (room.clients.size > 0) {
        return false;
      }
      const result = await this.store.save(room.boardId, rebuilt, state.version, 'compaction');
      if (!result.saved) {
        return false; // another instance saved first; the next idle unload tries again
      }
      state.version = result.version;
      this.metrics?.compacted();
      this.metrics?.saved(rebuilt.byteLength);
      this.logger.log(
        `Rebuilt board ${room.boardId}: ${current.byteLength} bytes became ${rebuilt.byteLength}`,
      );
      await this.relay
        .publish(room.boardId, { type: 'reset', data: new Uint8Array() })
        .catch((error: unknown) =>
          this.logger.warn(`Document reset failed for board ${room.boardId}: ${String(error)}`),
        );
      // The backend removes unused files only while the last report is of the stored version (ADR 0039).
      this.queueFileReport(room.boardId, files, result.version);
      return true;
    } catch (error) {
      this.logger.warn(`Rebuilding board ${room.boardId} failed: ${String(error)}`);
      return false;
    }
  }

  async onModuleDestroy(): Promise<void> {
    this.stopping = true;
    await Promise.allSettled(
      [...this.rooms.values()].map((room) => this.save(room, { relayed: true })),
    );
    await this.reportsSent();
    for (const state of this.saves.values()) {
      if (state.timer) clearTimeout(state.timer);
      if (state.evictionTimer) clearTimeout(state.evictionTimer);
    }
  }

  private async load(boardId: string): Promise<YjsRoom> {
    const stored = await this.store.load(boardId);
    const room = this.createRoom(boardId, stored?.state ?? null);
    this.saves.set(boardId, {
      version: stored?.version ?? null,
      dirty: false,
      firstDirtyAt: null,
      timer: null,
      saving: null,
      relayed: 0,
      relayedStored: 0,
      failures: 0,
      evictionTimer: null,
      usage: 0,
      comments: this.commentEvents ? summarizeComments(room.doc) : undefined,
    });
    this.rooms.set(boardId, room);
    this.followRelay(room);
    // Once per load, also without a change: a board that is full, or a copy, gets its first report this way (ADR 0039).
    if (stored) {
      this.queueFileReport(boardId, this.filesOf(room), stored.version);
    }
    return room;
  }

  /**
   * Resolves once the file reports that were queued and the lists of versions they asked for are done, whether they
   * succeeded or not.
   */
  async fileReportsSettled(): Promise<void> {
    await this.reportsSent();
    await Promise.all(this.versionLists.values());
  }

  private async reportsSent(): Promise<void> {
    await Promise.all(this.fileReports.values());
  }

  private filesOf(room: YjsRoom): BoardFiles | null {
    return this.fileReferenceReporter
      ? { used: fileReferences(room.doc), listed: listedFiles(room.doc) }
      : null;
  }

  /**
   * Tells the backend which files the stored document of `version` uses (ADR 0039). Beside the save, which it neither
   * delays nor fails. Sent also when the list is the same as before: the answer names the kept versions whose lists are
   * still unknown, and every save can have added one.
   */
  private queueFileReport(boardId: string, files: BoardFiles | null, version: string): void {
    const reporter = this.fileReferenceReporter;
    if (!reporter || !files) return;
    const send = async () => {
      try {
        const answer = await reporter.report(boardId, Number(version), files.used, files.listed);
        this.removeFileEntries(boardId, answer.removableFileIds);
        this.workOutVersionLists(boardId, answer.snapshotsWithoutFileList);
      } catch (error) {
        this.logger.warn(`Reporting the files of board ${boardId} failed: ${String(error)}`);
      }
    };
    const queued: Promise<void> = (this.fileReports.get(boardId) ?? Promise.resolve())
      .then(send)
      .finally(() => {
        if (this.fileReports.get(boardId) === queued) this.fileReports.delete(boardId);
      });
    this.fileReports.set(boardId, queued);
  }

  /**
   * Removes the entries of the `files` map that the backend wants to delete the files of (ADR 0039), except those a live
   * element uses now. Only in a loaded room: the next load is told again. The removal is saved like an edit, and the
   * report after that save no longer lists the entries, which lets the backend delete the files.
   */
  private removeFileEntries(boardId: string, fileIds: readonly string[]): void {
    const room = this.rooms.get(boardId);
    if (!room || fileIds.length === 0) return;
    const used = new Set(fileReferences(room.doc));
    const entries = room.doc.getMap<unknown>(FILES_KEY);
    const gone = fileIds.filter((id) => entries.has(id) && !used.has(id));
    if (gone.length === 0) return;
    room.doc.transact(() => {
      for (const id of gone) entries.delete(id);
    }, FILE_CLEANUP_ORIGIN);
  }

  /**
   * Starts working out the lists of the named versions, beside the reports, which it does not delay. While one run is
   * under way for the board nothing is added: a later report names what is still unknown.
   */
  private workOutVersionLists(boardId: string, snapshotIds: readonly string[]): void {
    const reporter = this.fileReferenceReporter;
    const source = this.snapshotSource;
    if (!reporter || !source || snapshotIds.length === 0 || this.versionLists.has(boardId)) return;
    const run = async () => {
      // One after the other: a version is a whole document.
      for (const snapshotId of snapshotIds) {
        if (this.stopping) return;
        try {
          const state = await source.read(boardId, snapshotId);
          if (!state) {
            this.logger.warn(
              `The stored document of version ${snapshotId} of board ${boardId} is missing, it refers to no file`,
            );
          }
          await reporter.reportSnapshot(
            boardId,
            snapshotId,
            state ? storedFileReferences(state) : [],
          );
        } catch (error) {
          this.logger.warn(
            `Listing the files of version ${snapshotId} of board ${boardId} failed: ${String(error)}`,
          );
        }
      }
    };
    this.versionLists.set(
      boardId,
      run().finally(() => this.versionLists.delete(boardId)),
    );
  }

  /**
   * Whether `bytes` more of update fit into the board (ADR 0026, `maxDocumentBytes`). The size of the room is an estimate
   * (measured at load and at each save, plus the updates since), and only when the estimate says no is the state encoded
   * to get the real number.
   */
  fits(room: YjsRoom, bytes: number): boolean {
    if (room.sizeBytes + bytes <= this.options.maxDocumentBytes) {
      return true;
    }
    room.sizeBytes = Y.encodeStateAsUpdate(room.doc).byteLength;
    return room.sizeBytes + bytes <= this.options.maxDocumentBytes;
  }

  /** Records an update that was applied to the room, for {@link fits}. */
  grew(room: YjsRoom, bytes: number): void {
    room.sizeBytes += bytes;
  }

  get limits(): { maxUpdateBytes: number; maxDocumentBytes: number } {
    return {
      maxUpdateBytes: this.options.maxUpdateBytes,
      maxDocumentBytes: this.options.maxDocumentBytes,
    };
  }

  /**
   * Starts exchanging document updates with the other instances serving this board. Not awaited: while Valkey
   * is unreachable the room works on its own (and keeps saving to the store), and the hello exchange heals
   * whatever was missed once the relay is back.
   */
  private followRelay(room: YjsRoom): void {
    const hello = () =>
      this.relay
        .publish(room.boardId, { type: 'hello', data: Y.encodeStateVector(room.doc) })
        .catch((error: unknown) =>
          this.logger.warn(`Document hello failed for board ${room.boardId}: ${String(error)}`),
        );
    const following = this.relay.subscribe(room.boardId, {
      onMessage: (message, from) => this.handleRelayMessage(room, message, from),
      onReconnect: () => void hello(),
    });
    const state = this.saves.get(room.boardId);
    if (state) state.following = following;
    void following.then(hello, (error: unknown) => {
      this.logger.warn(`Document subscribe failed for board ${room.boardId}: ${String(error)}`);
      if (state) {
        // The room hears nothing of the others: the next requested save subscribes again and asks them.
        state.following = undefined;
        state.behind = true;
      }
    });
  }

  private handleRelayMessage(room: YjsRoom, message: DocumentMessage, from: string): void {
    if (this.rooms.get(room.boardId) !== room) {
      return; // unloaded meanwhile
    }
    try {
      switch (message.type) {
        case 'update':
          Y.applyUpdate(room.doc, message.data, RELAY_ORIGIN);
          break;
        case 'hello':
          // The peer sends what it has; answer with what it lacks, and ask for what we lack.
          this.publishSafely(room, 'update', Y.encodeStateAsUpdate(room.doc, message.data));
          this.publishSafely(room, 'hello-ack', Y.encodeStateVector(room.doc));
          break;
        case 'hello-ack':
          this.publishSafely(room, 'update', Y.encodeStateAsUpdate(room.doc, message.data));
          this.peerAnswered(room, from, message.data);
          break;
        case 'voting':
          this.sendVotingToClients(room, message.data);
          break;
        case 'restored':
          this.sendRestoredToClients(room, message.data);
          break;
        case 'reset': {
          // Another instance rebuilt the document: an idle copy here is out of date and must not be saved over it.
          const state = this.saves.get(room.boardId);
          const busy = state?.saving && !state.savingRelayedOnly;
          if (state && room.clients.size === 0 && !state.dirty && !busy) {
            void this.teardown(room, state);
          }
          break;
        }
      }
    } catch (error) {
      this.logger.warn(
        `Document message for board ${room.boardId} could not be applied: ${String(error)}`,
      );
    }
  }

  /**
   * Tells every client of the board, viewers included, that its voting changed (ADR 0029): the clients of this instance
   * at once and, through the relay, those of the other instances. `json` is the broadcast, already validated.
   */
  async announceVoting(boardId: string, json: string): Promise<void> {
    const data = new TextEncoder().encode(json);
    const room = this.rooms.get(boardId);
    if (room) {
      this.sendVotingToClients(room, data);
    }
    await this.relay.publish(boardId, { type: 'voting', data });
  }

  /**
   * Restores a version onto the board (ADR 0032): loads the board when nobody has it open, merges the version forward as one
   * update (clients on every instance see it like any edit), stores the result and tells the clients who did it. `json`
   * is the validated announcement. Resolves with what changed.
   */
  async restoreSnapshot(
    boardId: string,
    snapshotState: Uint8Array,
    json: string,
  ): Promise<RestoreResult> {
    const room = await this.getOrLoad(boardId);
    try {
      const result = restoreSnapshot(room.doc, snapshotState, RESTORE_ORIGIN);
      // Stored before the person is told, and a board nobody has open goes to the store now.
      await this.save(room);
      const data = new TextEncoder().encode(json);
      this.sendRestoredToClients(room, data);
      await this.relay.publish(boardId, { type: 'restored', data });
      return result;
    } finally {
      if (room.clients.size === 0) this.scheduleEviction(room);
    }
  }

  /**
   * Writes elements of the public API into the board (#961), by the path of a restore (ADR 0032): loads the board when nobody
   * has it open, checks the write against the limits a client has (ADR 0026: the elements, the size of the update and of the
   * board), merges it as one update that clients on every instance see like an edit, and stores the board before it answers.
   * Rejects with {@link ElementsRejectedError} and changes nothing when the write is not valid or over a limit. An `agenda` (of
   * a template, #1386) is part of the same update. `stored` is false when the board could not be stored: the change is live
   * then and the save is tried again.
   */
  async writeElements(
    boardId: string,
    mode: WriteMode,
    elements: unknown,
    agenda: unknown = [],
  ): Promise<WriteElementsResult & { stored: boolean }> {
    const room = await this.getOrLoad(boardId);
    try {
      const plan = planElementsWrite(room.doc, mode, elements);
      const items = planAgenda(agenda);
      if (plan.writes.size === 0 && items.length === 0) return { ...plan.result, stored: true };
      const update = encodeWrites(room.doc, plan.writes, items);
      if (update.byteLength > this.options.maxUpdateBytes) {
        throw new ElementsRejectedError(
          `The change is larger than ${this.options.maxUpdateBytes} bytes.`,
          'limit',
        );
      }
      if (!this.fits(room, update.byteLength)) {
        throw new ElementsRejectedError(
          `The board would be larger than ${this.options.maxDocumentBytes} bytes.`,
          'limit',
        );
      }
      Y.applyUpdate(room.doc, update, ELEMENTS_WRITE_ORIGIN);
      this.grew(room, update.byteLength);
      return { ...plan.result, stored: await this.save(room) };
    } finally {
      if (room.clients.size === 0) this.scheduleEviction(room);
    }
  }

  /** Tells every client of the board, viewers included, when it changes whether the save keeps failing (#1091). */
  private setSaveFailing(room: YjsRoom, failing: boolean): void {
    if (room.saveFailing === failing) return;
    room.saveFailing = failing;
    const message = saveStateMessage(failing);
    for (const client of room.clients) {
      try {
        this.sender.send(client, message);
      } catch (error) {
        // A client that cannot be told changes nothing about the save.
        this.logger.warn(`Save state of board ${room.boardId} could not be sent: ${String(error)}`);
      }
    }
  }

  private sendRestoredToClients(room: YjsRoom, data: Uint8Array): void {
    const encoder = encoding.createEncoder();
    encoding.writeVarUint(encoder, MESSAGE_RESTORED);
    encoding.writeVarString(encoder, new TextDecoder().decode(data));
    const message = encoding.toUint8Array(encoder);
    for (const client of room.clients) {
      this.sender.send(client, message);
    }
  }

  private sendVotingToClients(room: YjsRoom, data: Uint8Array): void {
    const message = encodeVotingMessage(new TextDecoder().decode(data));
    for (const client of room.clients) {
      this.sender.send(client, message);
    }
  }

  private publishSafely(room: YjsRoom, type: DocumentMessage['type'], data: Uint8Array): void {
    this.relay
      .publish(room.boardId, { type, data })
      .catch((error: unknown) =>
        this.logger.warn(`Document ${type} failed for board ${room.boardId}: ${String(error)}`),
      );
  }

  private createRoom(boardId: string, storedState: Uint8Array | null): YjsRoom {
    const doc = new Y.Doc();
    if (storedState) {
      Y.applyUpdate(doc, storedState, STORE_ORIGIN);
    }
    const awareness = new awarenessProtocol.Awareness(doc);
    const room: YjsRoom = {
      boardId,
      doc,
      awareness,
      clients: new Set(),
      awarenessIdsBySocket: new Map(),
      memberBySocket: new Map(),
      sizeBytes: storedState?.byteLength ?? 0,
      saveFailing: false,
    };

    doc.on('update', (update: Uint8Array, origin: unknown) => {
      if (origin === RELAY_ORIGIN) {
        const state = this.saves.get(boardId);
        if (state) state.relayed += 1;
      }
      if (origin !== STORE_ORIGIN && origin !== RELAY_ORIGIN) {
        this.markDirty(room);
        this.relay
          .publish(boardId, { type: 'update', data: update })
          .catch((error: unknown) =>
            this.logger.warn(`Document publish failed for board ${boardId}: ${String(error)}`),
          );
      }
      const encoder = encoding.createEncoder();
      encoding.writeVarUint(encoder, MESSAGE_SYNC);
      syncProtocol.writeUpdate(encoder, update);
      const message = encoding.toUint8Array(encoder);

      for (const client of room.clients) {
        if (client !== origin) {
          this.sender.send(client, message);
        }
      }
    });

    // Persists every local awareness change to Redis (keyed by board + client
    // id) so a client joining any instance — including one seeing this board
    // for the first time — can be caught up with a snapshot. Fires both for
    // locally-received client updates and for this instance's own removals.
    awareness.on(
      'update',
      (
        { added, updated, removed }: { added: number[]; updated: number[]; removed: number[] },
        origin: unknown,
      ) => {
        // Remember which socket owns which awareness client id (an update applied for a socket has it as origin).
        const socket = [...room.clients].find((client) => client === origin);
        if (socket) {
          const owned = room.awarenessIdsBySocket.get(socket) ?? new Set<number>();
          for (const clientId of [...added, ...updated]) owned.add(clientId);
          for (const clientId of removed) owned.delete(clientId);
          room.awarenessIdsBySocket.set(socket, owned);
        }
        for (const clientId of [...added, ...updated]) {
          this.presence
            .recordState(
              boardId,
              clientId,
              awarenessProtocol.encodeAwarenessUpdate(awareness, [clientId]),
            )
            .catch((error: unknown) =>
              this.logger.warn(
                `Presence recordState failed for board ${boardId} client ${clientId}: ${String(error)}`,
              ),
            );
        }
        for (const clientId of removed) {
          this.presence
            .removeState(boardId, clientId)
            .catch((error: unknown) =>
              this.logger.warn(
                `Presence removeState failed for board ${boardId} client ${clientId}: ${String(error)}`,
              ),
            );
        }
      },
    );

    return room;
  }

  private markDirty(room: YjsRoom): void {
    const state = this.saves.get(room.boardId);
    if (!state) {
      return;
    }
    const now = Date.now();
    state.dirty = true;
    state.connection = currentConnection() ?? state.connection;
    state.firstDirtyAt ??= now;
    const delay = Math.max(
      0,
      Math.min(this.options.saveDebounceMs, state.firstDirtyAt + this.options.saveMaxWaitMs - now),
    );
    this.schedule(room, state, delay);
  }

  private schedule(room: YjsRoom, state: SaveState, delay: number): void {
    if (state.timer) clearTimeout(state.timer);
    state.timer = setTimeout(() => void this.save(room), delay);
    state.timer.unref();
  }

  /**
   * Saves the room's state if it changed since the last save; waits for a save already running first. With `relayed`,
   * also when only updates from another instance came in since and the store lacks some of them.
   */
  private async save(room: YjsRoom, { relayed = false } = {}): Promise<boolean> {
    const state = this.saves.get(room.boardId);
    if (!state) {
      return true;
    }
    while (state.saving) {
      await state.saving;
    }
    const relayedOnly = !state.dirty;
    if (relayedOnly && !(relayed && hasUnstoredRelayed(state))) {
      // A save we waited for may have given up: the state is then neither dirty nor stored.
      return !state.lost;
    }

    if (state.timer) clearTimeout(state.timer);
    state.timer = null;
    state.dirty = false;
    state.firstDirtyAt = null;
    // A save runs from a timer, outside any connection: it takes the context of the connection that made the change.
    const write = () => this.writeToStore(room, state, relayedOnly);
    const connection = relayedOnly ? undefined : state.connection;
    state.savingRelayedOnly = relayedOnly;
    const saving = (connection ? runInConnection(connection, write) : write()).finally(
      () => (state.saving = null),
    );
    state.saving = saving;
    return await saving;
  }

  /** True when the state is stored, false when the attempt failed (a retry is scheduled, or the room was given up). */
  private async writeToStore(
    room: YjsRoom,
    state: SaveState,
    relayedOnly: boolean,
  ): Promise<boolean> {
    const endTimer = this.metrics?.startSave();
    try {
      if (relayedOnly) {
        // Another instance has probably stored these updates already: compare before writing.
        const stored = await this.store.load(room.boardId);
        if (this.rooms.get(room.boardId) !== room) return true; // a reset dropped this copy
        if (stored && !this.lacksAfterTakingIn(room, state, stored)) return true;
      }
      for (;;) {
        const relayed = state.relayed;
        const encoded = Y.encodeStateAsUpdate(room.doc);
        // Read with the state that is saved: the room may change while the save is under way.
        const files = this.filesOf(room);
        const result = await this.store.save(room.boardId, encoded, state.version);
        if (result.saved) {
          endTimer?.();
          this.metrics?.saved(encoded.byteLength);
          room.sizeBytes = encoded.byteLength;
          state.version = result.version;
          state.relayedStored = relayed;
          state.failures = 0;
          state.lost = false;
          this.setSaveFailing(room, false);
          this.queueFileReport(room.boardId, files, result.version);
          await this.reportComments(room, state);
          return true;
        }
        if (relayedOnly) {
          if (!this.lacksAfterTakingIn(room, state, result.current)) return true;
          continue;
        }
        // Another instance saved first. Yjs merges are lossless: take its state in, then save the union.
        // Its comment changes are its own to report (it saved them), so they are the baseline of this save's.
        if (state.comments) {
          const theirs = new Y.Doc();
          Y.applyUpdate(theirs, result.current.state);
          state.comments = summarizeComments(theirs);
          theirs.destroy();
        }
        Y.applyUpdate(room.doc, result.current.state, STORE_ORIGIN);
        state.version = result.current.version;
      }
    } catch (error) {
      endTimer?.();
      state.failures += 1;
      this.metrics?.failed();
      if (error instanceof DocumentRejectedError) {
        // The board is gone (deleted) or its state is refused: asking again changes nothing.
        this.logger.error(
          `Saving board ${room.boardId} was refused (${error.status}), giving up: ${error.message}`,
        );
        this.giveUp(room, state, 'The board no longer exists or cannot be stored');
        return false;
      }
      if (room.clients.size === 0 && state.failures >= this.options.maxFailuresWithoutClients) {
        // Nobody has the board open and the store has been failing for a long time: stop holding it in memory for ever.
        this.logger.error(
          `Saving board ${room.boardId} failed ${state.failures} times and nobody is connected, dropping its unsaved state: ${String(error)}`,
        );
        this.giveUp(room, state, 'The board could not be stored');
        return false;
      }
      if (relayedOnly) {
        // Not unsaved work of this instance: no retry timer. The next requested save or unload tries again.
        this.logger.error(
          `Saving board ${room.boardId} failed (attempt ${state.failures}): ${String(error)}`,
        );
        return false;
      }
      state.dirty = true;
      const delay = Math.min(
        this.options.retryBaseMs * 2 ** (state.failures - 1),
        this.options.retryMaxMs,
      );
      this.logger.error(
        `Saving board ${room.boardId} failed (attempt ${state.failures}), retrying in ${delay} ms: ${String(error)}`,
      );
      this.schedule(room, state, delay);
      // Only here: a failed attempt that is retried is followed by the success that takes this back.
      if (state.failures >= FAILURES_BEFORE_CLIENTS_ARE_TOLD) this.setSaveFailing(room, true);
      return false;
    }
  }

  /**
   * For a save that is due only to relayed updates: compares the room with the stored document and returns whether there
   * is something to write. A document of the same generation is taken into the room, which then builds on its version.
   * Nothing is written when the store has everything, when the stored document is of another generation (it was rebuilt:
   * this copy is out of date), or when a reset dropped the room meanwhile.
   */
  private lacksAfterTakingIn(room: YjsRoom, state: SaveState, stored: StoredDocument): boolean {
    if (this.rooms.get(room.boardId) !== room) return false;
    const theirs = new Y.Doc();
    try {
      Y.applyUpdate(theirs, stored.state);
      let lacks = false;
      if (readGeneration(theirs) === readGeneration(room.doc)) {
        if (state.comments) state.comments = summarizeComments(theirs);
        // Yjs reports an update only when it changes something.
        theirs.on('update', () => (lacks = true));
        Y.applyUpdate(theirs, Y.encodeStateAsUpdate(room.doc));
        Y.applyUpdate(room.doc, stored.state, STORE_ORIGIN);
        state.version = stored.version;
      }
      if (!lacks) {
        state.relayedStored = state.relayed;
        state.failures = 0;
        state.lost = false;
        this.setSaveFailing(room, false);
      }
      return lacks;
    } finally {
      theirs.destroy();
    }
  }

  /**
   * Webhooks about comments (#963): the backend cannot decode the document, so after a save this compares the comments with those
   * of the previous one and reports the changes. A failed report is not a failed save: the baseline stays, so the next save reports
   * the same changes again (unless the backend refused them for good, then they are dropped). A report is sent in chunks of at most 500 events. Changes that reach this instance from another one (relay) are reported by both when both save.
   */
  private async reportComments(room: YjsRoom, state: SaveState): Promise<void> {
    if (!this.commentEvents || !state.comments) return;
    try {
      const current = summarizeComments(room.doc);
      const events = diffComments(state.comments, current, Date.now());
      for (let i = 0; i < events.length; i += MAX_EVENTS_PER_REPORT) {
        await this.commentEvents.report(room.boardId, events.slice(i, i + MAX_EVENTS_PER_REPORT));
      }
      state.comments = current;
    } catch (error) {
      // A refusal is permanent: keeping the baseline would block every later report of the board.
      if (error instanceof CommentEventsRejectedError) state.comments = summarizeComments(room.doc);
      this.logger.warn(
        `Reporting comment changes of board ${room.boardId} failed: ${String(error)}`,
      );
    }
  }

  /**
   * Stops saving a room for good: the unsaved state is not kept, the connected clients are closed (their reconnect asks
   * the BFF for a token and is told what is true), and the room is unloaded once the last one is gone.
   */
  private giveUp(room: YjsRoom, state: SaveState, reason: string): void {
    // The clients are closed, so they are sent nothing: they take the failing state back themselves.
    room.saveFailing = false;
    state.lost = true;
    state.dirty = false;
    state.relayedStored = state.relayed;
    state.firstDirtyAt = null;
    if (state.timer) clearTimeout(state.timer);
    state.timer = null;
    for (const client of room.clients) {
      client.close(WS_CLOSE_FORBIDDEN, reason);
    }
    if (room.clients.size === 0) {
      this.scheduleEviction(room);
    }
  }
}
