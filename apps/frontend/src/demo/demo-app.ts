import { NgComponentOutlet } from '@angular/common';
import type { ElementRef } from '@angular/core';
import { Component, InjectionToken, effect, inject, signal, viewChild } from '@angular/core';
import { LOCAL_BOARD_RESET_EVENT } from '@elysion/frontend-canvas/src/local/local-board-socket';
import { App } from '../app/app';
import type { CanvasElement } from '../app/board/canvas-element';
import { LanguageService } from '../app/shared/language';
import { DEMO_DOCUMENTS, DEMO_STORE } from './demo-backend';
import { localStorageOrNull, resetDemo } from './reset';
import { DEMO_STRINGS } from './strings';

/** Opens the board list as on the first visit: with a new page, so that nothing of the old one is left in memory. */
export const START_AGAIN = new InjectionToken<() => void>('START_AGAIN', {
  factory: () => () => {
    history.replaceState(null, '', '#/');
    location.reload();
  },
});

/** Loads the page again where it is. */
export const LOAD_AGAIN = new InjectionToken<() => void>('LOAD_AGAIN', {
  factory: () => () => location.reload(),
});

/** The demo: the app below a bar that says what this is and brings back the first visit. */
@Component({
  host: {
    [`(window:${LOCAL_BOARD_RESET_EVENT})`]: 'boardRemoved()',
    '(window:focus)': 'refreshVoting()',
  },
  imports: [NgComponentOutlet],
  // The element of index.html. The app's own root has the same name, so the template cannot name it and uses an outlet.
  selector: 'app-root',
  styleUrl: './demo-app.scss',
  templateUrl: './demo-app.html',
})
export class DemoApp {
  readonly #store = inject(DEMO_STORE);
  readonly #documents = inject(DEMO_DOCUMENTS);
  readonly #startAgain = inject(START_AGAIN);
  readonly #loadAgain = inject(LOAD_AGAIN);

  protected readonly app = App;

  protected readonly texts = DEMO_STRINGS[inject(LanguageService).current];
  protected readonly docsUrl = 'https://gravionlabs.github.io/elysion/';
  protected readonly repositoryUrl = 'https://github.com/GravionLabs/elysion';

  protected readonly asking = signal(false);
  protected readonly resetting = signal(false);
  protected readonly failed = signal(false);

  private readonly resetButton = viewChild<ElementRef<HTMLElement>>('resetButton');
  private readonly confirmButton = viewChild<ElementRef<HTMLElement>>('confirmButton');

  constructor() {
    effect(() => this.confirmButton()?.nativeElement.focus());
  }

  /** The board on this page was deleted or reset, here or in another tab: its canvas is cut off and shows what is gone. */
  protected boardRemoved(): void {
    // The reset of this tab opens the board list itself when it is through.
    if (!this.resetting()) this.#loadAgain();
  }

  /** No service tells this tab what another one did with the voting, so the board asks when the visitor comes to it. */
  protected refreshVoting(): void {
    const canvas = document.querySelector<CanvasElement>('elysion-canvas');
    // A canvas that is not up yet asks by itself when it is.
    canvas?.refreshVoting?.().catch(() => undefined);
  }

  protected ask(): void {
    this.failed.set(false);
    this.asking.update((asking) => !asking);
  }

  protected cancel(): void {
    this.asking.set(false);
    this.resetButton()?.nativeElement.focus();
  }

  protected async reset(): Promise<void> {
    this.failed.set(false);
    this.resetting.set(true);
    try {
      await resetDemo(this.#store, this.#documents, localStorageOrNull());
      this.#startAgain();
    } catch {
      this.failed.set(true);
      this.resetting.set(false);
    }
  }
}
