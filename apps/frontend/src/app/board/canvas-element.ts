import type { ExportFormat } from './download';
import type { BoardFileStore } from './files-api';

/** The board's shared timer (ADR 0020), as the canvas announces it in its `timer` event. */
/** One element's result in a closed voting: how many votes it got and what to call it. */
export interface TallyEntry {
  elementId: string;
  count: number;
  /** The element's text (a sticky note's bound text), else its type. */
  label: string;
  /** Who voted for it, only in a named voting. */
  voters?: Array<{ id: string; name: string }>;
}

/**
 * The current dot voting as the canvas announces it in its `voting` event, for the caller: their own number of votes,
 * never the others', and the ranked `tally` only once it is closed (ADR 0029).
 */
export interface VotingSession {
  id: string;
  name: string;
  votesPerPerson: number;
  status: 'open' | 'closed';
  /** A named voting shows who voted for what in the result. */
  named: boolean;
  startedBy: { id: string; name: string };
  /** How many votes the caller has placed. */
  myVotes: number;
  tally?: TallyEntry[];
}

/** The voting as the BFF returns it to the caller (ADR 0029, `VotingView`); the canvas works from it. */
export interface BoardVoting {
  id: string;
  name: string;
  votesPerPerson: number;
  status: 'open' | 'closed';
  named: boolean;
  startedBy: { id: string; name: string };
  startedAt?: string | null;
  closedAt?: string | null;
  myVotes: number;
  myElementVotes: Record<string, number>;
  placed?: Record<string, number>;
  result?: Array<{
    elementId: string;
    count: number;
    voters?: Array<{ id: string; name: string }>;
  }>;
  /** The only elements that take votes; missing when every element does. */
  elementIds?: string[] | null;
}

/** What the canvas calls to reach the voting on the server (`votingApi` of `<elysion-canvas>`, ADR 0029). */
export interface BoardVotingApi {
  get(): Promise<BoardVoting | null>;
  start(options: {
    name?: string;
    votesPerPerson: number;
    named?: boolean;
    /** Limits the voting to these elements (the canvas sends the selected ones). */
    elementIds?: readonly string[];
  }): Promise<BoardVoting>;
  vote(votingId: string, elementId: string): Promise<BoardVoting>;
  retract(votingId: string, elementId: string): Promise<BoardVoting | null>;
  close(votingId: string): Promise<BoardVoting>;
  clear(): Promise<void>;
}

/** A version of a board in its history (ADR 0032, #846); `author` is null for an automatic one. */
export interface BoardSnapshotInfo {
  id: string;
  kind: 'Manual' | 'Auto' | 'BeforeRestore';
  name: string | null;
  author: string | null;
  createdAt: string;
  sizeBytes: number;
  elementCount: number | null;
}

/** What the canvas calls to reach the versions of a board (`snapshotApi` of `<elysion-canvas>`, #846). A rejection carries the HTTP `status`. */
export interface BoardSnapshotApi {
  list(): Promise<BoardSnapshotInfo[]>;
  create(name?: string): Promise<BoardSnapshotInfo>;
  rename(id: string, name: string): Promise<BoardSnapshotInfo>;
  remove(id: string): Promise<void>;
  /** The Yjs state of a version, for its preview picture. */
  document(id: string): Promise<Uint8Array>;
  /** Restores a version onto the board (owners, #847); resolves with the "Before restore" version kept first, or `null`. */
  restore(id: string): Promise<BoardSnapshotInfo | null>;
  /** "Open as new board" (#847): the board that was made, with the route that opens it. */
  openAsNew(id: string): Promise<{ id: string; path: string }>;
}

/** The `offline` event of the canvas (#735): the connection broke after the board was loaded, or is back. */
export interface OfflineState {
  offline: boolean;
  /** When the outage began (epoch milliseconds), or `null` while online. */
  since: number | null;
  /** The changes made on this device during the outage. */
  pending: number;
  /** Whether the canvas keeps them on the device, so that they survive closing the tab. */
  stored: boolean;
  /** In the report that ends an outage: how many changes were pending when the connection came back. */
  sent: number;
}

/**
 * The canvas's `follow` event (#848): whom this client follows (a person, or the presenter), the presenter while they
 * are on the board, and whether this client stepped out of that presentation.
 */
export interface FollowState {
  following: { id: string; name: string; color: string; reason: 'person' | 'presenter' } | null;
  presenter: { id: string; name: string; color: string; me: boolean } | null;
  steppedOut: boolean;
}

export interface TimerState {
  /** The length of the timer, including extensions. */
  durationMs: number;
  /** Epoch milliseconds the timer started (moved forward when it is resumed); the end is `startedAt + durationMs`. */
  startedAt: number;
  /** When it was paused, or `null` while it runs. */
  pausedAt: number | null;
  /** What was left when it was paused, or `null` while it runs. */
  remainingAtPauseMs: number | null;
  startedBy: { id: string; name: string };
}

/**
 * What the canvas's `useraction` event says this person just did on the board (`detail: { kind }`), once per finished action;
 * never for what others, a sync, an import, a template, undo or redo changed.
 */
export type UserActionKind =
  | 'note-added'
  | 'text-edited'
  | 'element-moved'
  | 'view-moved'
  | 'connected';

/** The controls of the canvas's toolbar that `controlRect` knows. */
export type CanvasControlName = 'sticky' | 'connect' | 'zoom' | 'comments' | 'help';

/**
 * The `<elysion-canvas>` custom element as the shell uses it: the standard element plus the methods
 * it exposes (see "Top bar and the element contract" in docs/specs/frontend.md). The element only has
 * them once its script has loaded, so callers treat a missing one as "not ready yet".
 */
export type CanvasElement = HTMLElement & {
  /** Opens the library sidebar, or closes it when it is open. */
  toggleLibrary?(): void;
  /** Where a control of the canvas's toolbar is in the window, or `null` when it is not shown. */
  controlRect?(name: CanvasControlName): DOMRect | null;
  /** The board as the picture of its card (#729): a 480 by 300 PNG in the light theme, or `null` for an empty board. */
  exportThumbnail?(): Promise<Blob | null>;
  /** Resolves when the images of the board are loaded, or after `timeoutMs`; an export of a board nobody shows waits for it (#727). */
  whenSettled?(timeoutMs?: number): Promise<void>;
  /** The board (or the selection) as a file, or `null` when there is nothing to export. */
  exportBoard?(
    format: ExportFormat,
    options?: {
      selectionOnly?: boolean;
      background?: boolean;
      theme?: 'current' | 'light' | 'dark';
      scale?: 1 | 2 | 3;
      pdfPages?: 'auto' | 'whole';
      pageFormat?: 'fit' | 'a4' | 'letter';
      orientation?: 'auto' | 'portrait' | 'landscape';
      /** A PDF gets the board's comments as text pages at the end (#733). */
      comments?: boolean;
      /** A PDF gets the board's agenda, with planned and spent times, as its first page (#849). */
      agenda?: boolean;
    },
  ): Promise<Blob | null>;
  /** A scene (a template's) as the PDF of a board with it, without changing the board; `null` when it has nothing to draw. */
  exportScenePdf?(
    scene: string,
    options?: Parameters<NonNullable<CanvasElement['exportBoard']>>[1],
  ): Promise<Blob | null>;
  /**
   * Asked by the canvas before every connection to the board server for the board-scoped WS token: it resolves with
   * the token, or `null` when no connection is wanted (the shell has shown why); a rejection is retried with a
   * growing delay. A property, not an attribute: a token lives for about a minute.
   */
  tokenProvider?: () => Promise<string | null>;
  /**
   * The class the canvas connects with instead of `WebSocket` (`BOARD_WEB_SOCKET`); `undefined` in the installed app. A
   * property, read once when the canvas starts.
   */
  webSocketImpl?: typeof WebSocket;
  /**
   * How far this device's clock is from the server's, in milliseconds (`ServerClock`): the canvas counts the shared timer
   * and the agenda on `Date.now() + clockOffsetMs`. A property, 0 by default.
   */
  clockOffsetMs?: number;
  /**
   * Where the bytes of the board's images are kept (`put` and `get` through the BFF, #702): the canvas uploads an image
   * when it is inserted, shares a reference in the board's document and loads the others' images with `get`. A property,
   * as an object with methods. The `images-enabled` attribute goes with it.
   */
  fileStore?: BoardFileStore;
  /** How the canvas reaches the board's voting on the server (`GET/POST/DELETE` through the BFF, ADR 0029). A property, as an object with methods. */
  votingApi?: BoardVotingApi;
  /** How the canvas reaches the versions of the board (`GET/POST/PATCH/DELETE` through the BFF, ADR 0032). A property, as an object with methods. */
  snapshotApi?: BoardSnapshotApi;
  /**
   * The people `@` offers in a comment (#733), asked each time the comments open: `{id, name}`. A property, as a function.
   * The `can-moderate` attribute (the board's owner may delete any comment) goes with the comments.
   */
  mentionDirectory?: () => Promise<Array<{ id: string; name: string }>>;
  /**
   * The people `@` finds by what is typed (at least two characters, after a short rest): `{id, name}` with the same ids as
   * `mentionDirectory`. A property, as a function.
   */
  mentionSearch?: (query: string) => Promise<Array<{ id: string; name: string }>>;
  /** Whether the board has no element that is not deleted; `true` before the canvas is up. */
  isEmpty?(): boolean;
  /**
   * Replaces the board with an .excalidraw file; resolves with the number of elements in it. A file's agenda becomes the
   * board's; a file without one leaves it, unless `replaceAgenda` asks for the board to have none then.
   */
  importFile?(file: Blob, options?: { replaceAgenda?: boolean }): Promise<number>;
  /** Opens the PDF import (#725): a dialog with the pages, then a picture in a frame per chosen page; resolves with the number of pages put on the board (0: canceled). */
  importPdf?(file: Blob): Promise<number>;
  /** Puts one sticky note per row of a Miro / Mural / plain CSV on the board (#958); resolves with the number of notes. */
  importCsv?(file: Blob): Promise<number>;
  /**
   * Adds an .excalidraw file to the board around the view center, selected, as one undo step; resolves with the number of
   * elements added. With `beside` it goes to the right of everything on the board and the view moves there.
   */
  insertFile?(file: Blob, options?: { beside?: boolean }): Promise<number>;
  /**
   * The shared timer, for everybody on the board; each rejects on a read-only canvas and before the canvas is up. The
   * canvas keeps the state and announces it as the `timer` event; it does not draw the timer.
   */
  startTimer?(durationMs: number): Promise<void>;
  pauseTimer?(): Promise<void>;
  resumeTimer?(): Promise<void>;
  extendTimer?(ms: number): Promise<void>;
  stopTimer?(): Promise<void>;
  /**
   * Dot voting for everybody on the board; the first three reject on a read-only canvas and before the canvas is up.
   * `startVoting` limits the voting to the selected elements, if any; it rejects while a voting is open, `endVoting` and `clearVotingResults` are no-ops without one. The canvas
   * announces the state as the `voting` event.
   */
  startVoting?(options: { name?: string; votesPerPerson: number; named?: boolean }): Promise<void>;
  endVoting?(): Promise<void>;
  clearVotingResults?(): Promise<void>;
  /** Asks the `votingApi` for the voting again, where no service tells about changes (the demo). Rejects before the canvas is up. */
  refreshVoting?(): Promise<void>;
  /** Scrolls the view to an element (a result); rejects when it is not on the board. */
  scrollToElement?(elementId: string): Promise<void>;
  /**
   * Follows a person by the `id` of a `presence` entry (#848): the canvas shows what their window shows until they pan, zoom
   * or press Esc. Rejects when they are not on the board, and before the canvas is up. The canvas announces the state as the
   * `follow` event.
   */
  follow?(userId: string): Promise<void>;
  /** Presenting: everybody follows the presenter. The first two reject on a read-only canvas; `stopPresenting` is for the presenter and the owner (`can-moderate`). */
  startPresenting?(): Promise<void>;
  stopPresenting?(): Promise<void>;
  /** "Bring everyone to me": everybody else's view jumps once to this one. Rejects on a read-only canvas. */
  summonEveryone?(): Promise<void>;
};
