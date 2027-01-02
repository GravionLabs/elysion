/**
 * A board server inside the browser, for a canvas that runs without the realtime service: a class with the interface of
 * `WebSocket` that a host gives to `YjsWebsocketClient` (`WebSocketImpl`). It answers the sync of the socket protocol
 * (`../yjs/protocol.ts`), keeps the board in IndexedDB per board id and passes document and awareness messages to the other
 * sockets of the same board id on this origin, in this tab or another, with a `BroadcastChannel`.
 *
 * Every socket has its own copy of the board, so there is no shared server object and no tab that the others depend on.
 * Of the URL only `board` is read; nothing goes over the network.
 */
import * as decoding from 'lib0/decoding';
import * as encoding from 'lib0/encoding';
import { IndexeddbPersistence } from 'y-indexeddb';
import * as awarenessProtocol from 'y-protocols/awareness';
import * as syncProtocol from 'y-protocols/sync';
import * as Y from 'yjs';
import { indexedDbAvailable } from '../yjs/offline-work.js';
import { MESSAGE_AWARENESS, MESSAGE_SYNC } from '../yjs/protocol.js';

/** The name of both the database and the channel of a board. */
export const localBoardName = (boardId: string): string => `elysion-local-board:${boardId}`;

/** The boards of this page by id, where IndexedDB is not available: what the last socket of a board held when it closed. */
export const pageBoards = new Map<string, Uint8Array>();

/**
 * Dispatched on `window`, with `{ boardId }` as the detail, when the board of an open socket was reset: the canvas that
 * shows it no longer saves or shares anything, so the host has to load it again.
 */
export const LOCAL_BOARD_RESET_EVENT = 'elysion-local-board-reset';

/** What the sockets of one board tell each other. */
export type PeerMessage =
  | { type: 'hello'; stateVector: Uint8Array }
  | { type: 'update'; update: Uint8Array }
  | { type: 'awareness'; update: Uint8Array }
  | { type: 'reset' };

export class LocalBoardSocket extends EventTarget implements WebSocket {
  static readonly CONNECTING = 0;
  static readonly OPEN = 1;
  static readonly CLOSING = 2;
  static readonly CLOSED = 3;
  readonly CONNECTING = 0;
  readonly OPEN = 1;
  readonly CLOSING = 2;
  readonly CLOSED = 3;

  /** Removes the stored board of one board id. Sockets that show it are cut off ({@link LOCAL_BOARD_RESET_EVENT}). */
  static async reset(boardId: string): Promise<void> {
    const name = localBoardName(boardId);
    const channel = new BroadcastChannel(name);
    // oxlint-disable-next-line unicorn/require-post-message-target-origin -- a BroadcastChannel has no target origin
    channel.postMessage({ type: 'reset' } satisfies PeerMessage);
    channel.close();
    if (!(await indexedDbAvailable())) {
      pageBoards.delete(boardId);
      return;
    }
    await new Promise<void>((resolve, reject) => {
      const request = indexedDB.deleteDatabase(name);
      // A blocked deletion goes through once the sockets told above have closed the database.
      request.onsuccess = () => resolve();
      request.onerror = () => reject(new Error('The board could not be removed.'));
    });
  }

  readonly url: string;
  readonly bufferedAmount = 0;
  readonly extensions = '';
  readonly protocol = '';
  binaryType: BinaryType = 'blob';
  readyState: WebSocket['readyState'] = LocalBoardSocket.CONNECTING;
  onopen: WebSocket['onopen'] = null;
  onmessage: WebSocket['onmessage'] = null;
  onclose: WebSocket['onclose'] = null;
  onerror: WebSocket['onerror'] = null;

  readonly #boardId: string;
  readonly #doc = new Y.Doc();
  readonly #awareness = new awarenessProtocol.Awareness(this.#doc);
  /** The awareness ids of the client on this socket: what the others are told about it, and that it left. */
  readonly #own = new Set<number>();
  readonly #channel: BroadcastChannel;
  #persistence: IndexeddbPersistence | null = null;
  /** Whether {@link pageBoards} keeps the board, because IndexedDB is not available. */
  #inPage = false;
  /** After a reset: what this socket holds is no longer the board, so nothing is stored, shared or taken over. */
  #detached = false;

  constructor(url: string | URL) {
    super();
    this.url = String(url);
    this.#boardId = new URL(this.url).searchParams.get('board') ?? 'default';
    // The server has no presence of its own.
    this.#awareness.setLocalState(null);
    this.#channel = new BroadcastChannel(localBoardName(this.#boardId));
    this.#channel.onmessage = (event: MessageEvent<PeerMessage>) => this.#fromPeer(event.data);
    this.#doc.on('update', this.#handleUpdate);
    window.addEventListener('pagehide', this.#leave);
    void this.#open();
  }

  send(data: Parameters<WebSocket['send']>[0]): void {
    if (this.readyState === LocalBoardSocket.CONNECTING) {
      throw new DOMException('The socket is not open yet.', 'InvalidStateError');
    }
    if (this.readyState !== LocalBoardSocket.OPEN || this.#detached) return;
    if (typeof data === 'string' || data instanceof Blob) return; // not part of the protocol
    const bytes = ArrayBuffer.isView(data)
      ? new Uint8Array(data.buffer, data.byteOffset, data.byteLength)
      : new Uint8Array(data);
    const decoder = decoding.createDecoder(bytes);
    const type = decoding.readVarUint(decoder);
    if (type === MESSAGE_SYNC) {
      const reply = encoding.createEncoder();
      encoding.writeVarUint(reply, MESSAGE_SYNC);
      syncProtocol.readSyncMessage(decoder, reply, this.#doc, this);
      if (encoding.length(reply) > 1) this.#deliver(encoding.toUint8Array(reply));
    } else if (type === MESSAGE_AWARENESS) {
      const update = decoding.readVarUint8Array(decoder);
      for (const id of awarenessIds(update)) this.#own.add(id);
      awarenessProtocol.applyAwarenessUpdate(this.#awareness, update, this);
      this.#post({ type: 'awareness', update });
    }
  }

  close(code = 1005, reason = ''): void {
    if (this.readyState === LocalBoardSocket.CLOSED) return;
    this.#leave();
    this.readyState = LocalBoardSocket.CLOSED;
    this.#release();
    queueMicrotask(() =>
      this.#emit(new CloseEvent('close', { code, reason, wasClean: true }), this.onclose),
    );
  }

  /** Loads the stored board, then does what the service does on a new connection. */
  async #open(): Promise<void> {
    const storable = await indexedDbAvailable();
    if (this.#released) return;
    if (storable) {
      this.#persistence = new IndexeddbPersistence(localBoardName(this.#boardId), this.#doc);
      await this.#persistence.whenSynced;
    } else {
      // Blocked storage: the board lasts as long as the page.
      this.#inPage = true;
      const kept = pageBoards.get(this.#boardId);
      if (kept) Y.applyUpdate(this.#doc, kept);
    }
    if (this.#released) return;
    this.readyState = LocalBoardSocket.OPEN;
    this.#emit(new Event('open'), this.onopen);

    const step1 = encoding.createEncoder();
    encoding.writeVarUint(step1, MESSAGE_SYNC);
    syncProtocol.writeSyncStep1(step1, this.#doc);
    this.#deliver(encoding.toUint8Array(step1));
    // Who is there already, and what they have that is not stored yet, is asked for.
    this.#post({ type: 'hello', stateVector: Y.encodeStateVector(this.#doc) });
  }

  get #released(): boolean {
    return this.#detached || this.readyState === LocalBoardSocket.CLOSED;
  }

  /** Lets go of the stored board, the channel and the page. */
  #release(): void {
    window.removeEventListener('pagehide', this.#leave);
    this.#doc.off('update', this.#handleUpdate);
    this.#channel.close();
    if (this.#inPage && !this.#detached) {
      pageBoards.set(this.#boardId, Y.encodeStateAsUpdate(this.#doc));
    }
    // Writes that were started are finished before the database closes.
    void this.#persistence?.destroy().catch(() => undefined);
    this.#persistence = null;
    this.#awareness.destroy();
    this.#doc.destroy();
  }

  /** Tells the others that the client of this socket is gone: at a close, and when the page goes away without one. */
  readonly #leave = (): void => {
    const ids = [...this.#own].filter((id) => this.#awareness.getStates().has(id));
    if (this.#detached || ids.length === 0) return;
    awarenessProtocol.removeAwarenessStates(this.#awareness, ids, this);
    this.#post({
      type: 'awareness',
      update: awarenessProtocol.encodeAwarenessUpdate(this.#awareness, ids),
    });
  };

  #fromPeer(message: PeerMessage): void {
    if (this.#released) return;
    if (message.type === 'update') {
      Y.applyUpdate(this.#doc, message.update, this.#channel);
    } else if (message.type === 'awareness') {
      awarenessProtocol.applyAwarenessUpdate(this.#awareness, message.update, this.#channel);
      this.#deliverAwareness(message.update);
    } else if (message.type === 'hello') {
      this.#post({
        type: 'update',
        update: Y.encodeStateAsUpdate(this.#doc, message.stateVector),
      });
      const ids = [...this.#own].filter((id) => this.#awareness.getStates().has(id));
      if (ids.length > 0) {
        this.#post({
          type: 'awareness',
          update: awarenessProtocol.encodeAwarenessUpdate(this.#awareness, ids),
        });
      }
    } else {
      this.#leave();
      this.#detached = true;
      this.#release();
      window.dispatchEvent(
        new CustomEvent(LOCAL_BOARD_RESET_EVENT, { detail: { boardId: this.#boardId } }),
      );
    }
  }

  /** What the client wrote goes to the other sockets, what came from them goes to the client. */
  readonly #handleUpdate = (update: Uint8Array, origin: unknown): void => {
    if (origin === this) {
      this.#post({ type: 'update', update });
    } else if (origin === this.#channel) {
      const encoder = encoding.createEncoder();
      encoding.writeVarUint(encoder, MESSAGE_SYNC);
      syncProtocol.writeUpdate(encoder, update);
      this.#deliver(encoding.toUint8Array(encoder));
    }
  };

  #deliverAwareness(update: Uint8Array): void {
    const encoder = encoding.createEncoder();
    encoding.writeVarUint(encoder, MESSAGE_AWARENESS);
    encoding.writeVarUint8Array(encoder, update);
    this.#deliver(encoding.toUint8Array(encoder));
  }

  #post(message: PeerMessage): void {
    // oxlint-disable-next-line unicorn/require-post-message-target-origin -- a BroadcastChannel has no target origin
    this.#channel.postMessage(message);
  }

  /** Hands the client a message, later, as a socket does. */
  #deliver(message: Uint8Array): void {
    const data = new Uint8Array(message).buffer;
    queueMicrotask(() => {
      if (this.readyState !== LocalBoardSocket.OPEN) return;
      this.#emit(new MessageEvent('message', { data }), this.onmessage);
    });
  }

  #emit<E extends Event>(event: E, handler: ((this: WebSocket, event: E) => unknown) | null): void {
    handler?.call(this, event);
    this.dispatchEvent(event);
  }

  override addEventListener<K extends keyof WebSocketEventMap>(
    type: K,
    listener: (this: WebSocket, event: WebSocketEventMap[K]) => unknown,
    options?: boolean | AddEventListenerOptions,
  ): void;
  override addEventListener(
    type: string,
    listener: EventListenerOrEventListenerObject,
    options?: boolean | AddEventListenerOptions,
  ): void;
  override addEventListener(
    type: string,
    listener: EventListenerOrEventListenerObject,
    options?: boolean | AddEventListenerOptions,
  ): void {
    super.addEventListener(type, listener, options);
  }

  override removeEventListener<K extends keyof WebSocketEventMap>(
    type: K,
    listener: (this: WebSocket, event: WebSocketEventMap[K]) => unknown,
    options?: boolean | EventListenerOptions,
  ): void;
  override removeEventListener(
    type: string,
    listener: EventListenerOrEventListenerObject,
    options?: boolean | EventListenerOptions,
  ): void;
  override removeEventListener(
    type: string,
    listener: EventListenerOrEventListenerObject,
    options?: boolean | EventListenerOptions,
  ): void {
    super.removeEventListener(type, listener, options);
  }
}

/** The client ids an awareness update is about (y-protocols has no reader for them). */
function awarenessIds(update: Uint8Array): number[] {
  const decoder = decoding.createDecoder(update);
  return Array.from({ length: decoding.readVarUint(decoder) }, () => {
    const id = decoding.readVarUint(decoder);
    decoding.readVarUint(decoder); // clock
    decoding.readVarString(decoder); // state
    return id;
  });
}
