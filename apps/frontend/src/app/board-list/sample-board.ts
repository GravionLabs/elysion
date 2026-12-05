import { Injectable, inject, signal } from '@angular/core';
import type { Observable } from 'rxjs';
import { catchError, of, tap } from 'rxjs';
import type { BoardInfo } from '../board/board-api';
import { BoardApi } from '../board/board-api';
import { LanguageService } from '../shared/language';

/** Where the hint about the sample board keeps the board's id until it is dismissed. */
export const SAMPLE_HINT_KEY = 'elysion.sample-board-hint';

/**
 * The first run (#960): the backend makes every person one sample board, "Welcome to Elysion", the first time it is asked, and
 * the board list asks when it loads. When the board was made now, the list shows a hint about it until it is dismissed; the
 * hint is remembered in this browser, the board itself once per person on the server.
 */
@Injectable({ providedIn: 'root' })
export class SampleBoard {
  readonly #api = inject(BoardApi);
  readonly #language = inject(LanguageService).current;
  #asked = false;

  /** The sample board when it was made while the app runs, else `null`. */
  readonly made = signal<BoardInfo | null>(null);

  /** The id of the sample board the hint is about, or `null` when there is no hint to show. */
  readonly hintBoardId = signal<string | null>(readHint());

  /**
   * Asks for the sample board once while the app runs and answers it when it was made now, else `null`. A failure only means no
   * sample board for now: it is asked again on the next load.
   */
  offer(): Observable<BoardInfo | null> {
    if (this.#asked) {
      return of(null);
    }
    this.#asked = true;
    return this.#api.createSampleBoard(this.#language).pipe(
      tap((board) => {
        if (board) {
          this.made.set(board);
          this.#showHint(board.id);
        }
      }),
      catchError(() => {
        this.#asked = false;
        return of(null);
      }),
    );
  }

  dismissHint(): void {
    this.hintBoardId.set(null);
    try {
      localStorage.removeItem(SAMPLE_HINT_KEY);
    } catch {
      // Blocked storage: the hint was only kept in memory.
    }
  }

  #showHint(boardId: string): void {
    this.hintBoardId.set(boardId);
    try {
      localStorage.setItem(SAMPLE_HINT_KEY, boardId);
    } catch {
      // Private mode or blocked storage: the hint lasts until the page is left.
    }
  }
}

function readHint(): string | null {
  try {
    return localStorage.getItem(SAMPLE_HINT_KEY);
  } catch {
    return null;
  }
}
