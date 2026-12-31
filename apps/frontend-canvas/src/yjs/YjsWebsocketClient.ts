import * as decoding from 'lib0/decoding';
import * as encoding from 'lib0/encoding';
import * as awarenessProtocol from 'y-protocols/awareness';
import * as syncProtocol from 'y-protocols/sync';
import * as Y from 'yjs';
import {
  CLIENT_PROTOCOL,
  MESSAGE_AWARENESS,
  MESSAGE_BOARD_FULL,
  MESSAGE_HEARTBEAT,
  MESSAGE_RESTORED,
  MESSAGE_ROLE,
  MESSAGE_SAVE_STATE,
  MESSAGE_SYNC,
  MESSAGE_VOTING,
} from './protocol.js';
import { SilenceWatch } from './silence-watch.js';

/** The longest wait between attempts to connect (a token that could not be got, a socket that failed). */
const MAX_BACKOFF_MS = 30_000;

/** The URL with `name` as a query parameter, replacing one that is there. */
function withParam(url: string, name: string, value: string): string {
  try {
    const result = new URL(url);
    result.searchParams.set(name, value);
    return result.toString();
  } catch {
    return `${url}${url.includes('?') ? '&' : '?'}${name}=${encodeURIComponent(value)}`;
  }
}

/** The code the gateway closes a socket with when it cannot load the board (apps/realtime). */
const SERVER_ERROR_CLOSE_CODE = 1011;
/** The gateway refused a message that was too big: an update over the size of one update (ADR 0026). */
const MESSAGE_TOO_BIG_CLOSE_CODE = 1009;
/** The document was rebuilt while this client was away (`WS_CLOSE_STALE_COPY` of @elysion/shared-types, ADR 0026). */
const STALE_COPY_CLOSE_CODE = 4409;
/** This canvas speaks a protocol the service no longer accepts (`WS_CLOSE_CLIENT_TOO_OLD` of @elysion/shared-types, ADR 0037). */
const CLIENT_TOO_OLD_CLOSE_CODE = 4410;

/** The key of the document's generation: `meta.generation` (apps/realtime `generation.ts`). */
const META_MAP_KEY = 'meta';
const GENERATION_KEY = 'generation';

/** What a person may do on a board, as the realtime service names it. */
export type BoardRole = 'owner' | 'editor' | 'viewer';

/** The role of a `role` message's payload, or `undefined` when it names none that is known. */
function roleOf(payload: unknown): BoardRole | undefined {
  const role = (payload as { role?: unknown } | null | undefined)?.role;
  return role === 'owner' || role === 'editor' || role === 'viewer' ? role : undefined;
}

/** What a `save state` message's payload says, or `undefined` when it does not say it. */
function failingOf(payload: unknown): boolean | undefined {
  const failing = (payload as { failing?: unknown } | null | undefined)?.failing;
  return typeof failing === 'boolean' ? failing : undefined;
}

/** The interval of a `heartbeat` message's payload, or `undefined` when it names none that can be waited for. */
function intervalOf(payload: unknown): number | undefined {
  const intervalMs = (payload as { intervalMs?: unknown } | null | undefined)?.intervalMs;
  return typeof intervalMs === 'number' && Number.isFinite(intervalMs) && intervalMs > 0
    ? intervalMs
    : undefined;
}

/**
 * The JSON of a `voting` message, or `undefined` when it is not JSON. A length-prefixed string is what the realtime
 * service writes; a payload without a prefix (the rest of the message) is accepted as well.
 */
function readVotingPayload(decoder: decoding.Decoder): unknown {
  const start = decoder.pos;
  const parse = (text: string): unknown => {
    try {
      return JSON.parse(text);
    } catch {
      return undefined;
    }
  };
  try {
    const bytes = decoding.readVarUint8Array(decoder);
    if (decoder.pos === decoder.arr.length) return parse(new TextDecoder().decode(bytes));
  } catch {
    // Not length-prefixed.
  }
  decoder.pos = start;
  return parse(new TextDecoder().decode(decoder.arr.subarray(start)));
}

export type YjsConnectionStatus = 'connecting' | 'connected' | 'disconnected';

export interface YjsWebsocketClientOptions {
  /**
   * The delay after the first failed attempt. It doubles with every further one in a row, at most 30 s, and each wait
   * is a random part between half of it and all of it, so that the tabs of an outage do not come back together.
   * A connection that synced starts over.
   * @default 1000
   */
  reconnectDelayMs?: number;
  onStatusChange?: (status: YjsConnectionStatus) => void;
  /**
   * The connection failed: the socket could not be opened or broke, or the server closed it because it
   * could not serve the board (close code 1011). Called once per outage, not on every retry, and again
   * only after the connection was up in between. The client keeps retrying on its own.
   */
  onError?: (error: Error) => void;
  /**
   * Asked before every connection attempt, the first and each reconnect, for the token to put on the URL as
   * `?token=` (the board-scoped WS token, which lives for about a minute, so one fetched once would be useless
   * at the next reconnect). It resolves with the token; `undefined` when no token is needed (a gateway without
   * authentication); `null` when the host does not want a connection (it has shown why, e.g. no access any
   * more): the client then stays disconnected and does not retry. A rejection is a failure to get a token
   * (the network, the BFF): it is reported once per outage and retried with a growing delay, like a failed socket.
   */
  tokenProvider?: () => Promise<string | null | undefined>;
  /**
   * The server's state of the board has arrived (sync step 2 after a connect): from here on what the document holds is
   * what the board holds, so a host may write what it has that the board lacks. Called after every (re)connect.
   */
  onSynced?: () => void;
  /** The realtime service announced a change of the board's voting (message type 5): the parsed JSON payload (ADR 0029). */
  onVoting?: (payload: unknown) => void;
  /** A person restored a version of the board (message type 6, ADR 0032): the parsed JSON `{ by, at, snapshotId }`. */
  onRestored?: (payload: unknown) => void;
  /**
   * The realtime service said what this person's role is (message type 7, #1076): after every (re)connect and when it
   * changes. A message that cannot be read, or names an unknown role, is ignored.
   */
  onRole?: (role: BoardRole) => void;
  /**
   * The realtime service said that the save of the board keeps failing, or works again (message type 8, #1091). A message
   * that cannot be read is ignored. A new connection is told only while it is failing.
   */
  onSaveState?: (failing: boolean) => void;
  /**
   * The document was rebuilt while this client was away (close code 4409, ADR 0026): this client's `Y.Doc` must not be
   * merged into the new one. The client does not reconnect; the host throws the document away, makes a new client and
   * writes what its scene holds into the new document.
   */
  onStaleCopy?: () => void;
  /**
   * This canvas is too old for the service (close code 4410, ADR 0037): only a reload of the page helps. The client does
   * not reconnect. The document stays valid and so does what is kept of it on the device; called after
   * `onStatusChange('disconnected')`.
   */
  onOutdated?: () => void;
  /** The server refused an update because the board is full (message type 4). */
  onBoardFull?: () => void;
  /** The server closed the connection because an update was larger than one update may be (1009). */
  onUpdateTooLarge?: () => void;
  /**
   * Overrides the WebSocket constructor used to connect — the global
   * `WebSocket` by default. Mainly for tests: Node's native `WebSocket`
   * (undici) has a `dispatchEvent`/realm mismatch with jsdom's swapped-in
   * `Event`/`EventTarget` globals that throws on close; injecting `ws`'s
   * WebSocket class avoids it.
   */
  WebSocketImpl?: typeof WebSocket;
}

/**
 * Speaks the same sync sub-protocol as apps/realtime's YjsGateway over a
 * plain WebSocket. Not y-websocket's WebsocketProvider: that client always
 * appends its room name as a URL path segment, which the gateway can't
 * route (WsAdapter matches ws upgrades to a gateway by exact pathname, no
 * wildcard support) — the board id here must already be part of `url`
 * (typically as a `?board=` query param, matching the gateway).
 *
 * Presence/awareness (message type 1) rides on the same socket: `awareness` is the
 * y-protocols `Awareness` of the doc. Callers set their local state on it and read the
 * others' from it; this class sends changes, applies what the server sends (including the
 * snapshot of who is already in the room, pushed on connect), clears the others' states
 * when the connection drops (they are unknown until it is back), and announces the local
 * state again after a reconnect.
 *
 * A connection can be gone without a `close` event for a long time. Once the server has sent a heartbeat (message type 9),
 * {@link SilenceWatch} says when nothing came for too long, and the connection counts as dropped (#1204).
 *
 * Attempts that keep failing are spaced out (see `reconnectDelayMs`). The browser's `online` event and a tab that
 * becomes visible do not wait for that: they start the next attempt at once, or, when one is under way, let the
 * one after it follow at once.
 */
export class YjsWebsocketClient {
  readonly doc: Y.Doc;
  /** Who is on the board: the local state is set on it, the others' arrive through the socket. */
  readonly awareness: awarenessProtocol.Awareness;

  #url: string;
  /** The current connection; a socket that is not in here any more is abandoned, and its events change nothing. */
  #socket: WebSocket | null = null;
  #silenceWatch = new SilenceWatch(() => this.#handleSilence());
  #reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  #reconnectDelayMs: number;
  #destroyed = false;
  #onStatusChange?: (status: YjsConnectionStatus) => void;
  #onError?: (error: Error) => void;
  #failureReported = false;
  #tokenProvider?: () => Promise<string | null | undefined>;
  /** Attempts in a row that did not get to a synced connection: the delay grows with it. */
  #failures = 0;
  /** An attempt is under way: from asking for the token until the socket has synced or closed. */
  #attempting = false;
  /** The network may be back since the attempt under way started: if it fails, the next one does not wait. */
  #retryAtOnce = false;
  #WebSocketImpl: typeof WebSocket;
  #options: YjsWebsocketClientOptions;
  /** The generation of the document this copy comes from (`''`: it had none): sent on every reconnect, so a rebuilt document is noticed. */
  #generation: string | undefined;
  #upToDate = false;

  constructor(url: string, doc: Y.Doc = new Y.Doc(), options: YjsWebsocketClientOptions = {}) {
    this.#url = url;
    this.#options = options;
    this.doc = doc;
    this.#reconnectDelayMs = options.reconnectDelayMs ?? 1000;
    this.#onStatusChange = options.onStatusChange;
    this.#onError = options.onError;
    this.#tokenProvider = options.tokenProvider;
    this.#WebSocketImpl = options.WebSocketImpl ?? WebSocket;

    this.awareness = new awarenessProtocol.Awareness(doc);

    this.doc.on('update', this.#handleLocalUpdate);
    this.awareness.on('update', this.#handleAwarenessUpdate);
    window.addEventListener('online', this.#handleNetworkBack);
    document.addEventListener('visibilitychange', this.#handleVisibilityChange);
    this.#connect();
  }

  /** The generation of the document this copy comes from (`''`: it has none), known once the server's state has arrived. */
  get generation(): string | undefined {
    return this.#generation;
  }

  /** Whether the connection is open and the server's state has arrived on it: false during an outage and until the next sync. */
  get isSynced(): boolean {
    return this.#upToDate && this.#socket?.readyState === this.#WebSocketImpl.OPEN;
  }

  destroy(): void {
    this.#destroyed = true;
    if (this.#reconnectTimer !== null) {
      clearTimeout(this.#reconnectTimer);
    }
    window.removeEventListener('online', this.#handleNetworkBack);
    document.removeEventListener('visibilitychange', this.#handleVisibilityChange);
    this.doc.off('update', this.#handleLocalUpdate);
    // Tell the others we are gone, as long as the socket is still open (the server also drops our
    // state when the socket closes).
    this.awareness.off('update', this.#handleAwarenessUpdate);
    awarenessProtocol.removeAwarenessStates(this.awareness, [this.doc.clientID], 'destroy');
    this.#sendAwareness([this.doc.clientID]);
    this.awareness.destroy();
    this.#abandonSocket();
  }

  #connect(): void {
    if (this.#destroyed) {
      return;
    }

    this.#attempting = true;
    this.#retryAtOnce = false;
    this.#onStatusChange?.('connecting');
    void this.#open();
  }

  /** Gets a token if there is a provider, then opens the socket with it. */
  async #open(): Promise<void> {
    let token: string | null | undefined;
    if (this.#tokenProvider) {
      try {
        token = await this.#tokenProvider();
      } catch {
        if (this.#destroyed) {
          return;
        }
        this.#reportFailure('Could not get a token for the board.');
        this.#onStatusChange?.('disconnected');
        // The BFF may be down or the user may have lost access.
        this.#scheduleReconnect();
        return;
      }
    }
    if (this.#destroyed) {
      return;
    }
    if (token === null) {
      this.#attempting = false;
      this.#onStatusChange?.('disconnected'); // the host does not want a connection; it said why
      return;
    }
    let target = withParam(this.#url, 'protocol', String(CLIENT_PROTOCOL));
    if (token !== undefined) {
      target = withParam(target, 'token', token);
    }
    if (this.#generation !== undefined) {
      target = withParam(target, 'generation', this.#generation);
    }
    this.#openSocket(target);
  }

  #openSocket(url: string): void {
    const socket = new this.#WebSocketImpl(url);
    socket.binaryType = 'arraybuffer';
    this.#socket = socket;

    socket.addEventListener('open', () => {
      if (this.#socket !== socket) return;
      this.#failureReported = false;
      this.#onStatusChange?.('connected');
      // The server sends its own sync-step-1 on connect too (see
      // YjsGateway), but that only tells it what WE'RE missing. Send ours
      // so it can compute and send back what IT has that we don't — without
      // this, a client joining a room with existing history never
      // receives it.
      const encoder = encoding.createEncoder();
      encoding.writeVarUint(encoder, MESSAGE_SYNC);
      syncProtocol.writeSyncStep1(encoder, this.doc);
      this.#send(encoding.toUint8Array(encoder));
      this.#announceAgain();
    });
    socket.addEventListener('message', (event) => {
      if (this.#socket !== socket) return;
      this.#silenceWatch.heard();
      this.#handleMessage(new Uint8Array(event.data as ArrayBuffer));
    });
    socket.addEventListener('close', (event) => {
      if (this.#socket !== socket) return;
      this.#abandonSocket();
      if (event.code === SERVER_ERROR_CLOSE_CODE) {
        this.#reportFailure('The server could not serve the board.');
      }
      if (event.code === MESSAGE_TOO_BIG_CLOSE_CODE) {
        this.#options.onUpdateTooLarge?.();
      }
      if (event.code === STALE_COPY_CLOSE_CODE) {
        this.#attempting = false;
        // Not a failure and no reconnect: this copy is out of date. The host replaces the document.
        this.#onStatusChange?.('disconnected');
        this.#options.onStaleCopy?.();
        return;
      }
      if (event.code === CLIENT_TOO_OLD_CLOSE_CODE) {
        this.#attempting = false;
        // No reconnect: the service would refuse this canvas again. What was drawn is kept as in an outage.
        this.#reportDrop();
        this.#options.onOutdated?.();
        return;
      }
      this.#handleDrop();
    });
    socket.addEventListener('error', () => {
      if (this.#socket !== socket) return;
      this.#reportFailure('The connection to the board server failed.');
      socket.close();
    });
  }

  /** Ends what belongs to the current connection. Closing a socket that is closed already does nothing. */
  #abandonSocket(): void {
    const socket = this.#socket;
    this.#socket = null;
    this.#upToDate = false;
    this.#silenceWatch.stop();
    socket?.close();
  }

  /** The server is silent: the browser raises `close` for a dead connection only after its own, long timeout. */
  #handleSilence(): void {
    this.#abandonSocket();
    this.#handleDrop();
  }

  /** The connection is gone, whoever noticed it: the next attempt follows. */
  #handleDrop(): void {
    this.#reportDrop();
    this.#scheduleReconnect();
  }

  #reportDrop(): void {
    // Whoever was on the board is unknown until we are connected again.
    const others = [...this.awareness.getStates().keys()].filter((id) => id !== this.doc.clientID);
    awarenessProtocol.removeAwarenessStates(this.awareness, others, this);
    this.#onStatusChange?.('disconnected');
  }

  #reportFailure(message: string): void {
    if (this.#failureReported || this.#destroyed) {
      return;
    }
    this.#failureReported = true;
    this.#onError?.(new Error(message));
  }

  /**
   * The server dropped our presence when the old connection closed, and removing a state raises its
   * clock for us by one: an announcement with our old clock would be ignored until our next heartbeat
   * (up to 30 s later). Setting the state twice raises our clock past the server's, and each setting is
   * sent by the update handler.
   */
  #announceAgain(): void {
    const state = this.awareness.getLocalState();
    if (state === null) {
      return;
    }
    this.awareness.setLocalState(state);
    this.awareness.setLocalState(state);
  }

  #scheduleReconnect(): void {
    this.#attempting = false;
    if (this.#destroyed || this.#reconnectTimer !== null) {
      return;
    }
    this.#failures += 1;
    const limit = Math.min(this.#reconnectDelayMs * 2 ** (this.#failures - 1), MAX_BACKOFF_MS);
    const delayMs = this.#retryAtOnce ? 0 : limit / 2 + (Math.random() * limit) / 2;
    this.#reconnectTimer = setTimeout(() => {
      this.#reconnectTimer = null;
      this.#connect();
    }, delayMs);
  }

  #handleVisibilityChange = (): void => {
    if (document.visibilityState === 'visible') {
      this.#handleNetworkBack();
    }
  };

  /**
   * A waiting attempt starts now. There is none to start while connected, after `null` from the token provider or
   * after a close that ends the attempts (a stale copy, a canvas that is too old): those stay as they are.
   */
  #handleNetworkBack = (): void => {
    if (this.#reconnectTimer !== null) {
      clearTimeout(this.#reconnectTimer);
      this.#reconnectTimer = null;
      this.#connect();
    } else if (this.#attempting) {
      this.#retryAtOnce = true;
    }
  };

  #handleMessage(message: Uint8Array): void {
    const decoder = decoding.createDecoder(message);
    const messageType = decoding.readVarUint(decoder);

    if (messageType === MESSAGE_AWARENESS) {
      awarenessProtocol.applyAwarenessUpdate(
        this.awareness,
        decoding.readVarUint8Array(decoder),
        this,
      );
      return;
    }
    if (messageType === MESSAGE_VOTING) {
      const payload = readVotingPayload(decoder);
      if (payload !== undefined) this.#options.onVoting?.(payload);
      return;
    }
    if (messageType === MESSAGE_RESTORED) {
      const payload = readVotingPayload(decoder);
      if (payload !== undefined) this.#options.onRestored?.(payload);
      return;
    }
    if (messageType === MESSAGE_ROLE) {
      const role = roleOf(readVotingPayload(decoder));
      if (role) this.#options.onRole?.(role);
      return;
    }
    if (messageType === MESSAGE_SAVE_STATE) {
      const failing = failingOf(readVotingPayload(decoder));
      if (failing !== undefined) this.#options.onSaveState?.(failing);
      return;
    }
    if (messageType === MESSAGE_HEARTBEAT) {
      const intervalMs = intervalOf(readVotingPayload(decoder));
      if (intervalMs !== undefined) this.#silenceWatch.expectEvery(intervalMs);
      return;
    }
    if (messageType === MESSAGE_BOARD_FULL) {
      this.#options.onBoardFull?.();
      return;
    }
    if (messageType !== MESSAGE_SYNC) {
      return;
    }

    const isStep2 = decoding.peekVarUint(decoder) === syncProtocol.messageYjsSyncStep2;
    const encoder = encoding.createEncoder();
    encoding.writeVarUint(encoder, MESSAGE_SYNC);
    syncProtocol.readSyncMessage(decoder, encoder, this.doc, this);
    if (encoding.length(encoder) > 1) {
      this.#send(encoding.toUint8Array(encoder));
    }
    if (isStep2) {
      this.#synced();
    }
  }

  /** The server's state has arrived: remember which generation of the document this is, and tell the host. */
  #synced(): void {
    if (this.#generation === undefined) {
      const value = this.doc.getMap<unknown>(META_MAP_KEY).get(GENERATION_KEY);
      this.#generation = typeof value === 'string' ? value : '';
    }
    this.#upToDate = true;
    this.#failures = 0;
    this.#attempting = false;
    this.#retryAtOnce = false;
    this.#options.onSynced?.();
  }

  #handleLocalUpdate = (update: Uint8Array, origin: unknown): void => {
    if (origin === this) {
      return; // an update we just applied FROM the server — don't echo it back
    }
    const encoder = encoding.createEncoder();
    encoding.writeVarUint(encoder, MESSAGE_SYNC);
    syncProtocol.writeUpdate(encoder, update);
    this.#send(encoding.toUint8Array(encoder));
  };

  /** Local changes go out; what was applied from the server (origin `this`) does not come back. */
  #handleAwarenessUpdate = (
    { added, updated, removed }: { added: number[]; updated: number[]; removed: number[] },
    origin: unknown,
  ): void => {
    if (origin === this) {
      return;
    }
    this.#sendAwareness([...added, ...updated, ...removed]);
  };

  #sendAwareness(clientIds: number[]): void {
    if (clientIds.length === 0) {
      return;
    }
    const encoder = encoding.createEncoder();
    encoding.writeVarUint(encoder, MESSAGE_AWARENESS);
    encoding.writeVarUint8Array(
      encoder,
      awarenessProtocol.encodeAwarenessUpdate(this.awareness, clientIds),
    );
    this.#send(encoding.toUint8Array(encoder));
  }

  #send(message: Uint8Array): void {
    if (this.#socket?.readyState === this.#WebSocketImpl.OPEN) {
      this.#socket.send(new Uint8Array(message).buffer);
    }
  }
}
