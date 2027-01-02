import type { ElementRef } from '@angular/core';
import {
  CUSTOM_ELEMENTS_SCHEMA,
  Component,
  HostListener,
  computed,
  effect,
  inject,
  input,
  linkedSignal,
  signal,
  untracked,
  viewChild,
} from '@angular/core';
import { DOCUMENT, Location } from '@angular/common';
import { HttpErrorResponse } from '@angular/common/http';
import { Title } from '@angular/platform-browser';
import { toObservable, toSignal } from '@angular/core/rxjs-interop';
import { Subject, catchError, exhaustMap, firstValueFrom, of, startWith, switchMap } from 'rxjs';
import type { Theme } from '../theme/theme.service';
import { ThemeService } from '../theme/theme.service';
import type { SyncStatus } from '../topbar/top-bar';
import { TopBar } from '../topbar/top-bar';
import { Router, RouterLink } from '@angular/router';
import { AppBrand } from '../shared/app-brand';
import { PartFailed } from '../parts/part-failed';
import { PartLoading } from '../parts/part-loading';
import type { BoardLookup, BoardRole } from './board-api';
import { BoardApi, NEW_BOARD_STATE_KEY, isStoredBoardId } from './board-api';
import { ServerClock } from './server-clock';
import { FilesApi } from './files-api';
import { SnapshotApi } from './snapshot-api';
import { VotingApi } from './voting-api';
import { ThumbnailUploader } from './thumbnail-uploader';
import { ShareDialog } from '../share/share-dialog';
import { MembersApi } from '../share/members-api';
import { MIN_USER_QUERY, UsersApi } from '../share/users-api';
import type { BoardVotingApi, CanvasElement, UserActionKind } from './canvas-element';
import { downloadBlob, exportFilename, type ExportFormat } from './download';
import type { ExportRequest } from '../topbar/export-menu';
import { loadSettings, toCanvasOptions } from '../topbar/export-settings';
import { BOARD_WEB_SOCKET } from './board-web-socket';
import { CANVAS_ELEMENT_SRC, CanvasElementLoader } from './canvas-element-loader';
import { SaveStateBar, type SaveStateNotice } from './save-state-bar';
import { SessionService } from '../auth/session.service';
import { LanguageService } from '../shared/language';
import { PresenceStore } from './presence-store';
import type { FollowState, OfflineState, TimerState, VotingSession } from './canvas-element';
import { OFFLINE_BAR_AFTER_MS, OfflineBar } from './offline-bar';
import { OutdatedBar } from './outdated-bar';
import { SampleBoard } from '../board-list/sample-board';
import { Introduction } from '../introduction/introduction';
import { IntroductionCard } from '../introduction/introduction-card';
import type { IntroductionControl } from '../introduction/introduction-flow';
import { TEMPLATE_STATE_KEY, TemplateApi } from './template-api';

/** What the user is typing into the Save as template form. */
export interface TemplateDraft {
  selectionOnly: boolean;
  name: string;
  description: string;
  saving: boolean;
  /** Why the last attempt failed, shown in the form. */
  error?: string;
}

const MAX_TEMPLATE_NAME_LENGTH = 120;
const MAX_TEMPLATE_DESCRIPTION_LENGTH = 500;

/** A template chosen on a board with content, waiting for the person to say what happens with it. */
export interface PendingTemplate {
  name: string;
  scene: string;
}

export type CanvasStatus = 'loading' | 'ready' | 'error';

const CANVAS_NOT_READY = $localize`:@@board.error.canvasNotReady:The canvas is not ready yet.`;

/** What the banner says when the role changed while the board is open (#1076). */
const ROLE_CHANGED: Record<BoardRole, string> = {
  owner: $localize`:@@board.notice.role.owner:Your role changed: you are now an owner of this board.`,
  editor: $localize`:@@board.notice.role.editor:Your role changed: you can now edit this board.`,
  viewer: $localize`:@@board.notice.role.viewer:Your role changed: you are now a viewer and can no longer edit this board.`,
};

/** An owner made an editor could edit before: what they lose is Share. */
const OWNER_NOW_EDITOR = $localize`:@@board.notice.role.ownerToEditor:Your role changed: you are now an editor and can no longer share this board.`;

const PENDING: BoardLookup | { status: 'pending' } = { status: 'pending' };

/** The role is being asked for. */
const ROLE_PENDING = 'pending';
/** The role could not be read. */
const ROLE_FAILED = 'failed';
/** It is being asked for again after a failure; until the answer the page stays as after the failure. */
const ROLE_RETRYING = 'retrying';

/** The board page: the top bar and the canvas element below it. */
/** The longest the router waits for the picture of the card to be drawn when the board is left (#729). */
const LEAVE_WAIT_MS = 1000;

@Component({
  imports: [
    AppBrand,
    IntroductionCard,
    OfflineBar,
    OutdatedBar,
    PartFailed,
    SaveStateBar,
    RouterLink,
    ShareDialog,
    TopBar,
  ],
  schemas: [CUSTOM_ELEMENTS_SCHEMA],
  providers: [PresenceStore],
  selector: 'app-board',
  styleUrl: './board.scss',
  templateUrl: './board.html',
})
export class Board {
  readonly #loader = inject(CanvasElementLoader);
  readonly #parts = inject(PartLoading);
  readonly #canvasElementSrc = inject(CANVAS_ELEMENT_SRC);
  readonly #themeService = inject(ThemeService);
  readonly #api = inject(BoardApi);
  readonly #files = inject(FilesApi);
  readonly #votings = inject(VotingApi);
  readonly #snapshots = inject(SnapshotApi);
  readonly #router = inject(Router);
  readonly #members = inject(MembersApi);
  readonly #users = inject(UsersApi);
  readonly #thumbnails = inject(ThumbnailUploader);
  readonly #pageTitle = inject(Title);
  readonly #templates = inject(TemplateApi);
  readonly #location = inject(Location);
  readonly #document = inject(DOCUMENT);
  readonly #sampleBoard = inject(SampleBoard);
  readonly #introduction = inject(Introduction);
  protected readonly language = inject(LanguageService);
  protected readonly presence = inject(PresenceStore);
  protected readonly session = inject(SessionService);

  /** Passed to <elysion-canvas> as the `board-id` attribute. */
  readonly boardId = input('default');

  /** Passed to <elysion-canvas> as the `yjs-server-url` attribute; omitted (element uses its own same-origin default) when not set. */
  readonly yjsServerUrl = input<string>();

  /** How far this device's clock is from the server's, for the canvas and the timer in the top bar. */
  protected readonly clockOffsetMs = inject(ServerClock).offsetMs;

  /** The app-wide theme, passed to <elysion-canvas> as its `theme` attribute. */
  readonly theme = this.#themeService.theme;

  /** Whether the canvas script loaded and the element started. */
  readonly status = signal<CanvasStatus>('loading');

  /** The element, to call its methods. (`private`, not `#`: Angular's queries cannot be ES-private.) */
  private readonly canvas = viewChild<ElementRef<CanvasElement>>('canvas');

  /** Whether the library sidebar is open, from the element's `librarychange` event. */
  readonly libraryOpen = signal(false);

  /** How many elements are selected, from the element's `selectioncount` event. */
  readonly selectionCount = signal(0);
  /** How many of them can take votes: what a voting started now is limited to (0: everything). */
  readonly votableCount = signal(0);

  /** A short message about the last export or import; `null` when there is none. */
  readonly notice = signal<string | null>(null);

  /** The board's shared timer from the canvas's `timer` event (ADR 0020), or `null`. */
  readonly timer = signal<TimerState | null>(null);
  /** Whether the canvas has said what the timer is. */
  readonly #timerReported = signal(false);

  /** Whom this user follows and who presents, from the canvas's `follow` event (#848), or `null` before it said. */
  readonly follow = signal<FollowState | null>(null);

  /** The board's current dot voting from the canvas's `voting` event (ADR 0029), or `null`. */
  readonly voting = signal<VotingSession | null>(null);
  /**
   * Whether `voting` is what the server says. On every connection the canvas first tells what it knows, which may be nothing,
   * and then asks the server.
   */
  readonly #votingKnown = signal(false);

  /** An export is being prepared: a PDF of a large board takes seconds, so the Export menu says so. */
  readonly exporting = signal<ExportFormat | null>(null);

  /** A file chosen for import that waits for the user's confirmation. */
  readonly pendingImport = signal<File | null>(null);

  /** A template that waits for the person's answer; another board starts without it. */
  readonly pendingTemplate = linkedSignal<string, PendingTemplate | null>({
    source: this.boardId,
    computation: () => null,
  });
  /** Counts the choices of a template or a file, so that only the latest one asks or acts. */
  #templateRequest = 0;
  private readonly templateAddBeside =
    viewChild<ElementRef<HTMLButtonElement>>('templateAddBeside');

  /** The Save as template form; `null` while it is closed. */
  readonly templateDraft = signal<TemplateDraft | null>(null);
  protected readonly maxTemplateNameLength = MAX_TEMPLATE_NAME_LENGTH;
  protected readonly maxTemplateDescriptionLength = MAX_TEMPLATE_DESCRIPTION_LENGTH;

  /** The Yjs connection, from the element's `status` event. */
  readonly syncStatus = signal<SyncStatus>('connecting');

  /** The outage the board is in (#735), from the element's `offline` event; `null` while connected or before the board was loaded. */
  readonly outage = signal<{ since: number; pending: number; stored: boolean } | null>(null);

  /** After an outage: how many changes were sent when the connection came back; shown for a few seconds. */
  readonly backSent = signal<number | null>(null);
  #backTimer: ReturnType<typeof setTimeout> | null = null;

  /** Whether the board's save keeps failing (#1119), from the element's `savestate` event; another board starts without. */
  readonly saveState = linkedSignal<string, SaveStateNotice>({
    source: this.boardId,
    computation: () => null,
  });
  #restoredTimer: ReturnType<typeof setTimeout> | null = null;

  /**
   * Whether the realtime service refuses this tab because it is too old (ADR 0037), from the element's `outdated` event. Another
   * board starts without: its canvas connects anew and is told again.
   */
  readonly outdated = linkedSignal<string, boolean>({
    source: this.boardId,
    computation: () => false,
  });

  /** What the BFF says about the board id; `pending` until it answers. */
  readonly #lookup = toSignal(
    toObservable(this.boardId).pipe(switchMap((id) => this.#api.find(id).pipe(startWith(PENDING)))),
    { initialValue: PENDING },
  );

  /** Whether the user starred the board (#730); the top bar shows the star and flips it. Optimistic, undone when saving fails. */
  readonly #starred = signal<boolean | null>(null);
  readonly isFavorite = computed(() => {
    const lookup = this.#lookup();
    return this.#starred() ?? (lookup.status === 'found' && lookup.board.isFavorite === true);
  });

  /** Whether the board has a record the user can star (a room without a record has none). */
  readonly canFavorite = computed(() => this.#lookup().status === 'found');

  toggleFavorite(): void {
    const favorite = !this.isFavorite();
    this.#starred.set(favorite);
    this.#api.setFavorite(this.boardId(), favorite).subscribe({
      error: () => {
        this.#starred.set(!favorite);
        this.notice.set($localize`:@@board.error.favoriteFailed:The star could not be saved.`);
      },
    });
  }

  /** The user pressed "Try again" after the role could not be read. */
  readonly #roleRetry = new Subject<void>();

  /**
   * The user's role on this board, as the BFF says; `pending` until it answers, `failed` when it could not say.
   * A retry while one is under way is ignored.
   */
  readonly #roleLookup = toSignal(
    toObservable(this.boardId).pipe(
      switchMap((id) =>
        this.#roleRetry.pipe(
          startWith(undefined),
          exhaustMap((_, attempt) =>
            this.#api.myMembership(id).pipe(
              catchError(() => of(ROLE_FAILED)),
              startWith(attempt === 0 ? ROLE_PENDING : ROLE_RETRYING),
            ),
          ),
        ),
      ),
    ),
    { initialValue: ROLE_PENDING },
  );

  /** The role the canvas reported after the lookup (#1076), or `null`; another board starts without it. */
  readonly #reportedRole = linkedSignal<string, BoardRole | null>({
    source: () => this.boardId(),
    computation: () => null,
  });

  /** The membership as the BFF said it, or `null`. */
  readonly #membership = computed(() => {
    const lookup = this.#roleLookup();
    // Anything else is one of the states above: pending, failed or retrying.
    return typeof lookup === 'string' ? null : lookup;
  });

  /** The role as the BFF said it, or `null`. */
  readonly #lookedUpRole = computed(() => this.#membership()?.role ?? null);

  /**
   * The user's id in the business backend, which the canvas needs to know a mention of them (#1120), or `null` when
   * the membership does not say it.
   */
  readonly memberId = computed(() => this.#membership()?.userId ?? null);

  /**
   * The user's role, or `null` while it loads, when it could not be read and for a room without a board record. A change
   * while the board is open comes from the canvas.
   */
  readonly role = computed(() =>
    this.#lookedUpRole() === null ? null : (this.#reportedRole() ?? this.#lookedUpRole()),
  );

  /** The role could not be read (also while it is being asked for again): the board is not editable. */
  readonly roleUnreadable = computed(() => {
    const role = this.#roleLookup();
    return role === ROLE_FAILED || role === ROLE_RETRYING;
  });

  /** The role is being asked for again. */
  readonly roleRetrying = computed(() => this.#roleLookup() === ROLE_RETRYING);

  retryRole(): void {
    this.#roleRetry.next();
  }

  /** An owner may share the board. */
  readonly canShare = computed(() => this.role() === 'owner');

  /**
   * A viewer sees the board but cannot change it, and neither does anybody whose role could not be read (they may be a
   * viewer): the canvas is read-only and the top bar hides what changes it.
   */
  readonly readOnly = computed(() => this.role() === 'viewer' || this.roleUnreadable());

  /** Somebody who can change the board: unlike {@link readOnly} not while the role loads, nor in a room without a record. */
  readonly isWriter = computed(() => this.role() !== null && !this.readOnly());

  /** Whether the introduction (#1311) has something to show on this board. */
  readonly introductionShown = computed(
    () => this.isWriter() && this.#introduction.boardId() === this.boardId(),
  );

  private readonly topBar = viewChild(TopBar);

  /** Where a control of the top bar or the canvas is, for the introduction. */
  protected readonly controlRect = (name: IntroductionControl): DOMRect | null =>
    name === 'timer' || name === 'voting' || name === 'share' || name === 'results'
      ? (this.topBar()?.controlRect(name) ?? null)
      : (this.canvas()?.nativeElement.controlRect?.(name) ?? null);

  /** Whether there is a timer, for the introduction: `null` before the canvas said. */
  protected readonly timerRunning = computed(() =>
    this.#timerReported() ? this.timer() !== null : null,
  );

  /** The voting, for the introduction: `undefined` while the server has not said. */
  protected readonly knownVoting = computed(() =>
    this.#votingKnown() ? this.voting() : undefined,
  );

  /** The introduction wants this voting ended; another one that is open meanwhile is left alone. */
  protected endVoting(id: string): void {
    if (this.voting()?.id === id) void this.timerCommand((canvas) => canvas.endVoting?.());
  }

  /** The introduction's New board: the board list opens its dialog. */
  protected openNewBoard(): void {
    void this.#router.navigateByUrl('/', { state: { [NEW_BOARD_STATE_KEY]: true } });
  }

  /** Whether the Share dialog is open. */
  readonly shareOpen = signal(false);

  /** The board's name as loaded, or `null` while it loads and for a room without a stored board. */
  readonly #loadedName = computed(() => {
    const lookup = this.#lookup();
    return lookup.status === 'found' ? lookup.board.name : null;
  });

  /** The room the board is in, or `null`: the Share dialog explains who else has access through it (#652). */
  readonly roomId = computed(() => {
    const lookup = this.#lookup();
    return lookup.status === 'found' ? lookup.board.roomId : null;
  });

  /** The id belongs to no board: it never existed or the board was deleted. */
  readonly notFound = computed(() => this.#lookup().status === 'missing');

  /**
   * Whether to start the canvas. Not for a board that does not exist: connecting would create a room
   * (and, once something is drawn, a stored document) for it. A stored board's id waits for the answer.
   */
  readonly canvasVisible = computed(
    () =>
      !this.notFound() &&
      // Not before the role is known, so a viewer's canvas never starts as an editor's.
      !(
        isStoredBoardId(this.boardId()) &&
        (this.#lookup().status === 'pending' || this.#roleLookup() === ROLE_PENDING)
      ),
  );

  /** A name the user just gave the board, shown at once (and rolled back if saving fails). */
  readonly #renamedTo = signal<string | null>(null);

  /** The board's name, or `null` while it loads and for a room without a stored board. */
  readonly boardName = computed(() => this.#renamedTo() ?? this.#loadedName());

  /**
   * The template the user chose when creating this board, until it is applied. It comes from the history state of
   * the navigation that opened the board: only the creator has it, so the content is written by one browser, and
   * everybody else (also a second window opening the board) receives it through the sync like any other content.
   * It is dropped from the history once applied, so a reload does not apply it again.
   */
  readonly #pendingTemplateId = signal<string | null>(this.#templateFromHistory());

  constructor() {
    this.#parts
      .loadPart(() => this.#loader.load(this.#canvasElementSrc))
      .catch(() => this.status.set('error'));
    // The question about a template takes the focus when it opens, so that the keyboard and a screen reader are on it.
    effect(() => this.templateAddBeside()?.nativeElement.focus());
    // Another board in the same page starts without the previous one's new name.
    effect(() => {
      this.boardId();
      untracked(() => {
        this.#renamedTo.set(null);
        this.#starred.set(null);
      });
    });
    // Opening a stored board is written down for the "Last opened" order of the overview (#730), once per board shown.
    effect(() => {
      if (this.canFavorite()) {
        const id = this.boardId();
        untracked(() => this.#api.recordOpened(id).subscribe());
      }
    });
    // Apply the template once the canvas is connected; the creator is an owner, so a viewer never gets here.
    effect(() => {
      const templateId = this.#pendingTemplateId();
      if (
        templateId &&
        isStoredBoardId(this.boardId()) &&
        this.status() === 'ready' &&
        this.syncStatus() === 'connected' &&
        !this.readOnly()
      ) {
        untracked(() => void this.#applyTemplate(templateId));
      }
    });
    // The introduction is offered on the person's sample board. Before its template is taken (below): after that the server no
    // longer tells which board it is, so the introduction remembers it.
    effect(() => {
      const lookup = this.#lookup();
      if (lookup.status !== 'found' || !this.isWriter()) return;
      const { id, starterTemplateId } = lookup.board;
      if (starterTemplateId || id === this.#sampleBoard.hintBoardId()) {
        untracked(() => this.#introduction.offer(id));
      }
    });
    // The sample board (#960) carries its template on the server: the first writer to open it takes it off and applies it.
    effect(() => {
      const lookup = this.#lookup();
      if (
        lookup.status === 'found' &&
        lookup.board.starterTemplateId &&
        this.#starterTakenFor !== lookup.board.id &&
        this.#pendingTemplateId() === null &&
        this.status() === 'ready' &&
        this.syncStatus() === 'connected' &&
        this.isWriter()
      ) {
        untracked(() => void this.#takeStarterTemplate(lookup.board.id));
      }
    });
    effect(() => {
      const name = this.boardName();
      this.#pageTitle.setTitle(
        this.notFound()
          ? $localize`:@@board.pageTitle.notFound:Board not found · Elysion`
          : name
            ? $localize`:@@board.pageTitle.named:${name}:name: · Elysion`
            : 'Elysion',
      );
    });
  }

  /** The board whose starter template was asked for, so that it is asked for once per board shown. */
  #starterTakenFor: string | null = null;

  /**
   * Takes the starter template off the board and hands it to the template effect above. Only one browser gets it (the server
   * answers it once), the others receive the content through the sync. A failure leaves it on the server for the next opening.
   */
  async #takeStarterTemplate(boardId: string): Promise<void> {
    this.#starterTakenFor = boardId;
    try {
      const templateId = await firstValueFrom(this.#api.takeStarterTemplate(boardId));
      if (templateId && boardId === this.boardId()) {
        this.#pendingTemplateId.set(templateId);
      }
    } catch {
      this.#starterTakenFor = null;
    }
  }

  #templateFromHistory(): string | null {
    const id = (this.#location.getState() as Record<string, unknown> | null)?.[TEMPLATE_STATE_KEY];
    return typeof id === 'string' ? id : null;
  }

  /**
   * Writes the template into the canvas, once: the marker goes first (signal and history), so neither a second
   * event nor a reload applies it again. Applying twice would also not duplicate anything, because the elements
   * keep their ids, but it would reset them. A failure is told and not retried: the board is simply blank.
   */
  async #applyTemplate(templateId: string): Promise<void> {
    this.#pendingTemplateId.set(null);
    this.#location.replaceState(this.#location.path(), '', {
      ...(this.#location.getState() as object),
      [TEMPLATE_STATE_KEY]: undefined,
    });
    try {
      const template = await firstValueFrom(this.#templates.get(templateId));
      const canvas = this.canvas()?.nativeElement;
      if (!canvas?.importFile) {
        throw new Error(CANVAS_NOT_READY);
      }
      await canvas.importFile(new Blob([template.scene], { type: 'application/json' }));
    } catch {
      this.notice.set(
        $localize`:@@board.error.templateNotApplied:The template could not be applied. The board is blank.`,
      );
    }
  }

  /** The user confirmed a new name in the top bar: show it at once, save it, undo it if saving fails. */
  rename(name: string): void {
    const before = this.#renamedTo();
    this.#renamedTo.set(name);
    this.#api.rename(this.boardId(), name).subscribe({
      next: (board) => this.#renamedTo.set(board.name),
      error: () => {
        this.#renamedTo.set(before);
        this.notice.set($localize`:@@board.error.renameFailed:The board could not be renamed.`);
      },
    });
  }

  /**
   * What the canvas calls before every connection (a token lives for about a minute, so one per reconnect). No role
   * on the board is a 403: the user is told, and `null` makes the canvas stay disconnected instead of asking
   * again and again. Any other failure (the BFF is down) is passed on, and the canvas retries with a growing delay;
   * a 401 has already restarted the login (the interceptor).
   */
  protected readonly wsTokenProvider = async (): Promise<string | null> => {
    try {
      return (await firstValueFrom(this.#api.realtimeToken(this.boardId()))).token;
    } catch (error) {
      if (error instanceof HttpErrorResponse && error.status === 403) {
        this.notice.set(
          $localize`:@@board.error.accessLost:You no longer have access to this board.`,
        );
        return null;
      }
      throw error;
    }
  };

  /** Passed to <elysion-canvas> as `webSocketImpl`. */
  protected readonly webSocketImpl = inject(BOARD_WEB_SOCKET);

  /** The images of this board are kept by the BFF (#702); the canvas uploads and loads through this. */
  protected readonly fileStore = this.#files.storeFor(() => this.boardId());
  /** The voting of this board on the server; the canvas votes through it (ADR 0029). */
  protected readonly votingApi = this.#watchedVotingApi();
  /** The versions of this board (the History panel of the canvas, ADR 0032). */
  protected readonly snapshotApi = this.#snapshots.forBoard(() => this.boardId());

  /**
   * The people `@` offers in a comment (#733). Only an owner may list the members, so everybody else is offered the people who
   * commented before (the canvas adds those itself); a failure is an empty list, never an error on the page. The ids are the
   * business backend's user ids, which is what a mention stores until the notifications (a later PBI) resolve them.
   */
  protected readonly mentionDirectory = async (): Promise<Array<{ id: string; name: string }>> => {
    if (!this.canShare() || !isStoredBoardId(this.boardId())) return [];
    try {
      const members = await firstValueFrom(this.#members.list(this.boardId()));
      return members.map((member) => ({ id: member.userId, name: member.displayName }));
    } catch {
      return [];
    }
  };

  /**
   * The people `@` finds by what is typed (#733): the people search of the Share dialog (`GET /api/users?query=`), open to every
   * signed-in person and answering at most ten, so an editor or a viewer can mention somebody who has not commented yet. The same
   * ids as {@link mentionDirectory}. A failure is an empty list: the directory's list is still there.
   */
  protected readonly mentionSearch = async (
    query: string,
  ): Promise<Array<{ id: string; name: string }>> => {
    const text = query.trim();
    if (text.length < MIN_USER_QUERY || !isStoredBoardId(this.boardId())) return [];
    try {
      const users = await firstValueFrom(this.#users.search(text));
      return users.map((user) => ({ id: user.id, name: user.displayName }));
    } catch {
      return [];
    }
  };

  /**
   * Whether images may be inserted: only on a stored board, because the files belong to a board record (the room
   * `default` has none, so its images would have nowhere to go).
   */
  protected readonly imagesEnabled = computed(() => isStoredBoardId(this.boardId()));

  /** An image could not be stored or loaded: a refused one is off the board again, one that is not stored yet stays. */
  onFileError(event: Event): void {
    this.notice.set((event as CustomEvent<{ message: string }>).detail.message);
  }

  /**
   * Something the canvas wants the person to know that is not a failure of the board: it is full, a change was too
   * large to send, a library was refused. The banner says it; the board stays as it is.
   */
  onCanvasNotice(event: Event): void {
    this.notice.set((event as CustomEvent<{ message: string }>).detail.message);
  }

  /**
   * The realtime service said what the role is (#1076): on every connection and when an owner changes it. A board whose
   * role the page does not have stays as it is, and the same role again says nothing.
   */
  onRole(event: Event): void {
    const { role } = (event as CustomEvent<{ role: BoardRole }>).detail;
    const before = this.role();
    if (before === null || before === role) return;
    this.#reportedRole.set(role);
    // Or the dialog would come back by itself when the person is made an owner again.
    if (role !== 'owner') this.shareOpen.set(false);
    this.notice.set(
      before === 'owner' && role === 'editor' ? OWNER_NOW_EDITOR : ROLE_CHANGED[role],
    );
  }

  onCanvasReady(): void {
    this.status.set('ready');
    this.#canvasElement = this.canvas()?.nativeElement ?? null;
  }

  /** The canvas element, kept from the moment it was ready: when the page is torn down the query no longer finds it (#729). */
  #canvasElement: CanvasElement | null = null;

  /**
   * The picture of the board's card (#729) is made when an editor leaves: the route changes (this component is destroyed) or the
   * tab is hidden. A viewer never makes one, nor does a board that is not stored (the room `default`).
   */
  #saveThumbnail(): Promise<void> | null {
    if (this.readOnly() || !isStoredBoardId(this.boardId()) || this.status() !== 'ready') {
      return null;
    }
    return this.#thumbnails.start(this.boardId(), this.#canvasElement)?.rendered ?? null;
  }

  /**
   * Called by the router before the board is left (`canDeactivate`): the picture is drawn now, while the canvas still exists
   * (Angular takes the element out of the page before it destroys the component), and stored in the background. A canvas that
   * does not answer within a second does not hold the person back.
   */
  prepareToLeave(waitMs = LEAVE_WAIT_MS): Promise<boolean> {
    const rendered = this.#saveThumbnail();
    if (rendered === null) {
      return Promise.resolve(true);
    }
    return Promise.race([
      rendered.then(() => true),
      new Promise<boolean>((resolve) => setTimeout(() => resolve(true), waitMs)),
    ]);
  }

  /** The tab closes with the board open: the route does not change, so the router does not ask. */
  @HostListener('window:pagehide')
  protected onPageHide(): void {
    void this.#saveThumbnail();
  }

  /** Closing the tab would lose changes that are neither sent nor stored on this device (#1083): the browser asks first. */
  @HostListener('window:beforeunload', ['$event'])
  protected onBeforeUnload(event: BeforeUnloadEvent): void {
    const outage = this.outage();
    if (!outage || outage.stored || outage.pending === 0) return;
    event.preventDefault();
    event.returnValue = true; // browsers that do not look at preventDefault()
  }

  @HostListener('document:visibilitychange')
  protected onVisibilityChange(): void {
    if (document.visibilityState === 'hidden') {
      void this.#saveThumbnail();
    }
  }

  onCanvasError(): void {
    this.status.set('error');
  }

  /** The person did something on the board; the introduction knows whether it waits for that. */
  onUserAction(event: Event): void {
    if (!this.isWriter()) return;
    const { kind } = (event as CustomEvent<{ kind: UserActionKind }>).detail;
    this.#introduction.did(this.boardId(), kind);
  }

  /** **Start the introduction** was chosen in the canvas menu. */
  protected onStartIntroduction(): void {
    if (this.isWriter()) this.#introduction.startOn(this.boardId());
  }

  /** The canvas could not load a part of its own (the PDF import or export, #1241); `App` says so. */
  onPartFailed(): void {
    this.#parts.report();
  }

  onSyncStatus(event: Event): void {
    const { status } = (event as CustomEvent<{ status: SyncStatus }>).detail;
    this.syncStatus.set(status);
    if (status !== 'connected') {
      this.#votingKnown.set(false);
      // The offline bar speaks for an outage. The canvas takes its save state back then, which is not a save that worked.
      this.#setSaveState(null);
    }
    if (status === 'connected' && this.status() === 'error') {
      // The canvas reports connection failures as `error` and keeps retrying: once it is connected again it is fine.
      this.status.set('ready');
    }
  }

  /** The canvas reports an outage and the changes made during it, and the way back. */
  onOffline(event: Event): void {
    const state = (event as CustomEvent<OfflineState>).detail;
    if (this.#backTimer !== null) clearTimeout(this.#backTimer);
    this.#backTimer = null;
    if (state.offline && state.since !== null) {
      this.backSent.set(null);
      const { since, pending, stored } = state;
      this.outage.set({ since, pending, stored });
      return;
    }
    const outage = this.outage();
    this.outage.set(null);
    // Something to say only when the bar was there or changes were sent: a blip of a second is not worth a message.
    const long = outage !== null && Date.now() - outage.since >= OFFLINE_BAR_AFTER_MS;
    if (long || state.sent > 0) {
      this.backSent.set(state.sent);
      this.#backTimer = setTimeout(() => this.backSent.set(null), 6000);
    }
  }

  /** The canvas reports that the board's save began to fail, or works again (#1091). */
  onSaveState(event: Event): void {
    const { failing } = (event as CustomEvent<{ failing: boolean }>).detail;
    if (failing) {
      this.#setSaveState('failing');
    } else if (this.saveState() === 'failing') {
      this.#setSaveState('restored');
      this.#restoredTimer = setTimeout(() => this.saveState.set(null), 6000);
    }
  }

  /** The canvas stopped connecting: only a reload brings this tab back. */
  onOutdated(): void {
    this.outdated.set(true);
  }

  /** "Reload" in the outdated bar. The browser asks first when changes would be lost ({@link onBeforeUnload}). */
  protected reload(): void {
    this.#document.location.reload();
  }

  #setSaveState(state: SaveStateNotice): void {
    if (this.#restoredTimer !== null) clearTimeout(this.#restoredTimer);
    this.#restoredTimer = null;
    this.saveState.set(state);
  }

  /** "Download a copy" in the offline and the outdated bar: the board as an .excalidraw file, like the Export menu makes it. */
  downloadCopy(): Promise<void> {
    return this.exportBoard({
      format: 'excalidraw',
      selectionOnly: false,
      settings: loadSettings(),
    });
  }

  onVoting(event: Event): void {
    const { session } = (event as CustomEvent<{ session: VotingSession | null }>).detail;
    this.voting.set(session);
    if (session) this.#votingKnown.set(true);
  }

  /** The voting API of the board, which also notes that the server has said whether there is a voting. */
  #watchedVotingApi(): BoardVotingApi {
    const api = this.#votings.forBoard(() => this.boardId());
    return {
      ...api,
      get: async () => {
        const voting = await api.get();
        // One that the canvas has not told yet follows as its `voting` event.
        if (voting === null || this.voting() !== null) this.#votingKnown.set(true);
        return voting;
      },
    };
  }

  /** "Open as new board" in the History panel made a board (#847): go to it. */
  onOpenBoard(event: Event): void {
    const { path } = (event as CustomEvent<{ id: string; path: string }>).detail;
    if (typeof path === 'string' && path.startsWith('/board/'))
      void this.#router.navigateByUrl(path);
  }

  onFollow(event: Event): void {
    this.follow.set((event as CustomEvent<FollowState>).detail);
  }

  onTimer(event: Event): void {
    this.timer.set((event as CustomEvent<{ state: TimerState | null }>).detail.state);
    this.#timerReported.set(true);
  }

  /** Asks the canvas to change the shared timer or voting; a refusal (read-only, not ready) is shown in the banner. */
  async timerCommand(run: (canvas: CanvasElement) => Promise<void> | undefined): Promise<void> {
    const canvas = this.canvas()?.nativeElement;
    const call = canvas ? run(canvas) : undefined;
    if (!call) {
      this.notice.set(CANVAS_NOT_READY);
      return;
    }
    try {
      await call;
    } catch (error) {
      this.notice.set(
        error instanceof Error
          ? error.message
          : $localize`:@@board.error.timerFailed:The timer could not be changed.`,
      );
    }
  }

  onPresence(event: Event): void {
    this.presence.setFromEvent((event as CustomEvent).detail);
  }

  /** The user switched the theme inside the canvas; it becomes the app's explicit choice. */
  onCanvasThemeChange(event: Event): void {
    this.#themeService.set((event as CustomEvent<{ theme: Theme }>).detail.theme);
  }

  onSelectionCount(event: Event): void {
    const { count, votable } = (event as CustomEvent<{ count: number; votable?: number }>).detail;
    this.selectionCount.set(count);
    this.votableCount.set(votable ?? 0);
  }

  async exportBoard(request: ExportRequest): Promise<void> {
    const canvas = this.canvas()?.nativeElement;
    if (!canvas?.exportBoard) {
      this.notice.set(CANVAS_NOT_READY);
      return;
    }
    this.exporting.set(request.format);
    try {
      const blob = await canvas.exportBoard(
        request.format,
        toCanvasOptions(request.settings, request.selectionOnly),
      );
      if (!blob) {
        this.notice.set(
          request.selectionOnly
            ? $localize`:@@board.error.nothingSelected:Nothing is selected.`
            : $localize`:@@board.error.exportEmpty:The board is empty: there is nothing to export.`,
        );
        return;
      }
      downloadBlob(
        blob,
        exportFilename(this.boardName(), this.boardId(), request.format, request.selectionOnly),
      );
      this.notice.set(null);
    } catch {
      this.notice.set($localize`:@@board.error.exportFailed:The export failed.`);
    } finally {
      this.exporting.set(null);
    }
  }

  /**
   * A file was picked. A PDF or a CSV of sticky notes is added to the board (for a PDF the canvas shows its pages to choose from, #725), so nothing is asked here;
   * anything else is an .excalidraw file, which replaces what is on the board, so the person is asked first.
   */
  chooseImport(file: File): void {
    this.notice.set(null);
    if (file.type === 'application/pdf' || /\.pdf$/i.test(file.name)) {
      void this.importPdf(file);
      return;
    }
    if (file.type === 'text/csv' || /\.csv$/i.test(file.name)) {
      void this.importCsv(file);
      return;
    }
    // One question at a time.
    this.#templateRequest++;
    this.pendingTemplate.set(null);
    this.pendingImport.set(file);
  }

  /** A CSV adds sticky notes and replaces nothing (#958), so nothing is asked. */
  private async importCsv(file: File): Promise<void> {
    const canvas = this.canvas()?.nativeElement;
    if (!canvas?.importCsv) {
      this.notice.set(CANVAS_NOT_READY);
      return;
    }
    try {
      const count = await canvas.importCsv(file);
      this.notice.set(
        count === 1
          ? $localize`:@@board.notice.csv.one:Added 1 sticky note from ${file.name}:file:.`
          : $localize`:@@board.notice.csv.many:Added ${count}:count: sticky notes from ${file.name}:file:.`,
      );
    } catch (error) {
      this.notice.set(
        error instanceof Error
          ? error.message
          : $localize`:@@board.error.importFailed:The import failed.`,
      );
    }
  }

  private async importPdf(file: File): Promise<void> {
    const canvas = this.canvas()?.nativeElement;
    if (!canvas?.importPdf) {
      this.notice.set(CANVAS_NOT_READY);
      return;
    }
    try {
      await canvas.importPdf(file);
    } catch (error) {
      this.notice.set(
        error instanceof Error
          ? error.message
          : $localize`:@@board.error.importFailed:The import failed.`,
      );
    }
  }

  cancelImport(): void {
    this.pendingImport.set(null);
  }

  async confirmImport(): Promise<void> {
    const file = this.pendingImport();
    this.pendingImport.set(null);
    const canvas = this.canvas()?.nativeElement;
    if (!file || !canvas?.importFile) {
      this.notice.set(CANVAS_NOT_READY);
      return;
    }
    try {
      const count = await canvas.importFile(file);
      this.notice.set(
        count === 1
          ? $localize`:@@board.notice.imported.one:Imported 1 element from ${file.name}:file:.`
          : $localize`:@@board.notice.imported.many:Imported ${count}:count: elements from ${file.name}:file:.`,
      );
    } catch (error) {
      this.notice.set(
        error instanceof Error
          ? error.message
          : $localize`:@@board.error.importFailed:The import failed.`,
      );
    }
  }

  /**
   * The user chose a template in the top bar. An empty board gets it at once; on a board with content the person is asked
   * first (#1421). The template is loaded before that is decided, so nobody fills the board between the check and the insert.
   */
  async addTemplate({ id, name }: { id: string; name: string }): Promise<void> {
    const request = ++this.#templateRequest;
    const boardId = this.boardId();
    const canvas = this.canvas()?.nativeElement;
    if (!canvas?.insertFile || !canvas.isEmpty) {
      this.notice.set(CANVAS_NOT_READY);
      return;
    }
    let scene: string;
    try {
      scene = (await firstValueFrom(this.#templates.get(id))).scene;
    } catch (error) {
      this.#templateFailed(error);
      return;
    }
    if (request !== this.#templateRequest || boardId !== this.boardId()) return;
    if (canvas.isEmpty()) {
      await this.#putTemplate(scene, (blob) => canvas.insertFile?.(blob));
      return;
    }
    this.pendingImport.set(null);
    this.notice.set(null);
    this.pendingTemplate.set({ name, scene });
  }

  /** "Add beside" or "Replace board" of the question. The canvas acts on the board as it is now. */
  async answerTemplate(answer: 'beside' | 'replace'): Promise<void> {
    const pending = this.pendingTemplate();
    const canvas = this.canvas()?.nativeElement;
    if (!pending) return;
    this.#closeTemplateQuestion();
    if (!canvas?.insertFile || !canvas.importFile) {
      this.notice.set(CANVAS_NOT_READY);
      return;
    }
    await this.#putTemplate(pending.scene, (blob) =>
      answer === 'beside'
        ? canvas.insertFile?.(blob, { beside: true })
        : canvas.importFile?.(blob, { replaceAgenda: true }),
    );
  }

  cancelTemplate(): void {
    this.#closeTemplateQuestion();
  }

  /** Escape answers the question with Cancel; in the top bar it belongs to the menu or field that is open there. */
  @HostListener('document:keydown.escape', ['$event'])
  protected onEscape(event: Event): void {
    if (!this.pendingTemplate() || (event.target as Element).closest?.('app-top-bar')) return;
    event.preventDefault();
    this.cancelTemplate();
  }

  #closeTemplateQuestion(): void {
    this.pendingTemplate.set(null);
    this.canvas()?.nativeElement.focus();
  }

  async #putTemplate(
    scene: string,
    put: (blob: Blob) => Promise<number> | undefined,
  ): Promise<void> {
    try {
      await put(new Blob([scene], { type: 'application/json' }));
      this.notice.set(null);
    } catch (error) {
      this.#templateFailed(error);
    }
  }

  #templateFailed(error: unknown): void {
    this.notice.set(
      error instanceof Error
        ? error.message
        : $localize`:@@board.error.templateAddFailed:The template could not be added.`,
    );
  }

  /** Opens the form to save the board, or the selection, as a template; the name starts as the board's. */
  startSaveTemplate(selectionOnly: boolean): void {
    this.notice.set(null);
    this.#templateRequest++;
    this.pendingTemplate.set(null);
    this.templateDraft.set({
      selectionOnly,
      name: selectionOnly
        ? $localize`:@@board.template.defaultSelectionName:Selection`
        : (this.boardName() ?? $localize`:@@board.template.defaultBoardName:Board`),
      description: '',
      saving: false,
    });
  }

  updateTemplateDraft(field: 'name' | 'description', event: Event): void {
    const value = (event.target as HTMLInputElement).value;
    this.templateDraft.update((draft) =>
      draft ? { ...draft, [field]: value, error: undefined } : draft,
    );
  }

  cancelSaveTemplate(): void {
    if (!this.templateDraft()?.saving) {
      this.templateDraft.set(null);
    }
  }

  /** Exports the board (or the selection) as an .excalidraw file and stores it as the user's own template. */
  async saveTemplate(): Promise<void> {
    const draft = this.templateDraft();
    if (!draft || draft.saving) {
      return;
    }
    const name = draft.name.trim();
    if (!name) {
      this.templateDraft.set({
        ...draft,
        error: $localize`:@@board.template.nameRequired:Give the template a name.`,
      });
      return;
    }
    const canvas = this.canvas()?.nativeElement;
    if (!canvas?.exportBoard) {
      this.templateDraft.set(null);
      this.notice.set(CANVAS_NOT_READY);
      return;
    }
    this.templateDraft.set({ ...draft, saving: true, error: undefined });
    try {
      const blob = await canvas.exportBoard('excalidraw', { selectionOnly: draft.selectionOnly });
      if (!blob) {
        this.notice.set(
          draft.selectionOnly
            ? $localize`:@@board.error.nothingSelected:Nothing is selected.`
            : $localize`:@@board.error.templateEmpty:The board is empty: there is nothing to save as a template.`,
        );
      } else {
        await firstValueFrom(
          this.#templates.create({
            name,
            description: draft.description.trim(),
            scene: await blob.text(),
          }),
        );
        this.notice.set(
          $localize`:@@board.notice.templateSaved:Saved the template “${name}:name:”.`,
        );
      }
      this.templateDraft.set(null);
    } catch {
      // The form stays open with what the user typed, so a retry is one click.
      this.templateDraft.update((current) =>
        current
          ? {
              ...current,
              saving: false,
              error: $localize`:@@board.error.templateSaveFailed:The template could not be saved.`,
            }
          : current,
      );
    }
  }

  dismissNotice(): void {
    this.notice.set(null);
  }

  onLibraryChange(event: Event): void {
    this.libraryOpen.set((event as CustomEvent<{ open: boolean }>).detail.open);
  }

  toggleLibrary(): void {
    this.canvas()?.nativeElement.toggleLibrary?.();
  }

  /**
   * Opens or closes the canvas's own History (`KeyH`) or Agenda (`KeyA`) panel the way Alt+H and Alt+A do: the element contract
   * has no method for them (#951), and the canvas listens for the key on the window.
   */
  pressCanvasShortcut(code: 'KeyH' | 'KeyA'): void {
    document.body.dispatchEvent(
      new KeyboardEvent('keydown', { code, altKey: true, bubbles: true, cancelable: true }),
    );
  }

  openShare(): void {
    this.shareOpen.set(true);
  }

  closeShare(): void {
    this.shareOpen.set(false);
  }

  logout(): void {
    this.session.logout();
  }
}
