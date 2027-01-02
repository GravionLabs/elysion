import { type Root, createRoot } from 'react-dom/client';
import { CanvasApp, type CanvasControls, type ImportOptions } from './CanvasApp';
import type { ControlName } from './control-rect';
import type { TimerState } from './facilitation/timer';
import type { StartOptions, VotingApi, VotingView } from './facilitation/voting';
import type { OpenedBoard, SnapshotApi, SnapshotInfo } from './history/history';
import { PartLoadError } from './load-part';
import {
  pdfOfScene,
  thumbnailOfScene,
  type ExportFormat,
  type ExportOptions,
  type InsertOptions,
} from './board-io';
import { parseTheme } from './useResolvedTheme';
import { parseLocale, createI18n } from './i18n';
import type { FileStore } from './yjs/files';

import type { Person } from './comments/mentions';

export type { FileStore, VotingApi, SnapshotApi, SnapshotInfo, OpenedBoard, Person };

/** The people `@` offers in a comment: asked each time the comments open. */
export type MentionDirectory = () => Promise<readonly Person[]>;

/** The host's search for people by what was typed after `@` (#733). */
export type MentionSearch = (query: string) => Promise<readonly Person[]>;

/** What the host gives the canvas to get a WS token. */
export type TokenProvider = () => Promise<string | null>;

export const ELEMENT_TAG_NAME = 'elysion-canvas';

const OBSERVED_ATTRIBUTES = [
  'board-id',
  'yjs-server-url',
  'theme',
  'locale',
  'user-name',
  'user-id',
  'user-color',
  'member-id',
  'readonly',
  'images-enabled',
  'max-elements',
  'can-moderate',
  'introduction',
] as const;

class ElysionCanvasElement extends HTMLElement {
  static get observedAttributes(): readonly string[] {
    return OBSERVED_ATTRIBUTES;
  }

  /**
   * The preview picture of a scene (the text of an `.excalidraw` file, a template's) as a 480 by 300 PNG, or `null` when it has
   * nothing to draw (#953). Static: it needs no board, so the shell draws the template cards without mounting a canvas.
   */
  static previewScene(scene: string): Promise<Blob | null> {
    return thumbnailOfScene(scene);
  }

  #root: Root | null = null;
  #controls: CanvasControls | null = null;
  /** Who waits for the canvas of this attached element to come up; `null` tells them that it was taken away. */
  #waiting: ((controls: CanvasControls | null) => void)[] = [];
  #tokenProvider: TokenProvider | undefined;
  #webSocketImpl: typeof WebSocket | undefined;
  #fileStore: FileStore | undefined;
  #votingApi: VotingApi | undefined;
  #snapshotApi: SnapshotApi | undefined;
  #mentionDirectory: MentionDirectory | undefined;
  #mentionSearch: MentionSearch | undefined;
  #clockOffsetMs = 0;

  /**
   * Asked before every connection to the board server for the board-scoped WS token (docs/specs/identity.md): it
   * resolves with the token, or `null` when the host does not want a connection (and has said why itself). A
   * rejection is retried with a growing delay. Not an attribute: it is a function, and a token lives for about a
   * minute, so one given once would be useless at the next reconnect.
   */
  get tokenProvider(): TokenProvider | undefined {
    return this.#tokenProvider;
  }

  set tokenProvider(provider: TokenProvider | undefined) {
    this.#tokenProvider = provider;
    this.#render();
  }

  /**
   * The class the canvas connects to its board with instead of `WebSocket`, e.g. a board server inside the browser
   * (`local/local-board-socket.ts`). Set it before the element is attached: a running connection keeps its class.
   */
  get webSocketImpl(): typeof WebSocket | undefined {
    return this.#webSocketImpl;
  }

  set webSocketImpl(impl: typeof WebSocket | undefined) {
    this.#webSocketImpl = impl;
    this.#render();
  }

  /**
   * How far the clock of this device is from the server's, in milliseconds: the shared timer and the agenda are counted
   * on `Date.now() + clockOffsetMs`. 0 by default, and for anything that is not a finite number.
   */
  get clockOffsetMs(): number {
    return this.#clockOffsetMs;
  }

  set clockOffsetMs(offset: number | undefined) {
    const next = typeof offset === 'number' && Number.isFinite(offset) ? offset : 0;
    if (next === this.#clockOffsetMs) return;
    this.#clockOffsetMs = next;
    this.#render();
  }

  /**
   * Where the bytes of the board's images are stored (#702): `put(file, id)` and `get(id)`, backed by the host's API.
   * An image is uploaded when it is inserted and only a reference goes into the shared document; the other clients load
   * the file with `get`. A property, like `tokenProvider`, because it is an object with methods. Without one, images
   * stay on the screen they were inserted on, so the host sets `images-enabled` only together with it.
   */
  get fileStore(): FileStore | undefined {
    return this.#fileStore;
  }

  set fileStore(store: FileStore | undefined) {
    this.#fileStore = store;
    this.#render();
  }

  /**
   * How the canvas reaches the board's voting on the server (ADR 0029): `get`, `start`, `vote`, `retract`, `close` and
   * `clear`, backed by the host's API. A property, like `fileStore`, because it is an object with methods. Without one
   * a voting cannot be started or voted in.
   */
  get votingApi(): VotingApi | undefined {
    return this.#votingApi;
  }

  set votingApi(api: VotingApi | undefined) {
    this.#votingApi = api;
    this.#render();
  }

  /**
   * How the canvas reaches the board's versions (#846, ADR 0032): `list`, `create`, `rename`, `remove` and `document`, backed
   * by the host's API. A property because it is an object with methods. Without one the History panel stays unavailable.
   */
  get snapshotApi(): SnapshotApi | undefined {
    return this.#snapshotApi;
  }

  set snapshotApi(api: SnapshotApi | undefined) {
    this.#snapshotApi = api;
    this.#render();
  }

  /**
   * The people `@` offers in a comment (#733): `{id, name}` with the identity provider's id, which is what a mention stores.
   * A property, like `fileStore`, because it is a function. Without one only the authors of earlier comments are offered.
   */
  get mentionDirectory(): MentionDirectory | undefined {
    return this.#mentionDirectory;
  }

  set mentionDirectory(directory: MentionDirectory | undefined) {
    this.#mentionDirectory = directory;
    this.#render();
  }

  /**
   * The host's search for people, used for `@` once two characters are typed (after a short rest): `search(query)` resolves with
   * `{id, name}` entries, the same ids as {@link mentionDirectory}. A property because it is a function. Without one only the
   * directory is offered; a rejection leaves the directory's list as it is.
   */
  get mentionSearch(): MentionSearch | undefined {
    return this.#mentionSearch;
  }

  set mentionSearch(search: MentionSearch | undefined) {
    this.#mentionSearch = search;
    this.#render();
  }

  connectedCallback(): void {
    // A host may set properties on the element before it is upgraded (the script loads lazily, so on the first visit
    // the element can exist before this class does). That leaves an own property that hides the accessor above, and
    // the value would never arrive: move it onto the accessor.
    this.#adoptEarlyProperty('tokenProvider');
    this.#adoptEarlyProperty('webSocketImpl');
    this.#adoptEarlyProperty('clockOffsetMs');
    this.#adoptEarlyProperty('fileStore');
    this.#adoptEarlyProperty('votingApi');
    this.#adoptEarlyProperty('snapshotApi');
    this.#adoptEarlyProperty('mentionDirectory');
    this.#adoptEarlyProperty('mentionSearch');
    this.#root = createRoot(this);
    this.#render();
    this.dispatchEvent(new CustomEvent('ready', { bubbles: true, composed: true }));
  }

  #adoptEarlyProperty(
    name:
      | 'tokenProvider'
      | 'webSocketImpl'
      | 'clockOffsetMs'
      | 'fileStore'
      | 'votingApi'
      | 'snapshotApi'
      | 'mentionDirectory'
      | 'mentionSearch',
  ): void {
    if (Object.prototype.hasOwnProperty.call(this, name)) {
      const value = (this as unknown as Record<string, unknown>)[name];
      delete (this as unknown as Record<string, unknown>)[name];
      if (name === 'tokenProvider') {
        this.tokenProvider = value as TokenProvider | undefined;
      } else if (name === 'webSocketImpl') {
        this.webSocketImpl = value as typeof WebSocket | undefined;
      } else if (name === 'clockOffsetMs') {
        this.clockOffsetMs = value as number | undefined;
      } else if (name === 'fileStore') {
        this.fileStore = value as FileStore | undefined;
      } else if (name === 'votingApi') {
        this.votingApi = value as VotingApi | undefined;
      } else if (name === 'snapshotApi') {
        this.snapshotApi = value as SnapshotApi | undefined;
      } else if (name === 'mentionDirectory') {
        this.mentionDirectory = value as MentionDirectory | undefined;
      } else {
        this.mentionSearch = value as MentionSearch | undefined;
      }
    }
  }

  disconnectedCallback(): void {
    this.#root?.unmount();
    this.#root = null;
    this.#setControls(null);
  }

  #setControls(controls: CanvasControls | null): void {
    this.#controls = controls;
    this.#waiting.splice(0).forEach((resume) => resume(controls));
  }

  /** The controls as soon as the canvas is up, or `null` when the element is not in a page or leaves it before. */
  #whenUp(): Promise<CanvasControls | null> {
    return this.#controls || !this.#root
      ? Promise.resolve(this.#controls)
      : new Promise((resolve) => this.#waiting.push(resolve));
  }

  attributeChangedCallback(): void {
    this.#render();
  }

  /** Opens the library sidebar, or closes it when it is open. Does nothing before the canvas is ready. */
  toggleLibrary(): void {
    this.#controls?.toggleLibrary();
  }

  /**
   * Where a control of the toolbar is in the window (`sticky`, `connect`, `zoom`, `comments` or `help`), or `null` when it is
   * not shown or the canvas is not up. A host points at a control with it; the canvas's markup is not part of the contract.
   */
  controlRect(name: ControlName): DOMRect | null {
    return this.#controls?.controlRect(name) ?? null;
  }

  /**
   * The board as the picture of its card (#729): a 480 by 300 PNG in the light theme, or `null` when the board is empty or the
   * canvas is not up. The shell uploads it when an editor leaves the board.
   */
  exportThumbnail(): Promise<Blob | null> {
    return this.#controls ? this.#controls.exportThumbnail() : Promise.resolve(null);
  }

  /**
   * Resolves when the images of the board are loaded (nothing is being fetched or uploaded any more) or after at most
   * `timeoutMs` (20 seconds). A host that makes an export of a board it does not show waits for it after `synced`.
   */
  whenSettled(timeoutMs?: number): Promise<void> {
    return this.#controls ? this.#controls.whenSettled(timeoutMs) : Promise.resolve();
  }

  /** The board (or the selection) as a file, or `null` when there is nothing to export or the canvas is not up. */
  exportBoard(format: ExportFormat, options?: ExportOptions): Promise<Blob | null> {
    if (!this.#controls) return Promise.resolve(null);
    return this.#reportingParts(this.#controls.exportBoard(format, options));
  }

  /** Emits `partfailed` when an export failed because a part of the canvas could not be loaded. */
  #reportingParts<T>(result: Promise<T>): Promise<T> {
    return result.catch((error: unknown) => {
      if (error instanceof PartLoadError) this.#emit('partfailed', {});
      throw error;
    });
  }

  /**
   * A scene (the text of an `.excalidraw` file) as a PDF, made the way `exportBoard('pdf')` makes the board's, without changing
   * the board; `null` when it has nothing to draw. A room's export takes it for a board that still waits for its template.
   */
  exportScenePdf(scene: string, options?: ExportOptions): Promise<Blob | null> {
    return this.#reportingParts(pdfOfScene(scene, options));
  }

  /**
   * Replaces the board with an .excalidraw file; rejects when the file is not one or the element is not in a page. Waits for
   * the canvas to come up: a host puts a template on a new board once it is `connected`, which may be earlier.
   */
  async importFile(file: Blob, options?: ImportOptions): Promise<number> {
    const controls = await this.#whenUp();
    if (!controls) throw new Error(this.#notReady());
    return controls.importFile(file, options);
  }

  /** Whether the board has no element that is not deleted; `true` before the canvas is up. */
  isEmpty(): boolean {
    return this.#controls?.isEmpty() ?? true;
  }

  /** Puts the keyboard focus on the board, which is inside the element. */
  override focus(options?: FocusOptions): void {
    const board = this.querySelector<HTMLElement>('.excalidraw');
    if (board) board.focus(options);
    else super.focus(options);
  }

  /**
   * Opens the PDF import (#725): a dialog with the pages of the PDF, then one picture in a frame per chosen page, in one undo
   * step. Resolves with the number of pages put on the board, `0` when it was canceled; rejects on a read-only canvas, on a
   * board that cannot take pictures and before the canvas is up.
   */
  importPdf(file: Blob): Promise<number> {
    return this.#controls
      ? this.#controls.importPdf(file)
      : Promise.reject(new Error(this.#notReady()));
  }

  /**
   * Puts one sticky note per row of a CSV (the sticky-note export of Miro or Mural, or one column of text) on the board (#958): at most 500,
   * colored by the color column, in a grid around the middle of the view, selected, one undo step. Resolves with the number of notes; rejects
   * with a message for an unknown header, an empty file, more than 500 notes, a read-only canvas and before the canvas is up.
   */
  importCsv(file: Blob): Promise<number> {
    return this.#controls
      ? this.#controls.importCsv(file)
      : Promise.reject(new Error(this.#notReady()));
  }

  /** Adds an .excalidraw file to the board with fresh ids, at the middle of the view or beside the content, and selects it; one undo step. Resolves with the number of elements added. */
  insertFile(file: Blob, options?: InsertOptions): Promise<number> {
    return this.#controls
      ? this.#controls.insertFile(file, options)
      : Promise.reject(new Error(this.#notReady()));
  }

  /**
   * Follows a person (#848), by the `id` of an entry of the `presence` event: the canvas shows what their window shows until
   * they pan, zoom or press Esc, or the person leaves. Rejects when they are not on the board or have not shown a view yet.
   */
  follow(userId: string): Promise<void> {
    return this.#timer((controls) => controls.follow(userId));
  }

  /** Ends following (what Esc does). */
  stopFollowing(): Promise<void> {
    return this.#timer((controls) => controls.stopFollowing());
  }

  /** Goes back into the presentation this person stepped out of. */
  followPresenter(): Promise<void> {
    return this.#timer((controls) => controls.followPresenter());
  }

  /** Makes this person the presenter: everybody follows them while they are on the board. Editors and owners; rejects on a read-only canvas. */
  startPresenting(): Promise<void> {
    return this.#timer((controls) => controls.startPresenting());
  }

  /** Ends the presentation (the presenter, or an owner: `can-moderate`). */
  stopPresenting(): Promise<void> {
    return this.#timer((controls) => controls.stopPresenting());
  }

  /** "Bring everyone to me": everybody else's view jumps once to this one, without following. Editors and owners. */
  summonEveryone(): Promise<void> {
    return this.#timer((controls) => controls.summonEveryone());
  }

  /** Starts a shared countdown of `durationMs` for everybody on the board; rejects on a read-only canvas or before it is up. */
  startTimer(durationMs: number): Promise<void> {
    return this.#timer((controls) => controls.startTimer(durationMs));
  }

  /** Pauses the shared timer. */
  pauseTimer(): Promise<void> {
    return this.#timer((controls) => controls.pauseTimer());
  }

  /** Lets a paused shared timer run on. */
  resumeTimer(): Promise<void> {
    return this.#timer((controls) => controls.resumeTimer());
  }

  /** Adds `ms` to the shared timer. */
  extendTimer(ms: number): Promise<void> {
    return this.#timer((controls) => controls.extendTimer(ms));
  }

  /** Removes the shared timer for everybody. */
  stopTimer(): Promise<void> {
    return this.#timer((controls) => controls.stopTimer());
  }

  /** Opens a dot voting for everybody on the board, limited to the selected elements that can take votes, if any (`named` shows who voted for what in the result); rejects while one is open, on a read-only canvas, without a `votingApi` and before the canvas is up. */
  startVoting(options: Omit<StartOptions, 'elementIds'>): Promise<void> {
    return this.#timer((controls) => controls.startVoting(options));
  }

  /** Closes the open voting and shows the result; a no-op when none is open. */
  endVoting(): Promise<void> {
    return this.#timer((controls) => controls.endVoting());
  }

  /** Removes the results: every closed voting with its votes; an open one stays. */
  clearVotingResults(): Promise<void> {
    return this.#timer((controls) => controls.clearVotingResults());
  }

  /** Asks the `votingApi` for the voting again, for a host without a realtime service that tells about changes; rejects before the canvas is up. */
  refreshVoting(): Promise<void> {
    return this.#timer((controls) => controls.refreshVoting());
  }

  /** Scrolls the view to an element, for the results panel; rejects when the element is not on the board. */
  scrollToElement(elementId: string): Promise<void> {
    return this.#timer((controls) => controls.scrollToElement(elementId));
  }

  #timer(run: (controls: CanvasControls) => Promise<void>): Promise<void> {
    return this.#controls ? run(this.#controls) : Promise.reject(new Error(this.#notReady()));
  }

  #notReady(): string {
    return createI18n(parseLocale(this.getAttribute('locale'))).t.errorNotReady;
  }

  #emit(name: string, detail: unknown): void {
    this.dispatchEvent(new CustomEvent(name, { detail, bubbles: true, composed: true }));
  }

  #render(): void {
    this.#root?.render(
      <CanvasApp
        onStatusChange={(status) => this.#emit('status', { status })}
        onThemeChange={(theme) => this.#emit('themechange', { theme })}
        onControls={(controls) => this.#setControls(controls)}
        onLibraryChange={(open) => this.#emit('librarychange', { open })}
        onSelectionCount={(count, votable) => this.#emit('selectioncount', { count, votable })}
        onUserAction={(kind) => this.#emit('useraction', { kind })}
        onPresenceChange={(users) => this.#emit('presence', { users })}
        onFollowChange={(state) => this.#emit('follow', state)}
        onTimerChange={(state: TimerState | null) => this.#emit('timer', { state })}
        onVotingChange={(session: VotingView | null) => this.#emit('voting', { session })}
        onCommentsChange={(summary) => this.#emit('comments', summary)}
        onError={(error) => this.#emit('error', { message: error.message })}
        onOfflineChange={(state) => this.#emit('offline', state)}
        onSaveStateChange={(failing) => this.#emit('savestate', { failing })}
        onOutdated={() => this.#emit('outdated', {})}
        onNotice={(message) => this.#emit('notice', { message })}
        onOpenBoard={(board) => this.#emit('openboard', board)}
        onRoleChange={(role) => this.#emit('role', { role })}
        introduction={this.hasAttribute('introduction')}
        onIntroduction={() => this.#emit('introduction', {})}
        onFileError={(error) => this.#emit('fileerror', { message: error.message })}
        onSynced={() => this.#emit('synced', {})}
        onPartFailed={() => this.#emit('partfailed', {})}
        tokenProvider={this.#tokenProvider}
        webSocketImpl={this.#webSocketImpl}
        clockOffsetMs={this.#clockOffsetMs}
        fileStore={this.#fileStore}
        votingApi={this.#votingApi}
        snapshotApi={this.#snapshotApi}
        mentionDirectory={this.#mentionDirectory}
        mentionSearch={this.#mentionSearch}
        canModerate={this.hasAttribute('can-moderate')}
        readOnly={this.hasAttribute('readonly')}
        imagesEnabled={this.hasAttribute('images-enabled')}
        maxElements={positiveInteger(this.getAttribute('max-elements'))}
        userName={this.getAttribute('user-name') ?? undefined}
        userId={this.getAttribute('user-id') ?? undefined}
        userColor={this.getAttribute('user-color') ?? undefined}
        memberId={this.getAttribute('member-id') ?? undefined}
        boardId={this.getAttribute('board-id') ?? undefined}
        yjsServerUrl={this.getAttribute('yjs-server-url') ?? undefined}
        theme={parseTheme(this.getAttribute('theme'))}
        locale={parseLocale(this.getAttribute('locale'))}
      />,
    );
  }
}

/** The attribute as a positive whole number, or `undefined` (use the default). */
function positiveInteger(value: string | null): number | undefined {
  const number = Number(value);
  return value !== null && Number.isInteger(number) && number > 0 ? number : undefined;
}

export function registerElysionCanvasElement(): void {
  if (!customElements.get(ELEMENT_TAG_NAME)) {
    customElements.define(ELEMENT_TAG_NAME, ElysionCanvasElement);
  }
}

registerElysionCanvasElement();
