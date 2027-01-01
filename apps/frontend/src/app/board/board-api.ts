import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import type { Observable } from 'rxjs';
import { catchError, defer, map, of, tap, throwError } from 'rxjs';
import { ServerClock } from './server-clock';

/** A board as the BFF's `/api/boards` returns it. */
export interface BoardInfo {
  id: string;
  name: string;
  createdAt: string;
  /** The room the board is in, or `null` (ADR 0019). */
  roomId: string | null;
  /** The route that opens the board. */
  path: string;
  /** When the picture of the card was made, or `null`/absent when the board has none (#729). */
  thumbnailUpdatedAt?: string | null;
  hasThumbnail?: boolean;
  /** When the user last opened the board, or `null`/absent when never (#730). */
  lastOpenedAt?: string | null;
  /** Whether the user starred the board (#730). */
  isFavorite?: boolean;
  /** The template the board's canvas is to start with (the sample board's, #960), until a writer took it. */
  starterTemplateId?: string | null;
  /** When the content was last saved, or `null`/absent when never (or from an older BFF) (#1282). */
  contentUpdatedAt?: string | null;
}

/** What the user may do on a board: the shell shows Share to owners and a read-only canvas to viewers. */
export type BoardRole = 'owner' | 'editor' | 'viewer';

/** What the user is on a board: their role, and who they are to the business backend. */
export interface Membership {
  role: BoardRole;
  userId: string | null;
}

/** The longest name the business backend accepts. */
export const MAX_BOARD_NAME_LENGTH = 120;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Whether an id can be a stored board's; other ids (such as `default`) are rooms without a record. */
export function isStoredBoardId(id: string): boolean {
  return UUID.test(id);
}

/** What the BFF knows about the id of a board page. */
export type BoardLookup =
  | { status: 'found'; board: BoardInfo }
  /** A stored board id for which there is no board: it never existed or it was deleted. */
  | { status: 'missing' }
  /** Not a stored board's id, so no record is expected (the room `default`). */
  | { status: 'room' }
  /** The BFF failed: carry on without a name rather than break the page. */
  | { status: 'unavailable' };

/** The answer of `POST /api/realtime/token`: the board-scoped credential for the realtime service. */
export interface RealtimeToken {
  token: string;
  /** When it expires, ISO 8601: it lives for about a minute, so one is fetched for every connection. */
  expiresAt: string;
  /** The server's time in epoch milliseconds when it answered; missing from an older BFF. */
  serverTime?: number;
}

@Injectable({ providedIn: 'root' })
export class BoardApi {
  readonly #http = inject(HttpClient);
  readonly #serverClock = inject(ServerClock);

  /** What is known about this id: the board, that there is none, or that it is not a board id at all. */
  find(id: string): Observable<BoardLookup> {
    if (!isStoredBoardId(id)) {
      return of<BoardLookup>({ status: 'room' });
    }
    return this.#http.get<BoardInfo>(`/api/boards/${encodeURIComponent(id)}`).pipe(
      map((board): BoardLookup => ({ status: 'found', board })),
      catchError((error: unknown) =>
        of<BoardLookup>(
          error instanceof HttpErrorResponse && error.status === 404
            ? { status: 'missing' }
            : { status: 'unavailable' },
        ),
      ),
    );
  }

  /**
   * The board with this id, or `null` when it has no record: a room such as `default` is not a stored
   * board, an unknown id is a 404 and a failing BFF is not worth breaking the page for.
   */
  get(id: string): Observable<BoardInfo | null> {
    return this.find(id).pipe(map((lookup) => (lookup.status === 'found' ? lookup.board : null)));
  }

  /**
   * The user's role on a board and their user id in the business backend (`null` from a BFF that does not say it, #1120),
   * or `null`: none (a 404, which is also how a board the user may not see looks) or an
   * id that is not a stored board's. Any other failure is passed on: the caller must not take it for "no record".
   * A hint for what to show; the backend enforces the rules.
   */
  myMembership(id: string): Observable<Membership | null> {
    if (!isStoredBoardId(id)) {
      return of(null);
    }
    return this.#http
      .get<{ role: BoardRole; userId?: string }>(
        `/api/boards/${encodeURIComponent(id)}/membership/me`,
      )
      .pipe(
        map(({ role, userId }) => ({ role, userId: userId ?? null })),
        catchError((error: unknown) =>
          error instanceof HttpErrorResponse && error.status === 404
            ? of(null)
            : throwError(() => error),
        ),
      );
  }

  /**
   * A short-lived token that lets the canvas open this board's realtime connection. The BFF only gives one to a
   * user who has a role on the board: no role is a 403 (`HttpErrorResponse`), which callers must not retry.
   */
  realtimeToken(boardId: string): Observable<RealtimeToken> {
    return defer(() => {
      const sentAt = Date.now();
      return this.#http
        .post<RealtimeToken>('/api/realtime/token', { boardId })
        .pipe(tap(({ serverTime }) => this.#serverClock.measure(serverTime, sentAt, Date.now())));
    });
  }

  /** All boards, newest first. Fails when the BFF does: the list page has an error state for that. */
  list(): Observable<BoardInfo[]> {
    return this.#http.get<BoardInfo[]>('/api/boards');
  }

  /** Creates a board; the name is trimmed and checked by the backend (1 to 120 characters). */
  create(name: string): Observable<BoardInfo> {
    return this.#http.post<BoardInfo>('/api/boards', { name });
  }

  /**
   * The user's sample board, "Welcome to Elysion" (#960): the backend makes it the first time it is asked and answers `null` every
   * later time (also when an administrator turned it off). `language` names the board.
   */
  createSampleBoard(language: string): Observable<BoardInfo | null> {
    return this.#http
      .post<BoardInfo | null>('/api/boards/sample', { language })
      .pipe(map((board) => board ?? null));
  }

  /** Takes the board's starter template off it and answers its id, or `null` when it has none any more. */
  takeStarterTemplate(id: string): Observable<string | null> {
    return this.#http
      .delete<{
        templateId: string;
      } | null>(`/api/boards/${encodeURIComponent(id)}/starter-template`)
      .pipe(map((taken) => taken?.templateId ?? null));
  }

  /** Renames a board; the backend trims the name and checks it (1 to 120 characters). */
  rename(id: string, name: string): Observable<BoardInfo> {
    return this.#http.patch<BoardInfo>(`/api/boards/${encodeURIComponent(id)}`, { name });
  }

  /** A new board named "<name> (copy)" with a copy of the board's stored content. */
  duplicate(id: string): Observable<BoardInfo> {
    return this.#http.post<BoardInfo>(`/api/boards/${encodeURIComponent(id)}/duplicate`, null);
  }

  /** Puts a board in a room, or takes it out of its room with `null`. Needs write access on the board and Editor in the room. */
  moveToRoom(id: string, roomId: string | null): Observable<BoardInfo> {
    return this.#http.put<BoardInfo>(`/api/boards/${encodeURIComponent(id)}/room`, { roomId });
  }

  /** Tells the backend the user opened the board (it keeps one entry per few minutes); a failure is not worth telling anybody. */
  recordOpened(id: string): Observable<void> {
    return this.#http
      .post<void>(`/api/boards/${encodeURIComponent(id)}/open`, null)
      .pipe(catchError(() => of(undefined)));
  }

  /** Stars the board for the user, or takes the star away. */
  setFavorite(id: string, favorite: boolean): Observable<void> {
    const url = `/api/boards/${encodeURIComponent(id)}/favorite`;
    return favorite ? this.#http.put<void>(url, null) : this.#http.delete<void>(url);
  }

  /** Deletes a board and, in the business backend, its stored content. */
  delete(id: string): Observable<void> {
    return this.#http.delete<void>(`/api/boards/${encodeURIComponent(id)}`);
  }
}

/** The history state that has the board list open its New board dialog (the introduction, #1312). */
export const NEW_BOARD_STATE_KEY = 'newBoard';
