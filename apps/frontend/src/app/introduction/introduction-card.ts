import type { ElementRef } from '@angular/core';
import {
  Component,
  DestroyRef,
  Injector,
  afterNextRender,
  computed,
  effect,
  inject,
  input,
  signal,
  untracked,
  viewChild,
} from '@angular/core';
import type { CanvasControlName } from '../board/canvas-element';
import { Introduction } from './introduction';
import { INTRODUCTION_STEPS } from './introduction-steps';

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
 */
@Component({
  selector: 'app-introduction-card',
  styleUrl: './introduction-card.scss',
  templateUrl: './introduction-card.html',
})
export class IntroductionCard {
  protected readonly introduction = inject(Introduction);
  readonly #injector = inject(Injector);

  /** Where a control of the canvas is in the window, or `null` when it is not shown. */
  readonly controlRect = input.required<(name: CanvasControlName) => DOMRect | null>();

  private readonly card = viewChild.required<ElementRef<HTMLElement>>('card');

  protected readonly status = computed(() => this.introduction.state()?.status);
  readonly #stepIndex = computed(() =>
    INTRODUCTION_STEPS.findIndex((step) => step.id === this.introduction.state()?.stepId),
  );
  protected readonly step = computed(() =>
    this.status() === 'running' ? (INTRODUCTION_STEPS[this.#stepIndex()] ?? null) : null,
  );
  protected readonly stepNumber = computed(() => this.#stepIndex() + 1);
  protected readonly stepCount = INTRODUCTION_STEPS.length;

  /** The goals of a step that has several, to mark the ones that are reached. */
  protected readonly goals = computed(() => {
    const goals = this.step()?.goals ?? [];
    const reached = this.introduction.state()?.reached ?? [];
    return goals.length < 2
      ? []
      : goals.map(({ kind, label }) => ({ kind, label, reached: reached.includes(kind) }));
  });

  protected readonly spot = signal<Spot | null>(null, { equal: samePlace });

  constructor() {
    effect((onCleanup) => {
      const control = this.step()?.control ?? null;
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
    inject(DestroyRef).onDestroy(() => this.introduction.leave());
  }

  protected start(): void {
    this.introduction.start();
    this.#keepFocus();
  }

  protected skip(): void {
    this.introduction.skip();
    this.#keepFocus();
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
      this.introduction.end();
    } else if (event.key === ' ' || event.key === 'Enter') {
      // Excalidraw listens on the document and would take the key from the button.
      event.stopPropagation();
    }
  }
}
