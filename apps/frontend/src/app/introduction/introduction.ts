import { Service, computed, signal } from '@angular/core';
import type { UserActionKind } from '../board/canvas-element';
import {
  type IntroductionBoard,
  type IntroductionEvent,
  type IntroductionState,
  isOver,
  next,
  offerOn,
  readState,
  startOn,
} from './introduction-flow';
import { INTRODUCTION_STEPS } from './introduction-steps';

/** Where this browser keeps the board of the introduction and how far the person is. */
export const INTRODUCTION_KEY = 'elysion.introduction';

/** The introduction on the sample board (#1311): its state, kept in this browser only. The rules are in `introduction-flow.ts`. */
@Service()
export class Introduction {
  /** The browser refused to store something: what is stored is older than what is known here. */
  #blocked = false;
  /** What the card said about the board, or `null` without a card. */
  #board: IntroductionBoard | null = null;
  readonly #state = signal(this.#read());
  /** The introduction was finished just now and the card has not been closed yet. */
  readonly #farewell = signal(false);

  readonly state = this.#state.asReadonly();

  /** The title of the step that was just done, until the next change. */
  readonly done = signal<string | null>(null);

  /** The board the card is shown on, or `null`. */
  readonly boardId = computed(() => {
    const state = this.#state();
    return state && (!isOver(state) || this.#farewell()) ? state.boardId : null;
  });

  /** The person opened their sample board as its editor. */
  offer(boardId: string): void {
    this.#store(offerOn(this.#latest(), boardId, INTRODUCTION_STEPS));
  }

  start(): void {
    this.#apply({ type: 'start' });
  }

  /** From the canvas menu: on this board from the first step, also while it runs or after it is over. */
  startOn(boardId: string): void {
    this.#farewell.set(false);
    this.done.set(null);
    this.#store(startOn(boardId, INTRODUCTION_STEPS));
  }

  /** Goes on to the next step: Skip, and Next in a step that has it. */
  skip(): void {
    this.#apply({ type: 'skip' });
  }

  /** Not now, End and Escape; after the last step it closes the card. */
  end(): void {
    this.#apply({ type: 'end' });
    this.#farewell.set(false);
  }

  /** The person did this on that board. */
  did(boardId: string, kind: UserActionKind): void {
    if (this.#latest()?.boardId === boardId) this.#apply({ type: 'action', kind });
  }

  /** What is known about the board of the card. */
  sees(board: IntroductionBoard): void {
    if (this.#board === null) {
      // The first look: what was there before was not seen to start.
      this.#board = { ...board, voting: undefined };
      this.#apply({ type: 'board' });
    }
    this.#board = board;
    this.#apply({ type: 'board' });
  }

  /** The card is gone, with the board or the right to edit it: what it said about the last step is not said again. */
  leave(): void {
    this.#board = null;
    this.#farewell.set(false);
    this.done.set(null);
  }

  #apply(event: IntroductionEvent): void {
    const before = this.#latest();
    if (!before) return;
    const after = next(before, event, INTRODUCTION_STEPS, this.#board);
    if (after === before) {
      this.#state.set(before); // another tab may have changed it
      return;
    }
    const left = after.stepId !== before.stepId || after.status === 'finished';
    this.done.set(
      left && event.type === 'action'
        ? (INTRODUCTION_STEPS.find((step) => step.id === before.stepId)?.title ?? null)
        : null,
    );
    if (after.status === 'finished') this.#farewell.set(true);
    this.#store(after);
  }

  /** What another tab made of it meanwhile, else what is known here: an end holds for the whole browser. */
  #latest(): IntroductionState | null {
    return this.#read() ?? this.#state();
  }

  #read(): IntroductionState | null {
    if (this.#blocked) return null;
    try {
      return readState(localStorage.getItem(INTRODUCTION_KEY), INTRODUCTION_STEPS);
    } catch {
      return null;
    }
  }

  #store(state: IntroductionState): void {
    this.#state.set(state);
    try {
      localStorage.setItem(INTRODUCTION_KEY, JSON.stringify(state));
      this.#blocked = false;
    } catch {
      // Private mode or blocked storage: a reload starts over.
      this.#blocked = true;
    }
  }
}
