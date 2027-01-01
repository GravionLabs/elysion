import {
  Component,
  DestroyRef,
  ElementRef,
  Injector,
  afterNextRender,
  computed,
  effect,
  inject,
  input,
  linkedSignal,
  output,
  signal,
  untracked,
  viewChild,
} from '@angular/core';
import { Introduction } from './introduction';
import { type CardPlace, cardPlace } from './introduction-card-place';
import {
  type IntroductionControl,
  type IntroductionVoting,
  openVotingId,
  stepsFor,
  votingParts,
} from './introduction-flow';
import { INTRODUCTION_STEPS, VOTING_PART_TEXTS } from './introduction-steps';

/** How often the place of the highlighted control is read: it comes and goes with the selection, and the toolbar wraps. */
const LOCATE_MS = 150;

/** What lies around the highlighted control. */
interface Spot {
  left: number;
  top: number;
  width: number;
  height: number;
}

const samePlace = (a: Spot | null, b: Spot | null) =>
  a === b ||
  (a !== null &&
    b !== null &&
    a.left === b.left &&
    a.top === b.top &&
    a.width === b.width &&
    a.height === b.height);

/**
 * The card of the introduction (#1311): the offer, then one step after the other, and a ring around the control of the step. It
 * is no dialog: the board stays usable, and a step that changes because of something done on the canvas leaves the focus there.
 * What changes the board or leaves it is asked of the board page.
 */
@Component({
  selector: 'app-introduction-card',
  styleUrl: './introduction-card.scss',
  templateUrl: './introduction-card.html',
})
export class IntroductionCard {
  protected readonly introduction = inject(Introduction);
  readonly #injector = inject(Injector);
  /** What the card hangs from. */
  readonly #host = inject<ElementRef<HTMLElement>>(ElementRef);

  /** Where a control of the canvas or the top bar is in the window, or `null` when it is not shown. */
  readonly controlRect = input.required<(name: IntroductionControl) => DOMRect | null>();
  /** Whether the person may share the board. */
  readonly canShare = input.required<boolean>();
  /** Whether there is a timer on the board, or `null` before the canvas said. */
  readonly timerRunning = input.required<boolean | null>();
  /** The voting on the board or its results, `null` without one, `undefined` while the server has not said. */
  readonly voting = input<IntroductionVoting | null>();
  /** How many of the selected elements can be voted on. */
  readonly votableCount = input(0);
  /** Whether other people are on the board. */
  readonly others = input(false);

  /** The person wants the timer they started here stopped. */
  readonly stopTimerRequested = output();
  /** The person wants the voting with this id ended, which they started here. */
  readonly endVotingRequested = output<string>();
  /** The person wants a board of their own. */
  readonly newBoardRequested = output();

  private readonly card = viewChild.required<ElementRef<HTMLElement>>('card');

  protected readonly status = computed(() => this.introduction.state()?.status);
  /** The steps this person gets; the progress counts only these. */
  readonly #steps = computed(() =>
    stepsFor(INTRODUCTION_STEPS, { canShare: this.canShare(), timer: null }),
  );
  readonly #stepIndex = computed(() =>
    this.#steps().findIndex((step) => step.id === this.introduction.state()?.stepId),
  );
  protected readonly step = computed(() =>
    this.status() === 'running' ? (this.#steps()[this.#stepIndex()] ?? null) : null,
  );
  protected readonly stepNumber = computed(() => this.#stepIndex() + 1);
  protected readonly stepCount = computed(() => this.#steps().length);
  protected readonly timerPhase = computed(() =>
    this.step()?.waitsForTimer ? (this.introduction.state()?.timer ?? 'waiting') : null,
  );
  readonly #votingProgress = computed(() =>
    this.step()?.waitsForVoting ? this.introduction.state()?.voting : undefined,
  );
  protected readonly votingPhase = computed(() =>
    this.step()?.waitsForVoting ? (this.#votingProgress()?.phase ?? 'waiting') : null,
  );
  protected readonly votingParts = computed(() =>
    this.step()?.waitsForVoting
      ? votingParts(this.#votingProgress()).map((part) => ({
          ...part,
          ...VOTING_PART_TEXTS[part.part],
        }))
      : [],
  );
  /** The open voting is about everything, because nothing was selected. */
  protected readonly votesOnEverything = computed(() => {
    const progress = this.#votingProgress();
    return progress?.phase === 'started' && progress.everything;
  });
  /** There are results of a voting, which the person may open at any time. */
  readonly #hasResults = computed(() => this.voting()?.status === 'closed');
  readonly #openVotingId = computed(() => openVotingId(this.introduction.state()));
  /** Where the person wants to go while the voting is open: the card asks first. A voting that ends takes the question away. */
  protected readonly leaving = linkedSignal<string | null, 'skip' | 'end' | null>({
    source: this.#openVotingId,
    computation: () => null,
  });
  /** A step that is not done by doing something on the board is left with Next. */
  protected readonly hasNext = computed(() => {
    const step = this.step();
    const voting = this.votingPhase();
    return (
      step !== null &&
      step.goals.length === 0 &&
      this.timerPhase() !== 'waiting' &&
      voting !== 'waiting' &&
      voting !== 'started'
    );
  });
  /** The step that was just done; the timer and the voting step stay after they are done and say so themselves. */
  protected readonly doneTitle = computed(
    () =>
      this.introduction.done() ??
      (this.timerPhase() === 'started' || this.votingPhase() === 'closed'
        ? (this.step()?.title ?? null)
        : null),
  );

  /** The goals of a step that has several, to mark the ones that are reached. */
  protected readonly goals = computed(() => {
    const goals = this.step()?.goals ?? [];
    const reached = this.introduction.state()?.reached ?? [];
    return goals.length < 2
      ? []
      : goals.map(({ kind, label }) => ({ kind, label, reached: reached.includes(kind) }));
  });

  /** The control to highlight; the voting step has one only while the person needs it. */
  readonly #control = computed(() => {
    const phase = this.votingPhase();
    const needed =
      phase === null ||
      phase === 'found' ||
      this.votingParts().some(({ part, next }) => next && (part === 'start' || part === 'end'));
    return needed ? (this.step()?.control ?? null) : null;
  });

  protected readonly spot = signal<Spot | null>(null, { equal: samePlace });
  /** Where the card goes while the open results would cover it. */
  protected readonly moved = signal<CardPlace | null>(null, {
    equal: (a, b) =>
      a === b || (a?.top === b?.top && a?.right === b?.right && a?.width === b?.width),
  });

  constructor() {
    effect(() => {
      const board = {
        canShare: this.canShare(),
        timer: this.timerRunning(),
        voting: this.voting(),
        votable: this.votableCount(),
      };
      untracked(() => this.introduction.sees(board));
    });
    effect((onCleanup) => {
      const control = this.#control();
      const locate = () =>
        this.spot.set(control === null ? null : untracked(this.controlRect)(control));
      locate();
      if (control === null) return;
      const timer = setInterval(locate, LOCATE_MS);
      window.addEventListener('resize', locate);
      onCleanup(() => {
        clearInterval(timer);
        window.removeEventListener('resize', locate);
      });
    });
    // The results can be opened, moved and closed without the card knowing, so their place is read again and again.
    effect((onCleanup) => {
      if (!this.#hasResults()) {
        this.moved.set(null);
        return;
      }
      const place = () => this.moved.set(untracked(() => this.#placeBesideResults()));
      const timer = setInterval(place, LOCATE_MS);
      window.addEventListener('resize', place);
      onCleanup(() => {
        clearInterval(timer);
        window.removeEventListener('resize', place);
      });
    });
    inject(DestroyRef).onDestroy(() => this.introduction.leave());
  }

  #placeBesideResults(): CardPlace | null {
    const card = this.card().nativeElement;
    const results = this.controlRect()('results');
    return results === null
      ? null
      : cardPlace(
          this.#host.nativeElement.getBoundingClientRect(),
          card.offsetHeight,
          results,
          window.innerHeight,
        );
  }

  protected start(): void {
    this.introduction.start();
    this.#keepFocus();
  }

  protected skip(): void {
    this.#leave('skip');
  }

  protected end(): void {
    this.#leave('end');
  }

  /** Goes on, or ends the introduction; an open voting of this step locks the board, so that is asked about first. */
  #leave(to: 'skip' | 'end'): void {
    if (this.#openVotingId() === null) this.introduction[to]();
    else this.leaving.set(to);
    this.#keepFocus();
  }

  /** The answer to that question. */
  protected leaveVoting(how: 'end-voting' | 'leave-open' | 'stay'): void {
    const to = this.leaving();
    const voting = this.#openVotingId();
    this.leaving.set(null);
    if (to !== null && how !== 'stay') {
      if (how === 'end-voting' && voting !== null) this.endVotingRequested.emit(voting);
      this.introduction[to]();
    }
    this.#keepFocus();
  }

  /** The button goes when the canvas says the timer is gone, so the focus moves to the card at once. */
  protected stopTimer(): void {
    this.stopTimerRequested.emit();
    this.card().nativeElement.focus();
  }

  protected newBoard(): void {
    this.introduction.end();
    this.newBoardRequested.emit();
  }

  /** The pressed button may be gone: the focus stays in the card instead of falling back to the start of the page. */
  #keepFocus(): void {
    afterNextRender(
      () => {
        const card = this.card().nativeElement;
        if (!card.contains(document.activeElement)) card.focus();
      },
      { injector: this.#injector },
    );
  }

  protected onKeydown(event: KeyboardEvent): void {
    if (event.key === 'Escape') {
      event.stopPropagation();
      if (this.leaving() === null) this.end();
      else this.leaveVoting('stay');
    } else if (event.key === ' ' || event.key === 'Enter') {
      // Excalidraw listens on the document and would take the key from the button.
      event.stopPropagation();
    }
  }
}
