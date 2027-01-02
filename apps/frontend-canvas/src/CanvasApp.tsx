import { Suspense, lazy, useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import {
  exportBoard,
  exportThumbnail,
  clearScene,
  importFile,
  importCsvNotes,
  insertFile,
  type InsertOptions,
  type ExportFormat,
  type ExportOptions,
} from './board-io';
import type { CanvasMenuItem } from './CanvasMenu';
import {
  DEFAULT_GRID,
  GRID_SIZES,
  observeGrid,
  readGrid,
  writeGrid,
  type GridSettings,
  type GridSize,
} from './board-settings';
import { forgetLegacyGridSettings, readStickyColor, writeStickyColor } from './canvas-settings';
import { controlRect, type ControlName } from './control-rect';
import { ConnectionPoints } from './ConnectionPoints';
import { VoteBadges } from './facilitation/VoteBadges';
import { VotingFrames } from './facilitation/VotingFrames';
import { commitConnector } from './connector-commit';
import {
  connectableSelection,
  connectorDirection,
  createConnector,
  findConnector,
} from './connector';
import { NO_SELECTION, trackSelection, type SelectionOrder } from './selection-order';
import { Minimap } from './Minimap';
import { localized } from './canvas-error';
import { insertImages, isImageFile } from './image-insert';
import { isPdf } from './pdf-import/pdf-pages';
import {
  meaningTaken,
  proposedNumber,
  readMeaning,
  withMeaning,
  type FieldMeaning,
} from './fields/field-meaning';
import { FieldDialog } from './fields/FieldDialog';
import { FieldLabels } from './fields/FieldLabels';
import { fieldTarget, nameTaken, readName, withName, withoutName } from './fields/field-name';
import { loadPart } from './load-part';
import { PdfImportBoundary } from './pdf-import/PdfImportBoundary';
import { SceneStore } from './scene-store';
import { scrollToCenter } from './minimap-geometry';
import { ZOOM_STEP, coveredWidth, fitOnOpen, zoomAbout } from './zoom';
import { ViewGlide } from './view-glide';
import { isAllowedLibraryUrl, libraryAdapter, parseAddLibrary } from './library-store';
import { I18nProvider, excalidrawLangCode, createI18n, type Locale } from './i18n';
import { Toolbar, type HistoryAction, type ToolbarTool, type ZoomAction } from './Toolbar';
import { ELEMENT_DEFAULTS } from './element-style';
import { applyGridDots } from './grid-dots';
import { type LastPointer, finishEditing } from './finish-editing';
import { CsvImportError, MAX_CSV_NOTES } from './csv-import';
import { borderColor, createStickyNote, paperColor, type StickyColor } from './sticky-note';
import { storedToScene } from './sticky-dark';
import { StampLayer } from './stamping/StampLayer';
import { useStamping } from './stamping/use-stamping';
import { StickyBar } from './sticky-bar/StickyBar';
import { selectedNotes, selectionKey, type TextSize } from './sticky-bar/sticky-selection';
import { textBefore, textEdited, type TextBefore, type UserActionKind } from './user-action';
import { UserActionWatch, VIEW_ANIMATION_MS } from './user-action-watch';
import { useResolvedTheme, type CanvasTheme } from './useResolvedTheme';
import {
  CaptureUpdateAction,
  newElementWith,
  DefaultSidebar,
  Excalidraw,
  convertToExcalidrawElements,
  viewportCoordsToSceneCoords,
} from '@excalidraw/excalidraw';
import type {
  ExcalidrawElement,
  ExcalidrawTextElement,
} from '@excalidraw/excalidraw/element/types';
import '@excalidraw/excalidraw/index.css';
import '@elysion/design-tokens/tokens.css';
import './styles/excalidraw-theme.css';
import './styles/grid.css';
import './styles/toolbar.css';
import './styles/connection-points.css';
import './styles/voting.css';
import './styles/follow.css';
import './styles/comments.css';
import './styles/history.css';
import './styles/agenda.css';
import './styles/pdf-import.css';
import './styles/sticky-bar.css';
import './styles/field.css';
import './styles/stamps.css';
import type { ExcalidrawImperativeAPI, ToolType } from '@excalidraw/excalidraw/types';
import * as Y from 'yjs';
import { ExcalidrawYjsBinding } from './yjs/excalidraw-binding.js';
import type { FileStore } from './yjs/files.js';
import {
  YjsWebsocketClient,
  type BoardRole,
  type YjsConnectionStatus,
} from './yjs/YjsWebsocketClient.js';
import { OfflineWork, type OfflineState } from './yjs/offline-work.js';
import { IndexedDbImageStorage } from './yjs/waiting-image-storage.js';
import { WaitingImages } from './yjs/waiting-images.js';
import { createSessionIdentity, withHostIdentity } from './presence/identity';
import type { PresentUser } from './presence/collaborators';
import type { Awareness } from 'y-protocols/awareness';
import { PresenceSync } from './presence/presence';
import { FollowController, NOT_FOLLOWING, type FollowState } from './presence/follow';
import { FollowOverlay } from './presence/FollowOverlay';
import { fitViewport, viewportOf } from './presence/viewport';
import {
  observeKey,
  readPresenter,
  startPresenting,
  stopPresenting,
  summonEveryone,
} from './facilitation/presenter';
import {
  type TimerState,
  extendTimer,
  pauseTimer,
  resumeTimer,
  startTimer,
  stopTimer,
} from './facilitation/timer';
import { type TimerSync, observeTimer } from './facilitation/timer-sync';
import {
  type AgendaItem,
  agendaForFile,
  agendaFromFile,
  changeAgenda,
  readAgenda,
  runItem,
  runNext,
} from './facilitation/agenda';
import { AgendaPanel } from './facilitation/AgendaPanel';
import { buildAgendaPage } from './facilitation/agenda-export';
import { boardFrames, frameViewport, type BoardFrames } from './facilitation/agenda-frames';
import { type AllVotedWatch, publishVoter, watchAllVoted } from './facilitation/voting-auto-end';
import { VotingController } from './facilitation/voting-controller';
import { contentRights } from './facilitation/voting-lock';
import { dropLegacyVoting } from './facilitation/voting-legacy';
import {
  type StartOptions,
  type VotingApi,
  type VotingSnapshot,
  type VotingView,
  NO_VOTING,
} from './facilitation/voting';
import { elementLabel, votableSelection } from './facilitation/voting';
import {
  type CommentAnchor,
  type CommentThread,
  addReply,
  addThread,
  countThreads,
  deleteMessage,
  ensureComments,
  knownNames,
  type MentionNames,
  mentionsPerson,
  observeComments,
  readThreads,
  setResolved,
} from './comments/comments';
import { CommentLayer } from './comments/CommentLayer';
import { CommentPanel } from './comments/CommentPanel';
import { HistoryPanel } from './history/HistoryPanel';
import type { OpenedBoard, SnapshotApi } from './history/history';
import { buildAppendix } from './comments/appendix';
import type { Person } from './comments/mentions';

/**
 * Whether a key goes into text rather than to the canvas: typed into a field (the panels' own inputs too), into
 * Excalidraw's text editor, or part of an IME composition. The canvas's keyboard shortcuts leave such a key alone.
 */
const isTextEntry = (event: KeyboardEvent, api: ExcalidrawImperativeAPI | null): boolean =>
  event.isComposing ||
  (event.target instanceof Element &&
    event.target.closest('input, textarea, select, [contenteditable="true"]') !== null) ||
  Boolean(api?.getAppState().editingTextElement);

/** The element of this board that a link of Excalidraw's "Copy link to object" names, or `null` for any other link. */
const linkedElementId = (link: string | null): string | null => {
  if (!link) return null;
  const here = new URL(window.location.href);
  if (!URL.canParse(link, here)) return null;
  const url = new URL(link, here);
  if (url.origin !== here.origin || url.pathname !== here.pathname) return null;
  return url.searchParams.get('element');
};

export interface ImportOptions {
  replaceAgenda?: boolean;
}

/** What the host can ask the canvas to do; the element exposes these as methods. */
export interface CanvasControls {
  /** The board as the picture of its card (#729): a 480 by 300 PNG in the light theme, or `null` when the board is empty. */
  exportThumbnail(): Promise<Blob | null>;
  /** Opens Excalidraw's library sidebar, or closes it when it is open. */
  toggleLibrary(): void;
  /**
   * Resolves when the images the board shows have been loaded (nothing is being fetched or uploaded any more), or after at
   * most `timeoutMs`. For an export of a board nobody is looking at (#727): the pictures must be there before it is made.
   */
  whenSettled(timeoutMs?: number): Promise<void>;
  /** The board (or the selection) as a file, or `null` when there is nothing to export. */
  exportBoard(format: ExportFormat, options?: ExportOptions): Promise<Blob | null>;
  /** Whether the board has no element that is not deleted. */
  isEmpty(): boolean;
  /**
   * Replaces the board with the contents of an .excalidraw file; resolves with its element count. A file's agenda becomes
   * the board's; a file without one leaves it, unless `replaceAgenda` asks for the board to have none then.
   */
  importFile(file: Blob, options?: ImportOptions): Promise<number>;
  /** Opens the PDF import (#725): a dialog with the pages, then a picture in a frame per chosen page; resolves with the number of pages put on the board (0 when canceled). */
  importPdf(file: Blob): Promise<number>;
  importCsv(file: Blob): Promise<number>;
  /** Adds the contents of an .excalidraw file to the board, around the view center or beside its content; resolves with the count added. */
  insertFile(file: Blob, options?: InsertOptions): Promise<number>;
  /**
   * The shared timer (ADR 0020), for everybody on the board; each rejects on a read-only canvas and before the canvas is
   * up. The canvas keeps the state and announces it (`onTimerChange`), it does not draw the timer.
   */
  startTimer(durationMs: number): Promise<void>;
  pauseTimer(): Promise<void>;
  resumeTimer(): Promise<void>;
  extendTimer(ms: number): Promise<void>;
  stopTimer(): Promise<void>;
  /**
   * Dot voting (ADR 0029), kept by the business backend and reached through the host's `votingApi`: starting, ending and
   * clearing reject on a read-only canvas (only editors do those), and everything rejects before the canvas is up or
   * without a `votingApi`. `startVoting` rejects while a voting is open (the server says so). Viewers vote on the canvas
   * like anybody else. The canvas keeps the state and announces it (`onVotingChange`).
   */
  // The elements are the canvas's to know: those selected at the start that can take votes, and everything without any.
  startVoting(options: Omit<StartOptions, 'elementIds'>): Promise<void>;
  /** Closes the open voting: nobody can vote any more and the result is shown. A no-op when none is open. */
  endVoting(): Promise<void>;
  /** Removes the results: every closed voting, with its votes. An open voting stays. A no-op when there are none. */
  clearVotingResults(): Promise<void>;
  /** Asks the `votingApi` for the voting again; for viewers too. Without a `votingApi` nothing happens. */
  refreshVoting(): Promise<void>;
  /** Scrolls the view to an element (a result of the voting); rejects when it is not on the board. */
  scrollToElement(elementId: string): Promise<void>;
  /**
   * Follows a person (#848): this canvas shows what their window shows (fitted into its own window, through the tab of them
   * whose view changed last) until the person pans, zooms or presses Esc. Rejects when they are not on the board or have
   * not shown a view yet, and before the canvas is up. Works on a read-only canvas.
   */
  follow(userId: string): Promise<void>;
  /** Ends following a person or the presenter (what Esc does). */
  stopFollowing(): Promise<void>;
  /** Where a control of the toolbar is in the window, or `null` when it is not shown. */
  controlRect(name: ControlName): DOMRect | null;
  /** Goes back into the presentation this person stepped out of. */
  followPresenter(): Promise<void>;
  /**
   * Makes this person the presenter: everybody on the board follows them while they are on it. Editors and owners; rejects
   * on a read-only canvas, and while somebody else presents (unless the host says `can-moderate`).
   */
  startPresenting(): Promise<void>;
  /** Ends the presentation: for the presenter and an owner (`can-moderate`); a no-op when nobody presents. */
  stopPresenting(): Promise<void>;
  /** "Bring everyone to me": everybody else's view jumps once to this one, without following. Editors and owners. */
  summonEveryone(): Promise<void>;
}

export interface CanvasAppProps {
  boardId?: string;
  /**
   * Yjs sync gateway base URL (see apps/realtime's YjsGateway); the board
   * id is appended as a `?board=` query param. Defaults to a same-origin
   * `/yjs` path — production routing through Traefik isn't settled yet
   * (Feature #28), so override this once it is.
   */
  yjsServerUrl?: string;
  /**
   * The class the connection is made with instead of `WebSocket`: `LocalBoardSocket` (`local/`) runs the board without a
   * server. Read when the connection is made.
   */
  webSocketImpl?: typeof WebSocket;
  /** `light` or `dark`; follows the system preference while unset. */
  theme?: CanvasTheme;
  /** The language of the canvas' own texts and of Excalidraw's; English while unset. */
  locale?: Locale;
  /** The Yjs connection changed; also called once with `connecting` when the canvas starts. */
  onStatusChange?: (status: YjsConnectionStatus) => void;
  /**
   * An outage began or ended, or the changes made during it grew (#735): whether the connection is down after the board was
   * loaded, since when, how many changes this device holds that the board does not, and, once it is back, how many were sent.
   */
  onOfflineChange?: (state: OfflineState) => void;
  /** The realtime service began or stopped failing to save the board (#1091); only on a change. */
  onSaveStateChange?: (failing: boolean) => void;
  /**
   * The realtime service refuses this canvas because it is too old (close code 4410, ADR 0037): it does not connect again,
   * only a reload of the page helps. Called once, after `onStatusChange` and `onOfflineChange`.
   */
  onOutdated?: () => void;
  /**
   * The user switched the theme inside the canvas (Excalidraw's own toggle). Not called when the host
   * sets `theme` or the system preference changes: the host already knows about those.
   */
  onThemeChange?: (theme: CanvasTheme) => void;
  /** Called once when the canvas is ready to be controlled. */
  onControls?: (controls: CanvasControls) => void;
  /** The library sidebar opened or closed, by the host or by the user. */
  onLibraryChange?: (open: boolean) => void;
  /** The number of selected elements changed, or how many of them can take votes (`votable`). */
  onSelectionCount?: (count: number, votable: number) => void;
  /**
   * This person finished an action on the board: once per action, and never for what others, a sync, an import, undo or redo
   * changed.
   */
  onUserAction?: (kind: UserActionKind) => void;
  /** The other people on the board changed (somebody joined, left or was renamed); settled, not per pointer move. */
  onPresenceChange?: (users: PresentUser[]) => void;
  /**
   * Whom this client follows, who presents and whether this client stepped out of the presentation changed (#848). Also
   * called after the connection was made, so the host learns the state of a board it joined while somebody presents.
   */
  onFollowChange?: (state: FollowState) => void;
  /**
   * The shared timer changed, on this client or another: its state, or `null` when there is none. Also called after
   * the connection was made, so somebody who joins while a timer runs gets it.
   */
  onTimerChange?: (state: TimerState | null) => void;
  /**
   * The voting changed, on this client or another: the current voting as this person sees it (their own votes, the
   * result once it is closed), or `null`. Also called after the connection was made, so a late joiner gets it.
   */
  onVotingChange?: (view: VotingView | null) => void;
  /** The comments changed (#733): how many threads the board has and how many of them are still open. */
  onCommentsChange?: (summary: { total: number; unresolved: number }) => void;
  /** The connection to the board server failed; the canvas keeps retrying, so this is news, not the end. */
  onError?: (error: Error) => void;
  /** Something the person should be told that is not a failure of the board: the board is full, a change was too large, a library was refused. */
  onNotice?: (message: string) => void;
  /**
   * The realtime service said what this person's role is (#1076): after every (re)connect and when it changes. The host
   * decides what follows from it, e.g. `readOnly`.
   */
  onRoleChange?: (role: BoardRole) => void;
  /** Offers **Start the introduction** in the canvas menu, below Help, to a person who may edit; the host runs it. */
  introduction?: boolean;
  /** That item was chosen. */
  onIntroduction?: () => void;
  /** "Open as new board" in the History panel made a board (#847): the host navigates to it. */
  onOpenBoard?: (board: OpenedBoard) => void;
  /**
   * Asked before every connection to the board server (the first and each reconnect) for the token that goes on the
   * URL; see `YjsWebsocketClientOptions.tokenProvider` for what it may return. Without one, no token is sent.
   */
  tokenProvider?: () => Promise<string | null | undefined>;
  /**
   * How far this device's clock is from the server's, in milliseconds: the shared timer and the agenda are counted on
   * `Date.now() + clockOffsetMs`, so that everybody sees the same time left. Everything else stays on the local clock.
   */
  clockOffsetMs?: number;
  /**
   * Where the bytes of the board's images are stored (#702): an image is uploaded here when it is inserted, the shared
   * document gets a reference to it, and the other clients load it from here. Without one the images stay on this screen.
   */
  fileStore?: FileStore;
  /**
   * How the canvas reaches the board's voting on the server (ADR 0029): the host sets it together with a board that has a
   * record. Without one the voting does nothing and `startVoting` rejects.
   */
  votingApi?: VotingApi;
  /**
   * How the canvas reaches the board's versions (#846, ADR 0032): the host sets it together with a board that has a record.
   * Without one the History panel stays unavailable.
   */
  snapshotApi?: SnapshotApi;
  /**
   * The people `@` offers in a comment (#733): `{id, name}` with the identity provider's id, which is what a mention stores.
   * Asked each time the comments open. Without one only the authors of earlier comments are offered.
   */
  mentionDirectory?: () => Promise<readonly Person[]>;
  /**
   * The people matching what is typed after `@` (at least two characters, asked after a short rest): `{id, name}` as in
   * {@link mentionDirectory}. The host's own people search (the one of its Share dialog). Optional; without it only the
   * directory is offered. A failure leaves the directory's list as it is.
   */
  mentionSearch?: (query: string) => Promise<readonly Person[]>;
  /** The board's owner: may delete any comment. Everybody else deletes their own (a rule of the interface, not of the server). */
  canModerate?: boolean;
  /** An image could not be stored (the element is taken off the board again) or loaded; `message` says why. */
  onFileError?: (error: Error) => void;
  /** The server's state of the board has arrived (after every connect): what the scene shows is what the board holds. */
  onSynced?: () => void;
  /** A part of the canvas could not be loaded (#1241): the host says so and offers a reload. */
  onPartFailed?: () => void;
  /**
   * A viewer: Excalidraw's view mode, no drawing tools in the toolbar, no import and no "clear canvas". The
   * realtime service refuses a viewer's changes anyway; this is what the viewer sees instead of tools that would
   * silently do nothing.
   */
  readOnly?: boolean;
  /**
   * Whether images may be inserted (the toolbar's tool, its shortcut, paste and drop). Off by default: without a
   * `fileStore` an image would be seen by its author only and be gone after a reload. Excalidraw refuses an image
   * itself when this is off ("Images are disabled"). The host switches it on together with the `fileStore`.
   */
  imagesEnabled?: boolean;
  /** The most live elements the board holds (the `max-elements` attribute); 20,000 when not given (ADR 0026). */
  maxElements?: number;
  /** The name shown next to this user's cursor on other screens; a generated guest name when unset. */
  userName?: string;
  /** Who this user is (the identity provider's id): what the timer remembers about who started it. A per-tab id when unset. */
  userId?: string;
  /**
   * Who this user is to the host's people list (the business backend's user id), which a mention picked from it stores
   * (#1120). Without one only mentions of `userId` count as mentions of this user.
   */
  memberId?: string;
  /** The color of this user's cursor, `#rrggbb`; one picked from the palette when unset or not valid. */
  userColor?: string;
}

function defaultYjsServerUrl(): string {
  const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
  return `${protocol}//${window.location.host}/yjs`;
}

// Excalidraw only offers its own light/dark toggle when it is not given a `theme`; we always pass one
// (the host or the system decides), so the toggle has to be switched on explicitly.
/** The PDF dialog and pdf.js with it are loaded when a PDF is chosen or dropped, not with the canvas (#725). */
const PdfImportDialog = lazy(() => loadPart(() => import('./pdf-import/PdfImportDialog')));

const UI_OPTIONS = { canvasActions: { toggleTheme: true }, tools: { image: false } };
const UI_OPTIONS_WITH_IMAGES = { canvasActions: { toggleTheme: true }, tools: { image: true } };

const LIBRARY_ADAPTER = libraryAdapter();

// Excalidraw's own library: the default sidebar, on its library tab.
const LIBRARY_SIDEBAR = 'default';
const LIBRARY_TAB = 'library';

type SidePanel = 'agenda' | 'comments' | 'history';

export function CanvasApp({
  boardId = 'default',
  yjsServerUrl,
  webSocketImpl,
  theme,
  locale = 'en',
  onStatusChange,
  onOfflineChange,
  onSaveStateChange,
  onOutdated,
  onThemeChange,
  onControls,
  onLibraryChange,
  onSelectionCount,
  onUserAction,
  onPresenceChange,
  onFollowChange,
  onTimerChange,
  onVotingChange,
  onCommentsChange,
  onError,
  onNotice,
  onRoleChange,
  introduction = false,
  onIntroduction,
  onOpenBoard,
  tokenProvider,
  clockOffsetMs = 0,
  fileStore,
  votingApi,
  snapshotApi,
  mentionDirectory,
  mentionSearch,
  canModerate = false,
  onFileError,
  onSynced: onSyncedProp,
  onPartFailed,
  readOnly = false,
  imagesEnabled = false,
  maxElements,
  userName,
  userId,
  userColor,
  memberId,
}: CanvasAppProps) {
  const { t } = createI18n(locale);
  // Read by the callbacks the canvas hands to the host once, which must speak the current language.
  const tRef = useRef(t);
  tRef.current = t;
  const resolvedTheme = useResolvedTheme(theme);
  // What is shown right now: a toggle inside Excalidraw changes it, and so does a new `theme`
  // attribute or system preference (which wins over an earlier toggle).
  const [activeTheme, setActiveTheme] = useState<CanvasTheme>(resolvedTheme);
  useEffect(() => setActiveTheme(resolvedTheme), [resolvedTheme]);
  // The binding draws the sticky notes in the colors of the theme (#737): it needs the theme at its start and at every switch.
  const activeThemeRef = useRef(activeTheme);
  activeThemeRef.current = activeTheme;
  // The theme Excalidraw last reported. It lags behind `activeTheme` for a moment after the host
  // changed the attribute, so a mismatch alone does not mean the user switched it: only a change of
  // Excalidraw's own value does.
  const lastReportedTheme = useRef<CanvasTheme>(resolvedTheme);
  // Callbacks are read through refs: the connection below is created once per mount.
  const offlineCallback = useRef(onOfflineChange);
  offlineCallback.current = onOfflineChange;
  const saveStateCallback = useRef(onSaveStateChange);
  saveStateCallback.current = onSaveStateChange;
  const outdatedCallback = useRef(onOutdated);
  outdatedCallback.current = onOutdated;
  const statusCallback = useRef(onStatusChange);
  const themeCallback = useRef(onThemeChange);
  statusCallback.current = onStatusChange;
  themeCallback.current = onThemeChange;
  const controlsCallback = useRef(onControls);
  const libraryCallback = useRef(onLibraryChange);
  controlsCallback.current = onControls;
  libraryCallback.current = onLibraryChange;
  const libraryOpen = useRef(false);
  const selectionCallback = useRef(onSelectionCount);
  selectionCallback.current = onSelectionCount;
  const selectionCount = useRef({ count: 0, votable: 0 });
  const userActionCallback = useRef(onUserAction);
  userActionCallback.current = onUserAction;
  const userActionWatch = useRef<UserActionWatch | null>(null);
  /** The text that is being edited, as it was when the editing began. */
  const editedText = useRef<TextBefore | null>(null);
  const presenceCallback = useRef(onPresenceChange);
  const followCallback = useRef(onFollowChange);
  followCallback.current = onFollowChange;
  const canModerateRef = useRef(canModerate);
  canModerateRef.current = canModerate;
  const timerCallback = useRef(onTimerChange);
  timerCallback.current = onTimerChange;
  const votingCallback = useRef(onVotingChange);
  votingCallback.current = onVotingChange;
  const commentsCallback = useRef(onCommentsChange);
  commentsCallback.current = onCommentsChange;
  const mentionDirectoryRef = useRef(mentionDirectory);
  mentionDirectoryRef.current = mentionDirectory;
  const mentionSearchRef = useRef(mentionSearch);
  mentionSearchRef.current = mentionSearch;
  // One function for the life of the canvas, so that the composer's search does not start again on every render.
  const searchPeople = useCallback(
    (query: string) => Promise.resolve(mentionSearchRef.current?.(query) ?? []),
    [],
  );
  const errorCallback = useRef(onError);
  presenceCallback.current = onPresenceChange;
  errorCallback.current = onError;
  const noticeCallback = useRef(onNotice);
  noticeCallback.current = onNotice;
  const roleCallback = useRef(onRoleChange);
  roleCallback.current = onRoleChange;
  const openBoardCallback = useRef(onOpenBoard);
  openBoardCallback.current = onOpenBoard;
  const localeRef = useRef(locale);
  localeRef.current = locale;
  const tokenProviderRef = useRef(tokenProvider);
  tokenProviderRef.current = tokenProvider;
  const clockOffsetRef = useRef(clockOffsetMs);
  clockOffsetRef.current = clockOffsetMs;
  /** The server's time as far as the host knows it: what the timer and the agenda are counted on. */
  const serverNow = () => Date.now() + clockOffsetRef.current;
  const fileStoreRef = useRef(fileStore);
  fileStoreRef.current = fileStore;
  const snapshotApiRef = useRef(snapshotApi);
  snapshotApiRef.current = snapshotApi;
  const votingApiRef = useRef(votingApi);
  votingApiRef.current = votingApi;
  const fileErrorCallback = useRef(onFileError);
  fileErrorCallback.current = onFileError;
  const syncedCallback = useRef(onSyncedProp);
  syncedCallback.current = onSyncedProp;
  const readOnlyRef = useRef(readOnly);
  readOnlyRef.current = readOnly;
  const apiRef = useRef<ExcalidrawImperativeAPI | null>(null);
  // The connection and the offline store of the current document, for what runs outside the effect that makes them.
  const connectionRef = useRef<YjsWebsocketClient | null>(null);
  const offlineWorkRef = useRef<OfflineWork | null>(null);
  // The same API as a state: the library hook below has to run again when the canvas is there.
  const [excalidrawApi, setExcalidrawApi] = useState<ExcalidrawImperativeAPI | null>(null);
  // The user's library (library-store.ts): loaded when the canvas is there, and the library the user chose on the library site
  // ("Browse libraries" comes back with `#addLibrary=…`) is added to it.
  useEffect(() => {
    const api = excalidrawApi;
    if (!api) return;
    let gone = false;
    const takeUpAddress = async () => {
      const request = parseAddLibrary(window.location.hash);
      if (!request) return;
      // The address is cleaned first, so a reload does not add it again; its own path stays (`replaceState` with `#…` alone would
      // be resolved against the page's <base href>).
      const { pathname, search } = window.location;
      window.history.replaceState(window.history.state, '', `${pathname}${search}${request.rest}`);
      if (!isAllowedLibraryUrl(request.url)) {
        noticeCallback.current?.(tRef.current.libraryNotAllowed);
        return;
      }
      try {
        const response = await fetch(request.url);
        if (!response.ok) throw new Error(String(response.status));
        await api.updateLibrary({
          libraryItems: await response.blob(),
          // Asks, unless this is the page that sent the user away.
          prompt: request.token !== api.id,
          merge: true,
          defaultStatus: 'published',
          openLibraryMenu: true,
        });
      } catch {
        if (!gone) noticeCallback.current?.(tRef.current.libraryFailed);
      }
    };
    void (async () => {
      const stored = LIBRARY_ADAPTER.load();
      if (stored) await api.updateLibrary({ libraryItems: stored.libraryItems, merge: true });
      if (!gone) await takeUpAddress();
    })();
    const onHashChange = () => void takeUpAddress();
    window.addEventListener('hashchange', onHashChange);
    return () => {
      gone = true;
      window.removeEventListener('hashchange', onHashChange);
    };
  }, [excalidrawApi]);
  // Counts the times the document was replaced: the server rebuilt the board while this tab was away (ADR 0026), so the
  // tab throws its Y.Doc away and connects again with a new one (the effect below runs again), and the scene is kept.
  const [epoch, setEpoch] = useState(0);
  const maxElementsRef = useRef(maxElements);
  maxElementsRef.current = maxElements;
  // The board opens fitted into the view once, on the first sync (#954); a reconnect or a replaced document keeps the view.
  const openFitted = useRef(false);
  const bindingRef = useRef<ExcalidrawYjsBinding | null>(null);
  /** Whether Excalidraw has put its initial (empty) scene in place, which it does after it handed over its API. */
  const sceneInitialized = useRef(false);
  const presenceRef = useRef<PresenceSync | null>(null);
  const followRef = useRef<FollowController | null>(null);
  // Whom this client follows, for the frame and the pill.
  const [follow, setFollow] = useState<FollowState>(NOT_FOLLOWING);
  const docRef = useRef<Y.Doc | null>(null);
  const timerSyncRef = useRef<TimerSync | null>(null);
  const votingControllerRef = useRef<VotingController | null>(null);
  const awarenessRef = useRef<Awareness | null>(null);
  const allVotedRef = useRef<AllVotedWatch | null>(null);
  // The voting as this person sees it: what the badges and the vote mode work from (see the voting section below).
  const [voting, setVoting] = useState<VotingSnapshot>(NO_VOTING);
  const votingRef = useRef(voting);
  votingRef.current = voting;
  // `readOnly` is the role (who leads the session); this is whether the elements can be changed, which an open voting stops
  // too (#1306). What runs outside a render asks `rightsNow`.
  const rights = contentRights(readOnly, voting);
  const rightsNow = () => contentRights(readOnlyRef.current, votingRef.current);
  const refusalNow = () => rightsNow().refusal?.(tRef.current) ?? null;
  const lastPointer = useRef<LastPointer | null>(null);
  const userIdRef = useRef(userId);
  userIdRef.current = userId;
  // The panel on the right edge, one at a time; Excalidraw's library sidebar shares the edge (`showPanel`).
  const [panel, setPanel] = useState<SidePanel | null>(null);
  const panelRef = useRef(panel);
  panelRef.current = panel;
  // The width the view was last placed beside: what a panel that opens, closes or changes moves it by (#1423).
  const placedBeside = useRef(0);
  const glideRef = useRef(new ViewGlide());
  /** The width on the right that the open panel covers, measured from its element; 0 when the whole canvas is the view. */
  const coveredNow = () => {
    const root = rootRef.current;
    const open = panelRef.current && root?.querySelector(`.elysion-${panelRef.current}`);
    return root && open
      ? coveredWidth(root.getBoundingClientRect(), open.getBoundingClientRect())
      : 0;
  };
  /** Says that the view is about to be set as a whole, beside `covered` pixels: a running shift ends. */
  const placeBeside = (covered: number) => {
    glideRef.current.cancel();
    placedBeside.current = covered;
  };
  const commentsOpen = panel === 'comments';
  const historyOpen = panel === 'history';
  const agendaOpen = panel === 'agenda';
  // Comments (#733): the threads of the document, whether the next click places a comment, where a
  // new comment is being written, and the thread a marker was clicked for.
  const [threads, setThreads] = useState<CommentThread[]>([]);
  const threadsRef = useRef(threads);
  threadsRef.current = threads;
  // The agenda (#849): the items of the document, the shared timer (the panel says when it ran out), and the frames of the
  // board (only followed while the panel is open).
  const [agenda, setAgenda] = useState<AgendaItem[]>([]);
  const [timerState, setTimerState] = useState<TimerState | null>(null);
  const [frames, setFrames] = useState<BoardFrames>(() => boardFrames([], {}));
  const framesKey = useRef(frames.key);
  const [placing, setPlacing] = useState(false);
  const [pendingAnchor, setPendingAnchor] = useState<CommentAnchor | null>(null);
  const [activeThread, setActiveThread] = useState<string | null>(null);
  const [directory, setDirectory] = useState<readonly Person[]>([]);
  // The filter on the threads that mention the person (#1120): off when the panel opens, not stored. `openedThread` is the
  // thread a marker opened (or a new comment), which the filter never hides.
  const [mentionsOnly, setMentionsOnly] = useState(false);
  const [openedThread, setOpenedThread] = useState<string | null>(null);
  // Who this tab is, made once: a re-render must not make a new collaborator.
  const identityRef = useRef(createSessionIdentity());
  const identity = withHostIdentity(identityRef.current, userName, userColor, userId);
  const identityNow = useRef(identity);
  identityNow.current = identity;
  const sceneStoreRef = useRef(new SceneStore());
  const [activeTool, setActiveTool] = useState<ToolType | 'custom'>('selection');
  const [zoomPercent, setZoomPercent] = useState(100);
  // Exactly two connectable elements are selected: the Connect button is shown, and C connects them.
  const [canConnect, setCanConnect] = useState(false);
  // The element the selection means for "Field name…" (#1379), and the one its dialog is open for.
  const [fieldSelection, setFieldSelection] = useState<string | null>(null);
  const [fieldDialog, setFieldDialog] = useState<{
    id: string;
    name: string | null;
    meaning: FieldMeaning | null;
  } | null>(null);
  // "Show field names" (#1380): of this person and this visit, so not in the document and not stored.
  const [showFieldNames, setShowFieldNames] = useState(false);
  // The label that opened the dialog, which gets the focus back.
  const fieldOpener = useRef<HTMLElement | null>(null);
  // The selection when it is sticky notes only (their bar replaces Excalidraw's panel), and whether the person asked for
  // the panel with "More options" for it; another selection starts with the bar again.
  const [noteSelection, setNoteSelection] = useState<string | null>(null);
  const noteSelectionRef = useRef<string | null>(null);
  const [moreOptions, setMoreOptions] = useState(false);
  // The grid is a setting of the board (board-settings.ts, #754): everybody sees the same one. `show` draws the dots in the
  // background (grid-dots.ts), `snap` is Excalidraw's grid mode. The defaults hold until the document has synced.
  const [grid, setGrid] = useState<GridSettings>(DEFAULT_GRID);
  // The color of the next sticky note: the one used last, kept per browser (yellow at first).
  const [stickyColor, setStickyColor] = useState<StickyColor>(readStickyColor);
  const stickyColorRef = useRef(stickyColor);
  stickyColorRef.current = stickyColor;
  const gridRef = useRef(grid);
  gridRef.current = grid;
  const changeGridRef = useRef<(change: Partial<GridSettings>) => void>(() => undefined);
  const selectionOrder = useRef<SelectionOrder>(NO_SELECTION);
  const rootRef = useRef<HTMLDivElement>(null);
  // Placing a comment is a mode of its own: whichever of the two starts ends the other.
  const stamping = useStamping({
    apiRef,
    rootRef,
    allowed: rights.edit && !placing,
    mayEdit: () => rightsNow().edit,
  });
  const imagesEnabledRef = useRef(imagesEnabled);
  imagesEnabledRef.current = imagesEnabled;

  // The PDF that is being imported (#725): the dialog is shown while there is one, and the promise of `importPdf` is settled by it.
  const [pdfFile, setPdfFile] = useState<File | null>(null);
  const pdfSettle = useRef<((inserted: number) => void) | null>(null);
  const finishPdf = (inserted: number, notice?: string) => {
    userActionWatch.current?.sceneReplaced();
    setPdfFile(null);
    pdfSettle.current?.(inserted);
    pdfSettle.current = null;
    if (notice) noticeCallback.current?.(notice);
  };
  const startPdf = (file: Blob): Promise<number> => {
    const refusal = refusalNow();
    if (refusal) return Promise.reject(new Error(refusal));
    if (!imagesEnabledRef.current) return Promise.reject(new Error(tRef.current.pdfNeedsImages));
    if (pdfSettle.current) return Promise.reject(new Error(tRef.current.errorBusy));
    return new Promise<number>((resolve) => {
      pdfSettle.current = resolve;
      setPdfFile(
        file instanceof File ? file : new File([file], 'document.pdf', { type: 'application/pdf' }),
      );
    });
  };
  const startPdfRef = useRef(startPdf);
  startPdfRef.current = startPdf;

  /**
   * The API for what reads a file first and changes the board afterwards: a voting can open in between, so the change itself
   * is refused then.
   */
  const guarded = (api: ExcalidrawImperativeAPI): ExcalidrawImperativeAPI => ({
    ...api,
    updateScene: (scene) => {
      const refusal = scene.elements ? refusalNow() : null;
      if (refusal) throw new Error(refusal);
      api.updateScene(scene);
    },
  });

  /** Takes a drop or a paste away from Excalidraw while a voting is open, and says why; its own drop ignores the view mode. */
  const refuseWhileLocked = (event: Event): boolean => {
    const { locked, refusal } = rightsNow();
    if (!locked || !refusal) return false;
    event.preventDefault();
    event.stopImmediatePropagation();
    noticeCallback.current?.(refusal(tRef.current));
    return true;
  };

  /**
   * Image files dropped on the canvas or pasted into it (#724): several become a row, an SVG a PNG, and what cannot be
   * added is said. Taken before Excalidraw sees the event (capture phase) so that it does not insert the first one a second
   * time. With images off Excalidraw answers itself ("Images are disabled"); a viewer's drop is swallowed.
   */
  const takeImages = (
    event: Event,
    files: FileList | null | undefined,
    at?: { x: number; y: number },
  ) => {
    if (files?.length && refuseWhileLocked(event)) return;
    const pdf = [...(files ?? [])].find(isPdf);
    if (pdf && imagesEnabledRef.current && apiRef.current && !pdfSettle.current) {
      event.preventDefault();
      event.stopImmediatePropagation();
      if (!readOnlyRef.current) void startPdfRef.current(pdf);
      return;
    }
    const images = [...(files ?? [])].filter(isImageFile);
    const api = apiRef.current;
    if (images.length === 0 || !api || !imagesEnabledRef.current) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    if (readOnlyRef.current) return;
    void insertImages(
      {
        api: guarded(api),
        notify: (message) => noticeCallback.current?.(message),
        messages: tRef.current,
      },
      images,
      at,
    ).catch((error: unknown) =>
      noticeCallback.current?.(error instanceof Error ? error.message : String(error)),
    );
  };
  const takeImagesRef = useRef(takeImages);
  takeImagesRef.current = takeImages;
  const onDropCapture = (event: React.DragEvent) => {
    if (refuseWhileLocked(event.nativeEvent)) return;
    const api = apiRef.current;
    const point =
      api &&
      viewportCoordsToSceneCoords(
        { clientX: event.clientX, clientY: event.clientY },
        api.getAppState(),
      );
    takeImages(event.nativeEvent, event.dataTransfer.files, point ?? undefined);
  };
  // A paste goes to the focused element, which is the page's body while the canvas has the focus, so the listener is on the
  // document, in the capture phase: before Excalidraw's own (a bubbling one on the document).
  useEffect(() => {
    const onPaste = (event: ClipboardEvent) => {
      const target = event.target as HTMLElement | null;
      // A paste into a text being edited, or into a field of the page, is that field's own business.
      if (target?.closest('textarea, input, [contenteditable="true"]')) return;
      if (target !== document.body && !rootRef.current?.contains(target)) return;
      takeImagesRef.current(event, event.clipboardData?.files);
    };
    document.addEventListener('paste', onPaste, true);
    return () => document.removeEventListener('paste', onPaste, true);
  }, []);

  // What this person does (user-action-watch.ts). Before the effect below, whose first changes it hears of.
  useEffect(() => {
    if (!rootRef.current) return;
    const watch = new UserActionWatch({
      scene: () => {
        const api = apiRef.current;
        if (!api) return null;
        const { scrollX, scrollY, zoom } = api.getAppState();
        return { elements: api.getSceneElements(), view: { scrollX, scrollY, zoom: zoom.value } };
      },
      isTextEntry: (event) => isTextEntry(event, apiRef.current),
      send: (kind) => userActionCallback.current?.(kind),
    });
    userActionWatch.current = watch;
    const stop = watch.listen(rootRef.current);
    return () => {
      stop();
      userActionWatch.current = null;
    };
  }, []);

  // Connection setup lives in the effect, not render, and is re-created (not
  // just torn down) on cleanup: React StrictMode's dev-only
  // mount→cleanup→mount for effects means a render-time "create once" ref
  // guard would leave bindingRef null forever after the simulated
  // cleanup — nothing re-populates it since no second render follows.
  // boardId/yjsServerUrl/webSocketImpl deliberately aren't dependencies: connect once per
  // mount, matching how this component previously treated boardId for
  // tldraw's persistenceKey.
  useEffect(() => {
    const doc = new Y.Doc();
    docRef.current = doc;
    forgetLegacyGridSettings(); // what a browser kept of the grid before it was the board's
    setGrid(readGrid(doc));
    const stopGrid = observeGrid(doc, setGrid);
    const timerSync = observeTimer(doc, (state) => {
      setTimerState(state);
      timerCallback.current?.(state);
    });
    timerSyncRef.current = timerSync;
    setAgenda(readAgenda(doc));
    const agendaSync = observeKey(doc, () => readAgenda(doc), setAgenda);
    setThreads(readThreads(doc));
    const commentsSync = observeComments(doc, (next) => {
      setThreads(next);
      commentsCallback.current?.(countThreads(next));
    });
    // The voting lives on the server (ADR 0029): this follows it for the person, through the host's `votingApi`.
    const votingSync = new VotingController({
      api: () => votingApiRef.current,
      elements: () => apiRef.current?.getSceneElements() ?? [],
      onChange: (snapshot) => {
        const wasLocked = rightsNow().locked;
        // Before the lock holds: what the person is typing or dragging is kept as it is now.
        if (!wasLocked && contentRights(readOnlyRef.current, snapshot).locked) {
          if (apiRef.current && rootRef.current)
            finishEditing(apiRef.current, rootRef.current, lastPointer.current);
          if (pdfSettle.current)
            finishPdf(0, tRef.current.errorVotingOpen(snapshot.view?.name ?? ''));
        }
        votingRef.current = snapshot;
        setVoting(snapshot);
        votingCallback.current?.(snapshot.view);
      },
      messages: () => ({
        notReady: tRef.current.errorNotReady,
        votesPerPerson: tRef.current.errorVotesPerPerson,
        votingElements: tRef.current.errorVotingElements,
      }),
    });
    votingControllerRef.current = votingSync;
    const sceneUnsubscribe = sceneStoreRef.current.subscribe(() => votingSync.check());
    const waitingImages = new WaitingImages(boardId, new IndexedDbImageStorage());
    const binding = new ExcalidrawYjsBinding(doc, {
      fileStore: () => fileStoreRef.current,
      canWrite: () => !readOnlyRef.current,
      waitingImages,
      onRemoteElements: (elements) => userActionWatch.current?.takenOver(elements),
      onError: (error) => fileErrorCallback.current?.(error),
      messages: () => ({
        imageNotStored: tRef.current.errorImageNotStored,
        imageNotLoaded: tRef.current.errorImageNotLoaded,
        imageWaiting: tRef.current.errorImageWaiting,
      }),
      // The browser may know before the socket does that the network is gone.
      isConnected: () => navigator.onLine && (connectionRef.current?.isSynced ?? false),
      maxElements: () => maxElementsRef.current,
      onLimit: () => noticeCallback.current?.(tRef.current.boardFull),
    });
    bindingRef.current = binding;
    binding.setTheme(activeThemeRef.current);
    if (apiRef.current) {
      binding.attach(apiRef.current);
    }

    const url = new URL(yjsServerUrl ?? defaultYjsServerUrl());
    url.searchParams.set('board', boardId);
    // After a replacement the scene still holds the board as this tab knew it: once the server's state is in, write what
    // the scene has that the board lacks (the usual per-element rule decides, so nobody's newer change is overwritten).
    const replaced = epoch > 0;
    let pushed = false;
    // The document is kept on the device during an outage (#735); the client is read when it is needed.
    const connection: { client?: YjsWebsocketClient } = {};
    const offlineWork = new OfflineWork({
      doc,
      boardId,
      serverOrigin: () => connection.client,
      canWrite: () => !readOnlyRef.current,
      onChange: (state) => offlineCallback.current?.(state),
      onSaveFailingChange: (failing) => saveStateCallback.current?.(failing),
      onDiscarded: () => noticeCallback.current?.(tRef.current.offlineDiscarded),
    });
    offlineWorkRef.current = offlineWork;
    const client = new YjsWebsocketClient(url.toString(), doc, {
      onSynced: () => {
        void offlineWork.synced(connection.client?.generation ?? '');
        binding.synced();
        syncedCallback.current?.();
        // Before following starts, so that a follower's view of the target is not overwritten.
        if (!openFitted.current && apiRef.current) {
          openFitted.current = true;
          userActionWatch.current?.viewTaken();
          const api = apiRef.current;
          placeBeside(0);
          fitOnOpen({
            getSceneElements: () => api.getSceneElements(),
            scrollToContent: (target, options) =>
              api.scrollToContent(target as ReturnType<typeof api.getSceneElements>, options),
            resetView: () => {
              const { zoom } = api.getAppState();
              api.updateScene({
                appState: {
                  scrollX: 0,
                  scrollY: 0,
                  zoom: { value: 1 as typeof zoom.value },
                },
                captureUpdate: CaptureUpdateAction.NEVER,
              });
            },
          });
        }
        followRef.current?.synced();
        // The voting is the server's: ask for it (a late joiner, a reconnect). The old document key goes.
        void votingSync.refresh();
        // The map of the comments is made by those who may write, as soon as they are connected: a viewer's first comment
        // may then only add a thread to it (the realtime service refuses a viewer's creation of the map when two race).
        if (!readOnlyRef.current) ensureComments(doc);
        setThreads(readThreads(doc));
        commentsCallback.current?.(countThreads(readThreads(doc)));
        if (!readOnlyRef.current) {
          const open = dropLegacyVoting(doc);
          if (open) noticeCallback.current?.(tRef.current.legacyVotingClosed(open.name, open.top));
        }
        if (replaced && !pushed) {
          pushed = true;
          binding.pushScene();
        }
      },
      onVoting: (payload) => votingSync.handleBroadcast(payload),
      onStaleCopy: () => {
        void offlineWork.stale();
        setEpoch((value) => value + 1);
      },
      onOutdated: () => outdatedCallback.current?.(),
      onBoardFull: () => noticeCallback.current?.(tRef.current.boardFullServer),
      onRestored: (payload) => {
        const { by, at } = (payload ?? {}) as { by?: unknown; at?: unknown };
        if (typeof by !== 'string' || typeof at !== 'string' || Number.isNaN(Date.parse(at)))
          return;
        const time = new Date(at).toLocaleString(localeRef.current, {
          dateStyle: 'medium',
          timeStyle: 'short',
        });
        noticeCallback.current?.(tRef.current.restoredNotice(by, time));
      },
      onRole: (role) => roleCallback.current?.(role),
      onSaveState: (failing) => offlineWork.saveFailing(failing),
      onUpdateTooLarge: () => noticeCallback.current?.(tRef.current.updateTooLarge),
      onStatusChange: (status) => {
        statusCallback.current?.(status);
        if (status === 'disconnected') offlineWork.disconnected();
        if (status === 'connected') {
          followRef.current?.refresh();
          followCallback.current?.(followRef.current?.state ?? NOT_FOLLOWING);
        }
        // The shell learns what the board's timer is once the connection is up, also when there is none.
        if (status === 'connected') {
          timerSync.emit();
          votingSync.emit();
        }
      },
      onError: (error) => errorCallback.current?.(error),
      WebSocketImpl: webSocketImpl,
      // Read at every connect, so a provider the host sets later (after the element started) is used for the next
      // attempt; none set: no token (a gateway without authentication).
      tokenProvider: () => tokenProviderRef.current?.() ?? Promise.resolve(undefined),
    });

    connection.client = client;
    connectionRef.current = client;

    const presence = new PresenceSync(
      client.awareness,
      identityNow.current,
      () => apiRef.current,
      (users) => presenceCallback.current?.(users),
    );
    presenceRef.current = presence;

    // Following a person or the presenter, and the jump of "bring everyone to me" (#848).
    const followController = new FollowController({
      awareness: client.awareness,
      doc,
      api: () => apiRef.current,
      me: () => identityNow.current.id,
      canWrite: () => !readOnlyRef.current,
      onChange: (state) => {
        setFollow(state);
        followCallback.current?.(state);
      },
      onShow: (view, covered) => {
        placeBeside(covered);
        userActionWatch.current?.viewTaken(view);
      },
      covered: coveredNow,
    });
    followRef.current = followController;

    // Who this client is for a voting, and the watch that ends it once everybody present has used all their votes.
    // After the presence sync, which sets the awareness state as a whole.
    awarenessRef.current = client.awareness;
    publishVoter(client.awareness, voterState());
    const allVotedWatch = watchAllVoted(
      client.awareness,
      () => {
        const open = votingSync.current;
        return open && open.status === 'open' ? open : null;
      },
      () => !readOnlyRef.current,
      () => void votingSync.end().catch(() => undefined),
    );
    allVotedRef.current = allVotedWatch;

    return () => {
      stopGrid();
      timerSync.destroy();
      agendaSync.destroy();
      commentsSync.destroy();
      timerSyncRef.current = null;
      sceneUnsubscribe();
      votingSync.destroy();
      votingControllerRef.current = null;
      allVotedWatch.destroy();
      allVotedRef.current = null;
      awarenessRef.current = null;
      docRef.current = null;
      followController.destroy();
      followRef.current = null;
      setFollow(NOT_FOLLOWING);
      presence.destroy();
      presenceRef.current = null;
      client.destroy();
      connectionRef.current = null;
      offlineWorkRef.current = null;
      offlineWork.destroy();
      binding.destroy();
      waitingImages.destroy();
      bindingRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [epoch]);

  // The others learn who this client is for a voting, and how many votes it has placed in it, when that changes.
  useEffect(() => {
    const awareness = awarenessRef.current;
    if (!awareness) return;
    publishVoter(awareness, voterState());
    allVotedRef.current?.check();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [userId, readOnly, voting]);

  // A canvas that becomes writable after its first sync (the role was read late) does now what a writer does on a sync:
  // brings back the work and the images kept on the device (#735, #1151) and makes the map of the comments. The map only while the board is
  // synced: one made during an outage can replace a map others commented on meanwhile; the next sync makes it.
  useEffect(() => {
    if (readOnly || connectionRef.current?.generation === undefined) return;
    void offlineWorkRef.current?.writable();
    bindingRef.current?.writable();
    if (docRef.current && connectionRef.current.isSynced) ensureComments(docRef.current);
  }, [readOnly]);

  // A switch of the theme (the host's attribute, the system, Excalidraw's own toggle) maps the sticky notes of the scene again.
  useEffect(() => {
    bindingRef.current?.setTheme(activeTheme);
  }, [activeTheme]);

  // The host changed the name or color after the canvas started.
  useEffect(() => {
    presenceRef.current?.identityChanged(identityNow.current);
  }, [identity.id, identity.name, identity.color]);

  // Esc ends following (#848): of a person, or of the presenter, whom anybody may step out of.
  const following = follow.following !== null;
  useEffect(() => {
    if (!following) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') followRef.current?.stop();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [following]);

  /** Runs a change of the board's shared state (the timer); rejects when the canvas is read-only or not up, or when the change is invalid. */
  const timerCommand = (run: (doc: Y.Doc) => unknown): Promise<void> => {
    if (readOnlyRef.current) return Promise.reject(new Error(tRef.current.errorReadOnly));
    const doc = docRef.current;
    if (!doc) return Promise.reject(new Error(tRef.current.errorNotReady));
    try {
      run(doc);
      return Promise.resolve();
    } catch (error) {
      return Promise.reject(localized(error, tRef.current));
    }
  };

  /** What this client tells the others for a voting: who it is and how many votes it has placed. */
  const voterState = () => ({
    id: userIdRef.current ?? identityNow.current.id,
    votingId: votingRef.current.openSessionId,
    votes: votingRef.current.view?.myVotes ?? 0,
  });

  /** A vote for an element in the open voting; the server decides (no vote left, closed) and the badges follow its answer. */
  const voteFor = (elementId: string) => void votingControllerRef.current?.vote(elementId);
  const retractFor = (elementId: string) => void votingControllerRef.current?.retract(elementId);

  /** A command of the facilitator to the voting: editors only, and only with a host that gave a `votingApi`. */
  const votingCommand = (run: (voting: VotingController) => Promise<void>): Promise<void> => {
    if (readOnlyRef.current) return Promise.reject(new Error(tRef.current.errorReadOnly));
    const controller = votingControllerRef.current;
    if (!controller || !votingApiRef.current)
      return Promise.reject(new Error(tRef.current.errorNotReady));
    return run(controller);
  };

  /** Who writes a comment: the host's user id (what a mention and the delete rule go by), else the tab's own. */
  const commentAuthor = () => ({
    id: userIdRef.current ?? identityNow.current.id,
    name: identityNow.current.name,
  });

  /** What a thread hangs on, in words; `null` when its element is gone. */
  const describeAnchor = (anchor: CommentAnchor): string | null => {
    if (!('elementId' in anchor)) return tRef.current.commentOnPoint;
    const all = apiRef.current?.getSceneElements() ?? [];
    const element = all.find((candidate) => candidate.id === anchor.elementId);
    return element ? elementLabel(element, all) : null;
  };

  const commentDoc = (): Y.Doc => {
    const doc = docRef.current;
    if (!doc) throw new Error(tRef.current.errorNotReady);
    return doc;
  };
  const startComment = (text: string, names: MentionNames) => {
    const anchor = pendingAnchor;
    if (!anchor) throw new Error(tRef.current.errorNotReady);
    const id = addThread(commentDoc(), anchor, text, commentAuthor(), Date.now(), names);
    setOpenedThread(id);
    setPendingAnchor(null);
    setActiveThread(id);
  };
  const replyToThread = (threadId: string, text: string, names: MentionNames) =>
    addReply(commentDoc(), threadId, text, commentAuthor(), Date.now(), names);
  const resolveThread = (threadId: string, resolved: boolean) =>
    setResolved(commentDoc(), threadId, resolved, commentAuthor());
  const deleteComment = (threadId: string, messageId: string) =>
    void deleteMessage(commentDoc(), threadId, messageId);

  /**
   * Which panel is on the right edge: the one before it closes, opening one closes the library sidebar too, and a comment
   * that was being placed is given up. `null` leaves the sidebar as it is: that is how the sidebar itself opens.
   */
  const showPanel = (next: SidePanel | null) => {
    panelRef.current = next;
    setPanel(next);
    setPlacing(false);
    setPendingAnchor(null);
    if (next) apiRef.current?.toggleSidebar({ name: LIBRARY_SIDEBAR, force: false });
  };
  // The free area left of the panel counts as the view: what was in the middle stays in the middle of it. Not while
  // following somebody, whose view it is. In a layout effect: the panel is there to be measured.
  useLayoutEffect(() => {
    const api = apiRef.current;
    if (!api || followRef.current?.state.following) return;
    const covered = coveredNow();
    const delta = covered - placedBeside.current;
    if (delta === 0) return;
    placedBeside.current = covered;
    const animate = !window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    userActionWatch.current?.viewTaken(null, animate ? VIEW_ANIMATION_MS : 0);
    glideRef.current.move(api, delta, animate);
  }, [panel]);
  useEffect(() => {
    const glide = glideRef.current;
    return () => glide.cancel();
  }, []);
  /** Brings an element to the middle of the free area; the zoom stays. */
  const showElement = (api: ExcalidrawImperativeAPI, target: ExcalidrawElement) => {
    const covered = coveredNow();
    placeBeside(covered);
    userActionWatch.current?.viewTaken(null, VIEW_ANIMATION_MS);
    glideRef.current.hold();
    if (covered === 0) {
      api.scrollToContent(target, { fitToViewport: false, animate: true });
      return;
    }
    // Excalidraw takes the offsets only when it fits: fitting between the zoom and the zoom only centers.
    const zoom = api.getAppState().zoom.value;
    api.scrollToContent(target, {
      fitToContent: true,
      minZoom: zoom,
      maxZoom: zoom,
      canvasOffsets: { right: covered },
      animate: true,
    });
  };
  /** Opens the comments with the tool armed, or closes them. */
  const toggleComments = () => {
    if (commentsOpen) {
      showPanel(null);
      return;
    }
    openComments(null);
  };
  const openComments = (threadId: string | null) => {
    showPanel('comments');
    if (!commentsOpen) setMentionsOnly(false);
    setOpenedThread(threadId);
    setActiveThread(threadId);
    setPlacing(threadId === null);
    // The people to offer for `@`, asked for each time the panel opens (members change).
    void Promise.resolve(mentionDirectoryRef.current?.())
      .then((people) => setDirectory(people ?? []))
      .catch(() => setDirectory([]));
  };
  /** Opens or closes the History panel (#846). */
  const toggleHistory = () => {
    if (!snapshotApiRef.current) return;
    showPanel(panelRef.current === 'history' ? null : 'history');
  };
  const toggleHistoryRef = useRef(toggleHistory);
  toggleHistoryRef.current = toggleHistory;
  // Alt+H opens the history. `code`, not `key`: with Option held a Mac types another character. Like the grid shortcut it is
  // the canvas's only when the focus is on the page body or inside the canvas, and like it it is caught in the capture
  // phase: once a shape was drawn the focus is on Excalidraw's container, whose key handler stops the key from bubbling.
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.code !== 'KeyH' || !event.altKey || event.ctrlKey || event.metaKey) return;
      if (event.repeat || event.defaultPrevented) return;
      const target = event.target as Node | null;
      if (target !== document.body && !rootRef.current?.contains(target)) return;
      // Not while typing: a version name in the History panel, a text being edited, an IME composition.
      if (isTextEntry(event, apiRef.current)) return;
      event.preventDefault();
      event.stopPropagation();
      toggleHistoryRef.current();
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, []);
  /** Opens or closes the agenda (#849). */
  const toggleAgenda = () => {
    const api = apiRef.current;
    const opening = panelRef.current !== 'agenda';
    if (opening && api) {
      readFramesOf(api.getSceneElements(), api.getAppState().selectedElementIds);
    }
    showPanel(opening ? 'agenda' : null);
  };
  const toggleAgendaRef = useRef(toggleAgenda);
  toggleAgendaRef.current = toggleAgenda;
  // Alt+A opens the agenda, caught like Alt+H (above) and for the same reasons; Excalidraw has no Alt+A of its own.
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.code !== 'KeyA' || !event.altKey || event.ctrlKey || event.metaKey) return;
      if (event.shiftKey || event.repeat || event.defaultPrevented) return;
      const target = event.target as Node | null;
      if (target !== document.body && !rootRef.current?.contains(target)) return;
      if (isTextEntry(event, apiRef.current)) return;
      event.preventDefault();
      event.stopPropagation();
      toggleAgendaRef.current();
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, []);
  /** The frames of the board and the selected one, for the agenda panel; its state changes only when they do. */
  const readFramesOf = (
    elements: Parameters<typeof boardFrames>[0],
    selectedIds: Readonly<Record<string, boolean>>,
  ) => {
    const next = boardFrames(elements, selectedIds);
    if (next.key === framesKey.current) return;
    framesKey.current = next.key;
    setFrames(next);
  };

  /** Who starts the timer of an agenda item: the host's user id, else the tab's own. */
  const timerStarter = () => ({
    id: userIdRef.current ?? identityNow.current.id,
    name: identityNow.current.name,
  });
  /**
   * Brings everybody to an item's frame (#849): this view is fitted to the frame and the others jump to it once through
   * "Bring everyone to me" (#848), without following. Nothing happens for an item without a frame or whose frame is gone.
   */
  const bringToFrame = (doc: Y.Doc, frameId: string | null) => {
    const api = apiRef.current;
    if (!api || !frameId) return;
    const frame = api.getSceneElements().find((element) => element.id === frameId);
    const target = frame ? frameViewport(frame) : null;
    if (!target) return;
    if (followRef.current?.state.following) followRef.current.stop();
    const { width, height, zoom } = api.getAppState();
    const covered = coveredNow();
    const view = fitViewport(target, { width: width - covered, height });
    placeBeside(covered);
    userActionWatch.current?.viewTaken(view);
    api.updateScene({
      appState: {
        scrollX: view.scrollX,
        scrollY: view.scrollY,
        zoom: { value: view.zoom as typeof zoom.value },
      },
      captureUpdate: CaptureUpdateAction.NEVER,
    });
    summonEveryone(doc, identityNow.current.id, target);
  };
  /** A change of the agenda by an editor; a failure (a read-only board, a full list) is told as a notice. */
  const agendaCommand = (run: (doc: Y.Doc) => void) =>
    void timerCommand(run).catch((error: unknown) =>
      noticeCallback.current?.(error instanceof Error ? error.message : String(error)),
    );
  const changeAgendaItems = (change: (items: AgendaItem[]) => AgendaItem[]) =>
    agendaCommand((doc) => void changeAgenda(doc, change));
  const startAgendaItem = (id: string) =>
    agendaCommand((doc) =>
      bringToFrame(doc, runItem(doc, id, timerStarter(), serverNow())?.frameId ?? null),
    );
  const nextAgendaItem = () =>
    agendaCommand((doc) =>
      bringToFrame(doc, runNext(doc, timerStarter(), serverNow())?.frameId ?? null),
    );

  const describeAnchorRef = useRef(describeAnchor);
  describeAnchorRef.current = describeAnchor;
  const toggleCommentsRef = useRef(toggleComments);
  toggleCommentsRef.current = toggleComments;
  const placeComment = (anchor: CommentAnchor) => {
    setPendingAnchor(anchor);
    setPlacing(false);
    setActiveThread(null);
  };
  /** Pans the view to what a thread hangs on. */
  const showThread = (threadId: string) => {
    const thread = threadsRef.current.find((candidate) => candidate.id === threadId);
    const api = apiRef.current;
    if (!thread || !api) return;
    setActiveThread(threadId);
    if ('elementId' in thread.anchor) {
      const id = thread.anchor.elementId;
      const target = api.getSceneElements().find((element) => element.id === id);
      if (target) showElement(api, target);
    } else {
      const covered = coveredNow();
      placeBeside(covered);
      userActionWatch.current?.viewTaken(null, VIEW_ANIMATION_MS);
      panTo(thread.anchor, covered);
    }
  };
  // The filter turns off when it would hide the thread that was opened.
  useEffect(() => {
    if (!mentionsOnly || !openedThread) return;
    const thread = threads.find((candidate) => candidate.id === openedThread);
    const ids = [userId ?? identityNow.current.id, ...(memberId ? [memberId] : [])];
    if (thread && !mentionsPerson(thread, ids)) setMentionsOnly(false);
  }, [mentionsOnly, openedThread, threads, userId, memberId]);
  // Escape leaves the tool.
  useEffect(() => {
    if (!placing) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setPlacing(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [placing]);
  const commentNames = knownNames(threads, directory);
  // The host's list first; an author or a name kept with a mention who is not on it by name is added (a person has one id
  // in the host's list and another as an author, and should be offered once).
  const commentPeople: Person[] = [...directory];
  for (const [id, name] of commentNames) {
    if (!commentPeople.some((person) => person.name === name)) commentPeople.push({ id, name });
  }

  const panTo = (center: { x: number; y: number }, covered = 0) => {
    const snapshot = sceneStoreRef.current.get();
    if (!snapshot) return;
    apiRef.current?.updateScene({
      appState: scrollToCenter(center, { ...snapshot, width: snapshot.width - covered }),
      captureUpdate: CaptureUpdateAction.NEVER,
    });
  };

  /** Zooms about the middle of the view, so what is in the middle stays there. */
  const zoomTo = (value: number) => {
    const api = apiRef.current;
    if (!api) return;
    const { scrollX, scrollY, zoom, width, height } = api.getAppState();
    const next = zoomAbout({ scrollX, scrollY, zoom: zoom.value, width, height }, value);
    api.updateScene({
      appState: {
        zoom: { value: next.zoom as typeof zoom.value },
        scrollX: next.scrollX,
        scrollY: next.scrollY,
      },
      captureUpdate: CaptureUpdateAction.NEVER,
    });
  };

  const onZoom = (action: ZoomAction) => {
    const api = apiRef.current;
    if (!api) return;
    const current = api.getAppState().zoom.value;
    if (action === 'in') zoomTo(current + ZOOM_STEP);
    else if (action === 'out') zoomTo(current - ZOOM_STEP);
    else if (action === 'reset') zoomTo(1);
    else {
      const elements = api.getSceneElements();
      if (elements.length === 0) zoomTo(1);
      else {
        const covered = coveredNow();
        placeBeside(covered);
        userActionWatch.current?.viewAnimates();
        glideRef.current.hold();
        api.scrollToContent(elements, {
          fitToViewport: true,
          viewportZoomFactor: 0.9,
          animate: true,
          ...(covered > 0 && { canvasOffsets: { right: covered } }),
        });
      }
    }
  };

  /**
   * Undo and redo have no public API in Excalidraw 0.18, so the toolbar presses the shortcut on the
   * canvas: its own handler then does exactly what the keyboard does (and keeps the history in one place).
   */
  const onHistory = (action: HistoryAction) => {
    const target = rootRef.current?.querySelector<HTMLElement>('.excalidraw');
    if (!target) return;
    target.focus({ preventScroll: true });
    target.dispatchEvent(
      new KeyboardEvent('keydown', {
        key: 'z',
        code: 'KeyZ',
        // Excalidraw reads Ctrl or Cmd depending on the platform; sending both is correct on each.
        ctrlKey: true,
        metaKey: true,
        shiftKey: action === 'redo',
        bubbles: true,
        cancelable: true,
      }),
    );
  };

  /** Connects the two selected elements (the button and the key C): first picked to second picked, else left to right. */
  const connectSelection = () => {
    const api = apiRef.current;
    if (!api || !rightsNow().edit) return;
    const elements = api.getSceneElements();
    const pair = connectableSelection(elements, api.getAppState().selectedElementIds);
    if (!pair) return;
    const { ids, known } = selectionOrder.current;
    const picked = known ? [...pair].sort((a, b) => ids.indexOf(a.id) - ids.indexOf(b.id)) : pair;
    const { source, target } = connectorDirection(picked[0], picked[1], known);
    const existing = findConnector(elements, source.id, target.id);
    if (existing) {
      // Already connected this way: no second connector, the existing one is selected.
      api.updateScene({
        appState: { selectedElementIds: { [existing.id]: true } },
        captureUpdate: CaptureUpdateAction.NEVER,
      });
      return;
    }
    commitConnector(api, createConnector(elements, source.id, target.id));
  };
  const connectSelectionRef = useRef(connectSelection);
  connectSelectionRef.current = connectSelection;

  // The keys C (connect the two selected elements) and N (a sticky note in the current color). Not with a modifier
  // (Ctrl+C is copy), not while typing, and not while a text is being edited. `addSticky` is defined further down.
  const addStickyRef = useRef<(color: StickyColor) => void>(() => {});
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const key = event.key.toLowerCase();
      if ((key !== 'c' && key !== 'n') || event.ctrlKey || event.metaKey || event.altKey) return;
      if (event.repeat || event.defaultPrevented) return;
      if (isTextEntry(event, apiRef.current)) return;
      if (key === 'c') {
        // C connects two selected elements; with nothing to connect it opens the comments (#733).
        const api = apiRef.current;
        const connectable =
          rightsNow().edit &&
          api &&
          connectableSelection(api.getSceneElements(), api.getAppState().selectedElementIds) !==
            null;
        if (connectable) connectSelectionRef.current();
        else toggleCommentsRef.current();
      } else if (rightsNow().edit) addStickyRef.current(stickyColorRef.current);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  // Object snapping is Excalidraw state, not a controlled prop: the setting is put into it when it changes (and for a viewer's
  // canvas it is off), and `onChange` puts it back when Excalidraw's own Alt+S or menu item changed it.
  const guidesOn = grid.guides && !readOnly;
  const guidesOnRef = useRef(guidesOn);
  guidesOnRef.current = guidesOn;
  useEffect(() => {
    apiRef.current?.updateScene({
      appState: { objectsSnapModeEnabled: guidesOn },
      captureUpdate: CaptureUpdateAction.NEVER,
    });
  }, [guidesOn]);
  // The dots and Excalidraw's grid size follow the setting, whoever changed it.
  useEffect(() => {
    const api = apiRef.current;
    if (!api) return;
    api.updateScene({
      appState: { gridSize: grid.size },
      captureUpdate: CaptureUpdateAction.NEVER,
    });
    const state = api.getAppState();
    if (rootRef.current) {
      applyGridDots(rootRef.current, {
        zoom: state.zoom.value,
        scrollX: state.scrollX,
        scrollY: state.scrollY,
        size: grid.size,
      });
    }
  }, [grid.size]);
  // Excalidraw's own shortcut for its grid (Ctrl+') toggles the dots here: its line grid is switched off in the build
  // (vite-plugin-excalidraw-no-grid.ts) and its grid mode means snapping. Caught before Excalidraw sees it.
  useEffect(() => {
    // Excalidraw listens on the document, so this is on the window, in the capture phase; a key typed into another
    // field of the page (a dialog of the shell, a text box) is not the canvas's.
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "'" || !(event.ctrlKey || event.metaKey) || event.altKey) return;
      const target = event.target as Node | null;
      if (target !== document.body && !rootRef.current?.contains(target)) return;
      event.preventDefault();
      event.stopPropagation();
      changeGridRef.current({ show: !gridRef.current.show });
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, []);

  /** A change of the grid goes into the document (editors only); every client, this one too, takes it from there. */
  const changeGrid = (change: Partial<GridSettings>) => {
    const doc = docRef.current;
    if (doc && !readOnlyRef.current) writeGrid(doc, change);
  };
  changeGridRef.current = changeGrid;
  const setGridShown = (show: boolean) => changeGrid({ show });
  const setGridSize = (size: GridSize) => changeGrid({ size });

  /** Presses a key on the canvas, for what Excalidraw offers only as a shortcut (undo, the help dialog). */
  const pressKey = (init: KeyboardEventInit) => {
    const target = rootRef.current?.querySelector<HTMLElement>('.excalidraw');
    if (!target) return;
    target.focus({ preventScroll: true });
    target.dispatchEvent(
      new KeyboardEvent('keydown', { ...init, bubbles: true, cancelable: true }),
    );
  };

  /** Removes everything from the board, as tombstones (a sync-safe delete), in one undo step. */
  const clearBoard = () => {
    const api = apiRef.current;
    if (!api || !rightsNow().edit) return;
    api.updateScene({
      elements: clearScene(api.getSceneElementsIncludingDeleted()),
      appState: { selectedElementIds: {} },
      captureUpdate: CaptureUpdateAction.IMMEDIATELY,
    });
  };

  const openFieldName = (id: string | null, opener: HTMLElement | null = null) => {
    const elements = apiRef.current?.getSceneElements();
    const element = elements?.find((candidate) => candidate.id === id);
    if (!element) return;
    fieldOpener.current = opener;
    setFieldDialog({ id: element.id, name: readName(element), meaning: readMeaning(element) });
  };

  const closeFieldName = () => {
    setFieldDialog(null);
    const opener = fieldOpener.current;
    const back = opener?.isConnected
      ? opener
      : rootRef.current?.querySelector<HTMLElement>('.excalidraw');
    back?.focus({ preventScroll: true });
  };

  /** Writes the custom data of the dialog's element as one undo step; answers why it did not, or `null`. */
  const writeField = (
    change: (customData: ExcalidrawElement['customData']) => ExcalidrawElement['customData'],
  ): string | null => {
    const api = apiRef.current;
    if (!api || !fieldDialog) return t.errorNotReady;
    const refusal = refusalNow();
    if (refusal) return refusal;
    const elements = api.getSceneElementsIncludingDeleted();
    const element = elements.find((candidate) => candidate.id === fieldDialog.id);
    if (!element || element.isDeleted) return t.fieldGone;
    const customData = change(element.customData);
    if (customData !== element.customData) {
      api.updateScene({
        elements: elements.map((other) =>
          // Forced: Excalidraw takes an `undefined` for no change, and the last key may just have gone.
          other === element ? newElementWith(other, { customData }, true) : other,
        ),
        captureUpdate: CaptureUpdateAction.IMMEDIATELY,
      });
    }
    closeFieldName();
    return null;
  };

  const menuItems: CanvasMenuItem[] = [
    { type: 'heading', label: t.menuView },
    {
      type: 'check',
      id: 'grid-show',
      label: t.menuShowGrid,
      checked: grid.show,
      disabled: readOnly,
      onSelect: () => setGridShown(!grid.show),
    },
    {
      type: 'check',
      id: 'grid-snap',
      label: t.menuSnapToGrid,
      checked: grid.snap,
      disabled: readOnly,
      onSelect: () => changeGrid({ snap: !grid.snap }),
    },
    {
      type: 'check',
      id: 'snap-objects',
      label: t.menuSnapToObjects,
      checked: grid.guides,
      disabled: readOnly,
      onSelect: () => changeGrid({ guides: !grid.guides }),
    },
    {
      type: 'check',
      id: 'field-names',
      label: t.menuShowFieldNames,
      checked: showFieldNames,
      onSelect: () => setShowFieldNames(!showFieldNames),
    },
    // The grid belongs to the board: a viewer sees it and does not change it.
    { type: 'heading', label: readOnly ? t.menuGridSizeReadOnly : t.menuGridSize },
    ...GRID_SIZES.map((size) => ({
      type: 'radio' as const,
      id: `grid-size-${size}`,
      label: t.menuGridSizeOption(size),
      checked: grid.size === size,
      disabled: readOnly,
      keepOpen: true,
      onSelect: () => setGridSize(size),
    })),
    { type: 'heading', label: t.menuCanvas },
    ...(readOnly
      ? []
      : [
          {
            type: 'item' as const,
            id: 'field-name',
            label: t.menuFieldName,
            disabled: !rights.edit || fieldSelection === null,
            note: rights.locked
              ? rights.refusal?.(t)
              : fieldSelection === null
                ? t.fieldSelectOne
                : undefined,
            onSelect: () => openFieldName(fieldSelection),
          },
        ]),
    {
      type: 'item',
      id: 'help',
      label: t.menuHelp,
      hint: '?',
      onSelect: () => pressKey({ key: '?', code: 'Slash', shiftKey: true }),
    },
    ...(introduction && !readOnly
      ? [
          {
            type: 'item' as const,
            id: 'introduction',
            label: t.menuIntroduction,
            // Its first step adds a note, which an open voting does not allow.
            disabled: rights.locked,
            onSelect: () => onIntroduction?.(),
          },
        ]
      : []),
    ...(readOnly
      ? []
      : [
          {
            type: 'item' as const,
            id: 'clear',
            label: t.menuClear,
            danger: true,
            disabled: !rights.edit,
            onSelect: clearBoard,
            confirm: {
              message: t.clearMessage,
              accept: t.clearAccept,
              decline: t.clearDecline,
            },
          },
        ]),
  ];

  /** Paper and border of all selected notes in one color, as one undo step, in the colors the scene of this theme carries. */
  const recolorNotes = (color: StickyColor) => {
    const api = apiRef.current;
    if (!api || !rightsNow().edit) return;
    const elements = api.getSceneElementsIncludingDeleted();
    const notes = selectedNotes(elements, api.getAppState().selectedElementIds);
    if (!notes) return;
    const ids = new Set(notes.map((note) => note.element.id));
    const scene = (stored: string) =>
      activeThemeRef.current === 'dark' ? storedToScene(stored) : stored;
    const backgroundColor = scene(paperColor(color));
    const strokeColor = scene(borderColor(color));
    api.updateScene({
      elements: elements.map((element) =>
        ids.has(element.id) ? newElementWith(element, { backgroundColor, strokeColor }) : element,
      ),
      captureUpdate: CaptureUpdateAction.IMMEDIATELY,
    });
  };

  /**
   * The text of all selected notes in one size, as one undo step. Excalidraw's own way to lay out the text of a shape
   * (`convertToExcalidrawElements`, which measures like the panel does) gives the new lines and place; a note whose text
   * does not fit grows.
   */
  const resizeNoteText = ({ fontSize }: TextSize) => {
    const api = apiRef.current;
    if (!api || !rightsNow().edit) return;
    const elements = api.getSceneElementsIncludingDeleted();
    const notes = selectedNotes(elements, api.getAppState().selectedElementIds);
    if (!notes) return;
    const cards = new Map(notes.map((note) => [note.element.id, note.element]));
    const changed = new Map<string, ExcalidrawElement>();
    for (const text of elements) {
      if (text.type !== 'text' || text.isDeleted || !text.containerId) continue;
      const card = cards.get(text.containerId);
      if (!card || text.fontSize === fontSize) continue;
      // Nothing to lay out, and Excalidraw makes no text element for an empty label. A text is empty while somebody
      // else clears it to type another one.
      if (!text.originalText) {
        changed.set(text.id, newElementWith(text, { fontSize }));
        continue;
      }
      const { id, x, y, width, height, angle } = card;
      const { fontFamily, lineHeight, textAlign, verticalAlign } = text;
      // A variable, not a literal: the library's type of a label leaves out `lineHeight`, which it does take.
      const label = {
        text: text.originalText,
        fontSize,
        fontFamily,
        lineHeight,
        textAlign,
        verticalAlign,
      };
      // The id is kept: Excalidraw remembers the height of a shape by it while its text is edited.
      const [box, laidText] = convertToExcalidrawElements(
        [{ type: 'rectangle', id, x, y, width, height, angle, label }],
        { regenerateIds: false },
      );
      const laid = laidText as ExcalidrawTextElement;
      changed.set(id, newElementWith(card, { width: box.width, height: box.height }));
      changed.set(
        text.id,
        newElementWith(text, {
          fontSize,
          text: laid.text,
          x: laid.x,
          y: laid.y,
          width: laid.width,
          height: laid.height,
        }),
      );
    }
    if (changed.size === 0) return;
    api.updateScene({
      elements: elements.map((element) => changed.get(element.id) ?? element),
      captureUpdate: CaptureUpdateAction.IMMEDIATELY,
    });
  };

  // Duplicate and Delete go the way of their keys, so that Excalidraw keeps its rules for bindings, groups and selection.
  // `pressKey` focuses the canvas first, where the keyboard stays after the bar is gone.
  const duplicateNotes = () => {
    if (!rightsNow().edit) return;
    // Excalidraw reads Ctrl or Cmd depending on the platform; sending both is correct on each.
    pressKey({ key: 'd', code: 'KeyD', ctrlKey: true, metaKey: true });
  };
  const deleteNotes = () => {
    if (rightsNow().edit) pressKey({ key: 'Delete', code: 'Delete' });
  };

  /** Excalidraw's panel for this selection; the keyboard goes back to the canvas, from where Tab reaches the panel. */
  const showMoreOptions = () => {
    setMoreOptions(true);
    // The compact layout of Excalidraw renders its panel only while it is opened; its own container tells that layout
    // apart, as in styles/toolbar.css.
    if (rootRef.current?.querySelector('.mobile-misc-tools-container'))
      apiRef.current?.updateScene({ appState: { openMenu: 'shape' } });
    rootRef.current?.querySelector<HTMLElement>('.excalidraw')?.focus({ preventScroll: true });
  };

  const addSticky = (color: StickyColor) => {
    const api = apiRef.current;
    if (!api || !rightsNow().edit) return;
    setStickyColor(color);
    writeStickyColor(color);
    const { scrollX, scrollY, zoom, width, height } = api.getAppState();
    const center = {
      x: width / 2 / zoom.value - scrollX,
      y: height / 2 / zoom.value - scrollY,
    };
    const note = createStickyNote(color, center);
    api.updateScene({
      elements: [...api.getSceneElementsIncludingDeleted(), ...note],
      appState: { selectedElementIds: { [note[0].id]: true } },
      captureUpdate: CaptureUpdateAction.IMMEDIATELY,
    });
    api.setActiveTool({ type: 'selection' });
  };

  addStickyRef.current = addSticky;

  return (
    <I18nProvider locale={locale}>
      <div
        ref={rootRef}
        className={
          noteSelection !== null && !moreOptions && rights.edit
            ? 'elysion-canvas elysion-canvas--sticky-bar'
            : 'elysion-canvas'
        }
        onDropCapture={onDropCapture}
        onPointerDownCapture={(event) => (lastPointer.current = event.nativeEvent)}
        onPointerMoveCapture={(event) => (lastPointer.current = event.nativeEvent)}
        data-theme={activeTheme}
        data-grid={grid.show ? 'dots' : undefined}
        data-comment-mode={placing ? '' : undefined}
        style={{ position: 'absolute', inset: 0 }}
      >
        {pdfFile && excalidrawApi && (
          <PdfImportBoundary
            onPartFailed={() => {
              finishPdf(0);
              onPartFailed?.();
            }}
          >
            <Suspense fallback={null}>
              <PdfImportDialog
                file={pdfFile}
                api={excalidrawApi}
                onDone={finishPdf}
                onPartFailed={() => onPartFailed?.()}
              />
            </Suspense>
          </PdfImportBoundary>
        )}
        {fieldDialog && (
          <FieldDialog
            name={fieldDialog.name}
            taken={(name) =>
              nameTaken(apiRef.current?.getSceneElements() ?? [], fieldDialog.id, name)
            }
            meaning={fieldDialog.meaning}
            meaningTaken={(meaning) =>
              meaningTaken(apiRef.current?.getSceneElements() ?? [], fieldDialog.id, meaning)
            }
            proposedNumber={(kind, part) =>
              proposedNumber(apiRef.current?.getSceneElements() ?? [], fieldDialog.id, kind, part)
            }
            onSave={({ name, meaning }) =>
              writeField((customData) =>
                withMeaning(
                  name === null ? withoutName(customData) : withName(customData, name),
                  meaning,
                ),
              )
            }
            onRemove={() => writeField((customData) => withMeaning(withoutName(customData), null))}
            onCancel={closeFieldName}
          />
        )}
        <Excalidraw
          theme={activeTheme}
          langCode={excalidrawLangCode(locale)}
          viewModeEnabled={!rights.edit}
          // In the view mode a click anywhere on an element with a link opens it: not the click that votes, nor one that stamps.
          onLinkOpen={(element, event) => {
            if (rightsNow().locked || stamping.active) {
              event.preventDefault();
              return;
            }
            // Beside a panel, a link to an element of this board goes there in place of loading the page again (#1423).
            const id = linkedElementId(element.link);
            const api = apiRef.current;
            const target = api?.getSceneElements().find((candidate) => candidate.id === id);
            if (!api || !target || coveredNow() === 0) return;
            event.preventDefault();
            showElement(api, target);
          }}
          // Excalidraw's grid mode is snapping (its lines are switched off, the dots are ours): set by the setting, never by the user's keys.
          gridModeEnabled={grid.snap && !readOnly}
          // Snap to the edges and centers of other elements, with guide lines: a board setting too (#755). Excalidraw reads this
          // prop once, for its first state; after that the setting is put into its state (below), and kept there.
          objectsSnapModeEnabled={grid.guides && !readOnly}
          UIOptions={imagesEnabled ? UI_OPTIONS_WITH_IMAGES : UI_OPTIONS}
          initialData={{
            appState: {
              ...ELEMENT_DEFAULTS,
              // Transparent: the board's color and the dots are the background behind the canvas (styles/grid.css).
              viewBackgroundColor: 'transparent',
              gridSize: gridRef.current.size,
            },
          }}
          onLibraryChange={(items) => LIBRARY_ADAPTER.save({ libraryItems: items })}
          excalidrawAPI={(api) => {
            apiRef.current = api;
            sceneInitialized.current = false;
            setExcalidrawApi(api);
            // The size the document gave before the canvas was there (the initial state has the default one).
            if (gridRef.current.size !== DEFAULT_GRID.size) {
              api.updateScene({
                appState: { gridSize: gridRef.current.size },
                captureUpdate: CaptureUpdateAction.NEVER,
              });
            }
            bindingRef.current?.attach(api);
            presenceRef.current?.refresh(); // the collaborators that were there before the canvas was
            followRef.current?.refresh(); // and the one this client is to follow
            controlsCallback.current?.({
              whenSettled: (timeoutMs) =>
                bindingRef.current?.whenSettled(timeoutMs) ?? Promise.resolve(),
              toggleLibrary: () => {
                // An item of the library is added with a click: it stays closed during a voting.
                const { locked, refusal } = rightsNow();
                if (locked && refusal) noticeCallback.current?.(refusal(tRef.current));
                else api.toggleSidebar({ name: LIBRARY_SIDEBAR, tab: LIBRARY_TAB });
              },
              exportBoard: (format, options) =>
                exportBoard(
                  api,
                  format,
                  options,
                  options?.comments
                    ? buildAppendix(
                        threadsRef.current,
                        knownNames(threadsRef.current, []),
                        tRef.current,
                        locale,
                        describeAnchorRef.current,
                      )
                    : null,
                  {
                    page: options?.agenda
                      ? buildAgendaPage(
                          docRef.current ? readAgenda(docRef.current) : [],
                          tRef.current,
                          serverNow(),
                        )
                      : null,
                    plan: agendaForFile(docRef.current ? readAgenda(docRef.current) : []),
                  },
                ),
              exportThumbnail: () => exportThumbnail(api),
              isEmpty: () => api.getSceneElements().length === 0,
              importFile: async (file, options) => {
                const refusal = refusalNow();
                if (refusal) throw new Error(refusal);
                const count = await importFile(guarded(api), file).catch((error: unknown) => {
                  throw localized(error, tRef.current);
                });
                userActionWatch.current?.sceneReplaced();
                // A file that carries an agenda (a template, #849) brings it as a plan to start from; one without leaves it.
                const plan = agendaFromFile(await file.text());
                const doc = docRef.current;
                if (doc && (plan || options?.replaceAgenda)) changeAgenda(doc, () => plan ?? []);
                return count;
              },
              importPdf: (file) => startPdfRef.current(file),
              importCsv: async (file) => {
                const refusal = refusalNow();
                if (refusal) throw new Error(refusal);
                try {
                  const count = await importCsvNotes(guarded(api), file);
                  userActionWatch.current?.sceneReplaced();
                  return count;
                } catch (error) {
                  if (!(error instanceof CsvImportError)) throw error;
                  const text = tRef.current;
                  throw new Error(
                    error.code === 'unknown'
                      ? text.csvUnknown
                      : error.code === 'empty'
                        ? text.csvEmpty
                        : text.csvTooMany(MAX_CSV_NOTES),
                    { cause: error },
                  );
                }
              },
              insertFile: async (file, options) => {
                const refusal = refusalNow();
                if (refusal) throw new Error(refusal);
                const count = await insertFile(guarded(api), file, options).catch(
                  (error: unknown) => {
                    throw localized(error, tRef.current);
                  },
                );
                userActionWatch.current?.sceneReplaced();
                return count;
              },
              controlRect: (name) => rootRef.current && controlRect(rootRef.current, name),
              startTimer: (durationMs) =>
                timerCommand((doc) =>
                  startTimer(
                    doc,
                    durationMs,
                    {
                      id: userIdRef.current ?? identityNow.current.id,
                      name: identityNow.current.name,
                    },
                    serverNow(),
                  ),
                ),
              pauseTimer: () => timerCommand((doc) => pauseTimer(doc, serverNow())),
              resumeTimer: () => timerCommand((doc) => resumeTimer(doc, serverNow())),
              extendTimer: (ms) => timerCommand((doc) => extendTimer(doc, ms, serverNow())),
              stopTimer: () => timerCommand((doc) => stopTimer(doc)),
              startVoting: (options) =>
                votingCommand((controller) => {
                  // Read now, once: the lock clears the selection as soon as the voting is open.
                  const canvas = apiRef.current;
                  const elementIds = canvas
                    ? votableSelection(
                        canvas.getSceneElements(),
                        canvas.getAppState().selectedElementIds,
                      )
                    : [];
                  return controller.start({ ...options, elementIds });
                }),
              endVoting: () => votingCommand((controller) => controller.end()),
              // All the results: every closed voting goes, so an older one does not show up after the last was cleared.
              clearVotingResults: () => votingCommand((controller) => controller.clear()),
              refreshVoting: async () => votingControllerRef.current?.refresh(),
              follow: (personId) => {
                const controller = followRef.current;
                if (!controller) return Promise.reject(new Error(tRef.current.errorNotReady));
                return controller.follow(personId)
                  ? Promise.resolve()
                  : Promise.reject(new Error(tRef.current.errorNotOnBoardPerson));
              },
              stopFollowing: () => {
                followRef.current?.stop();
                return Promise.resolve();
              },
              followPresenter: () => {
                followRef.current?.followPresenter();
                return Promise.resolve();
              },
              startPresenting: () =>
                timerCommand((doc) => {
                  const presenter = followRef.current?.state.presenter;
                  if (presenter && !presenter.me && !canModerateRef.current) {
                    throw new Error(tRef.current.errorPresenterBusy);
                  }
                  startPresenting(doc, identityNow.current.id);
                }),
              stopPresenting: () =>
                timerCommand((doc) => {
                  const entry = readPresenter(doc);
                  const live = followRef.current?.state.presenter;
                  if (
                    entry &&
                    entry.userId !== identityNow.current.id &&
                    live &&
                    !canModerateRef.current
                  ) {
                    throw new Error(tRef.current.errorNotPresenter);
                  }
                  stopPresenting(doc);
                }),
              summonEveryone: () =>
                timerCommand((doc) => {
                  const { scrollX, scrollY, zoom, width, height } = api.getAppState();
                  summonEveryone(
                    doc,
                    identityNow.current.id,
                    viewportOf({ scrollX, scrollY, zoom: zoom.value }, { width, height }),
                  );
                }),
              scrollToElement: (elementId) => {
                const target = api.getSceneElements().find((element) => element.id === elementId);
                if (!target) return Promise.reject(new Error(tRef.current.errorNotOnBoard));
                showElement(api, target);
                return Promise.resolve();
              },
            });
          }}
          onPointerUpdate={(update) => presenceRef.current?.pointerMoved(update)}
          onChange={(elements, appState, files) => {
            bindingRef.current?.onLocalChange(elements, files);
            // The first change is the initial scene, which replaced what the binding had put in: a board that was synced
            // before the canvas was there would stay empty, so it is brought in again.
            if (!sceneInitialized.current && apiRef.current) {
              sceneInitialized.current = true;
              bindingRef.current?.attach(apiRef.current);
            }
            presenceRef.current?.selectionChanged(appState.selectedElementIds);
            {
              const view = {
                scrollX: appState.scrollX,
                scrollY: appState.scrollY,
                zoom: appState.zoom.value,
              };
              const size = { width: appState.width, height: appState.height };
              // The follow controller first: a view it made itself must not be taken for the person's panning.
              followRef.current?.viewChanged(view, size);
              if (size.width > 0 && size.height > 0) {
                presenceRef.current?.viewportChanged(viewportOf(view, size));
              }
            }
            const editing =
              appState.editingTextElement?.type === 'text' ? appState.editingTextElement : null;
            if (editing?.id !== editedText.current?.id) {
              const before = editedText.current;
              editedText.current = editing && textBefore(editing, elements);
              if (before && textEdited(before, elements))
                userActionCallback.current?.('text-edited');
            }
            setActiveTool(appState.activeTool.type);
            stamping.toolChanged(appState.activeTool);
            if (rightsNow().locked) {
              // The view mode still selects with the right button (for its menu) and keeps the library open.
              if (!appState.contextMenu && Object.keys(appState.selectedElementIds).length > 0) {
                apiRef.current?.updateScene({
                  appState: { selectedElementIds: {} },
                  captureUpdate: CaptureUpdateAction.NEVER,
                });
              }
              if (
                appState.openSidebar?.name === LIBRARY_SIDEBAR &&
                appState.openSidebar.tab === LIBRARY_TAB
              ) {
                apiRef.current?.toggleSidebar({ name: LIBRARY_SIDEBAR, force: false });
              }
            }
            if (appState.objectsSnapModeEnabled !== guidesOnRef.current) {
              apiRef.current?.updateScene({
                appState: { objectsSnapModeEnabled: guidesOnRef.current },
                captureUpdate: CaptureUpdateAction.NEVER,
              });
            }
            if (rootRef.current) {
              applyGridDots(rootRef.current, {
                zoom: appState.zoom.value,
                scrollX: appState.scrollX,
                scrollY: appState.scrollY,
                size: gridRef.current.size,
              });
            }
            selectionOrder.current = trackSelection(
              selectionOrder.current,
              appState.selectedElementIds,
            );
            setCanConnect(connectableSelection(elements, appState.selectedElementIds) !== null);
            setFieldSelection(fieldTarget(elements, appState.selectedElementIds)?.id ?? null);
            const notesKey = selectionKey(
              selectedNotes(
                elements,
                appState.selectedElementIds,
                appState.editingTextElement?.type === 'text'
                  ? appState.editingTextElement.containerId
                  : null,
              ),
            );
            if (notesKey !== noteSelectionRef.current) {
              noteSelectionRef.current = notesKey;
              setNoteSelection(notesKey);
              setMoreOptions(false);
              // A panel still open from before (compact layout) would show next to the bar.
              if (notesKey !== null && appState.openMenu === 'shape')
                apiRef.current?.updateScene({ appState: { openMenu: null } });
            } else if (notesKey !== null && appState.openMenu === 'shape') {
              setMoreOptions(true); // opened with Excalidraw's own Edit button
            }
            if (panelRef.current === 'agenda') readFramesOf(elements, appState.selectedElementIds);
            setZoomPercent(Math.round(appState.zoom.value * 100));
            const selected = Object.values(appState.selectedElementIds).filter(Boolean).length;
            const votable = votableSelection(elements, appState.selectedElementIds).length;
            const known = selectionCount.current;
            if (selected !== known.count || votable !== known.votable) {
              selectionCount.current = { count: selected, votable };
              selectionCallback.current?.(selected, votable);
            }
            const open = appState.openSidebar?.name === LIBRARY_SIDEBAR;
            if (open !== libraryOpen.current) {
              libraryOpen.current = open;
              libraryCallback.current?.(open);
              // Opened by the host, by Excalidraw itself or by a library that was added: the panel makes room.
              if (open) showPanel(null);
            }
            if (appState.theme !== lastReportedTheme.current) {
              lastReportedTheme.current = appState.theme;
              if (appState.theme !== activeTheme) {
                setActiveTheme(appState.theme);
                themeCallback.current?.(appState.theme);
              }
            }
            sceneStoreRef.current.set({
              elements: elements.filter((element) => !element.isDeleted),
              scrollX: appState.scrollX,
              scrollY: appState.scrollY,
              zoom: appState.zoom.value,
              width: appState.width,
              height: appState.height,
            });
          }}
        >
          {/* Our own trigger replaces Excalidraw's floating Library button; the top bar opens the library. */}
          <DefaultSidebar.Trigger style={{ display: 'none' }} aria-hidden="true" />
        </Excalidraw>
        {/* Before the other layers, so that the minimap, the marks and the bars lie over a label. */}
        {showFieldNames && (
          <FieldLabels
            store={sceneStoreRef.current}
            editable={rights.edit}
            onOpen={openFieldName}
          />
        )}
        <Minimap store={sceneStoreRef.current} onPan={panTo} />
        <FollowOverlay
          state={follow}
          onFollowPresenter={() => followRef.current?.followPresenter()}
        />
        {rights.edit && (
          <ConnectionPoints apiRef={apiRef} rootRef={rootRef} store={sceneStoreRef.current} />
        )}
        {noteSelection !== null && !moreOptions && rights.edit && (
          <StickyBar
            apiRef={apiRef}
            rootRef={rootRef}
            store={sceneStoreRef.current}
            theme={activeTheme}
            onColor={recolorNotes}
            onTextSize={resizeNoteText}
            onDuplicate={duplicateNotes}
            onDelete={deleteNotes}
            onMore={showMoreOptions}
          />
        )}
        <VotingFrames
          apiRef={apiRef}
          store={sceneStoreRef.current}
          elementIds={voting.elementIds}
        />
        <VoteBadges
          apiRef={apiRef}
          rootRef={rootRef}
          store={sceneStoreRef.current}
          voting={voting}
          onVote={voteFor}
          onRetract={retractFor}
        />
        <CommentLayer
          apiRef={apiRef}
          rootRef={rootRef}
          store={sceneStoreRef.current}
          threads={threads}
          placing={placing}
          activeId={commentsOpen ? activeThread : null}
          onPlace={placeComment}
          onOpen={(threadId) => openComments(threadId)}
        />
        {stamping.active && (
          <StampLayer
            apiRef={apiRef}
            rootRef={rootRef}
            store={sceneStoreRef.current}
            stamp={stamping.stamp}
            onPlace={stamping.place}
            onEnd={stamping.end}
          />
        )}
        {commentsOpen && (
          <CommentPanel
            threads={threads}
            me={commentAuthor()}
            memberId={memberId}
            mentionsOnly={mentionsOnly}
            onMentionsOnly={(on) => {
              setOpenedThread(null); // narrowing the list is the person's choice, also over the thread they opened
              setMentionsOnly(on);
            }}
            moderate={canModerate}
            pending={pendingAnchor}
            activeId={activeThread}
            directory={commentPeople}
            search={mentionSearch ? searchPeople : undefined}
            names={commentNames}
            describeAnchor={describeAnchor}
            placing={placing}
            onStart={startComment}
            onReply={replyToThread}
            onResolve={resolveThread}
            onDelete={deleteComment}
            onNew={() => {
              setPendingAnchor(null);
              setActiveThread(null);
              setPlacing(true);
            }}
            onCancelNew={() => setPendingAnchor(null)}
            onShow={showThread}
            onClose={toggleComments}
          />
        )}
        {historyOpen && snapshotApi && (
          <HistoryPanel
            api={snapshotApi}
            readOnly={readOnly}
            canDelete={canModerate}
            canRestore={canModerate}
            onOpenBoard={(board) => openBoardCallback.current?.(board)}
            onClose={() => showPanel(null)}
          />
        )}
        {agendaOpen && (
          <AgendaPanel
            items={agenda}
            timer={timerState}
            clockOffsetMs={clockOffsetMs}
            readOnly={readOnly}
            frames={frames.frames}
            selectedFrame={frames.selected}
            onChange={changeAgendaItems}
            onStart={startAgendaItem}
            onNext={nextAgendaItem}
            onClose={() => showPanel(null)}
          />
        )}
        <Toolbar
          activeTool={activeTool}
          onSelect={(tool: ToolbarTool) => apiRef.current?.setActiveTool({ type: tool })}
          onAddSticky={addSticky}
          stickyColor={stickyColor}
          onStamp={(stamp) => {
            if (!stamp) stamping.end();
            else {
              setPlacing(false);
              stamping.start(stamp);
            }
          }}
          stamp={stamping.stamp}
          stamping={stamping.active}
          theme={activeTheme}
          onHistory={onHistory}
          onConnect={canConnect && rights.edit ? connectSelection : undefined}
          onComments={toggleComments}
          commentsOpen={commentsOpen}
          openThreads={countThreads(threads).unresolved}
          onZoom={onZoom}
          zoomPercent={zoomPercent}
          onHelp={() => pressKey({ key: '?', code: 'Slash', shiftKey: true })}
          menuItems={menuItems}
          readOnly={readOnly}
          lockedReason={rights.locked ? rights.refusal?.(t) : undefined}
          imagesEnabled={imagesEnabled}
        />
      </div>
    </I18nProvider>
  );
}
