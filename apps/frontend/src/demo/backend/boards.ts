import type { BoardInfo } from '../../app/board/board-api';
import { MAX_BOARD_NAME_LENGTH, isStoredBoardId } from '../../app/board/board-api';
import { localizeTemplateInfo } from '../../app/board/built-in-templates';
import type { Language } from '../../app/shared/language';
import type { DemoBoard } from '../store/demo-data';
import type { DemoResponse, Route, RouteCall } from './http';
import { badRequest, created, noContent, notFound, ok } from './http';
import { DEMO_PERSON } from './person';
import { BUILT_IN_TEMPLATES } from './templates';

/** A random UUID. Not `crypto.randomUUID`: a page that is served over plain HTTP does not have it. */
function newId(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = [...bytes].map((byte) => byte.toString(16).padStart(2, '0')).join('');
  return [
    hex.slice(0, 8),
    hex.slice(8, 12),
    hex.slice(12, 16),
    hex.slice(16, 20),
    hex.slice(20),
  ].join('-');
}

/** A new board of the demo person, in no room. */
export function newBoard(
  name: string,
  now: Date,
  more: Pick<DemoBoard, 'isFavorite' | 'starterTemplateId' | 'exampleTemplateId'> = {},
): DemoBoard {
  const id = newId();
  return {
    id,
    name,
    createdAt: now.toISOString(),
    roomId: null,
    path: `/board/${id}`,
    thumbnailUpdatedAt: null,
    hasThumbnail: false,
    lastOpenedAt: null,
    isFavorite: false,
    starterTemplateId: null,
    contentUpdatedAt: null,
    ...more,
  };
}

/** The board as the API answers with it: an example board has the name of its template in `language`. */
function shown({ exampleTemplateId, ...board }: DemoBoard, language: Language): BoardInfo {
  const template = BUILT_IN_TEMPLATES.find(({ id }) => id === exampleTemplateId);
  return template ? { ...board, name: localizeTemplateInfo(template, language).name } : board;
}

/** The name of a create or rename as it is stored, or why it is refused (`Board.TryNormalizeName` of the business backend). */
function boardName(body: unknown): { name: string } | { refused: string } {
  const raw = (body as { name?: unknown } | null | undefined)?.name;
  if (typeof raw !== 'string') return { refused: 'A board needs a name.' };
  const name = raw.trim();
  return name.length >= 1 && name.length <= MAX_BOARD_NAME_LENGTH
    ? { name }
    : { refused: `The name must be between 1 and ${MAX_BOARD_NAME_LENGTH} characters.` };
}

/** "<name> (copy)", with the name cut short when it would not fit (`CopyName` of the business backend). */
function copyName(name: string): string {
  const suffix = ' (copy)';
  return name.length + suffix.length <= MAX_BOARD_NAME_LENGTH
    ? name + suffix
    : name.slice(0, MAX_BOARD_NAME_LENGTH - suffix.length).trimEnd() + suffix;
}

/** Answers with what `work` makes of the board in the address, or 404 when there is none. */
function withBoard(
  { params, store }: RouteCall,
  mode: 'read' | 'write',
  work: (board: DemoBoard, boards: DemoBoard[]) => DemoResponse,
): DemoResponse | Promise<DemoResponse> {
  const id = params['id'].toLowerCase();
  if (!isStoredBoardId(id)) return notFound();
  return store.transaction(mode, ({ boards }) => {
    const board = boards.find((candidate) => candidate.id === id);
    return board ? work(board, boards) : notFound();
  });
}

const setFavorite = (call: RouteCall, isFavorite: boolean) =>
  withBoard(call, 'write', (board) => {
    board.isFavorite = isFavorite;
    return noContent();
  });

export const boardRoutes: Route[] = [
  {
    method: 'GET',
    path: '/api/boards',
    answer: ({ store, language }) =>
      store.transaction('read', ({ boards }) =>
        ok(
          boards
            .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
            .map((board) => shown(board, language)),
        ),
      ),
  },
  {
    method: 'POST',
    path: '/api/boards',
    answer: ({ body, store, now }) => {
      const checked = boardName(body);
      if ('refused' in checked) return badRequest(checked.refused);
      const board = newBoard(checked.name, now);
      return store.transaction('write', ({ boards }) => {
        boards.push(board);
        return created(board);
      });
    },
  },
  {
    // The welcome board is one of the boards of the first visit, so there is never another one to make.
    method: 'POST',
    path: '/api/boards/sample',
    answer: () => ok(null),
  },
  {
    method: 'GET',
    path: '/api/boards/:id',
    answer: (call) => withBoard(call, 'read', (board) => ok(shown(board, call.language))),
  },
  {
    // The demo person owns every board. Without an answer the page of a board offers no renaming.
    method: 'GET',
    path: '/api/boards/:id/membership/me',
    answer: (call) =>
      withBoard(call, 'read', ({ id }) =>
        ok({ boardId: id, role: 'owner', userId: DEMO_PERSON.id }),
      ),
  },
  {
    method: 'PATCH',
    path: '/api/boards/:id',
    answer: (call) => {
      const checked = boardName(call.body);
      if ('refused' in checked) return badRequest(checked.refused);
      return withBoard(call, 'write', (board) => {
        board.name = checked.name;
        delete board.exampleTemplateId;
        return ok(shown(board, call.language));
      });
    },
  },
  {
    method: 'DELETE',
    path: '/api/boards/:id',
    answer: (call) =>
      withBoard(call, 'write', (board, boards) => {
        boards.splice(boards.indexOf(board), 1);
        return noContent();
      }),
  },
  {
    // The copy is a board of its own: in no room, without the star and never opened.
    method: 'POST',
    path: '/api/boards/:id/duplicate',
    answer: (call) =>
      withBoard(call, 'write', (board, boards) => {
        const copy = newBoard(copyName(shown(board, call.language).name), call.now, {
          starterTemplateId: board.starterTemplateId,
        });
        boards.push(copy);
        return created(copy);
      }),
  },
  {
    method: 'POST',
    path: '/api/boards/:id/open',
    answer: (call) =>
      withBoard(call, 'write', (board) => {
        board.lastOpenedAt = call.now.toISOString();
        return noContent();
      }),
  },
  {
    method: 'PUT',
    path: '/api/boards/:id/favorite',
    answer: (call) => setFavorite(call, true),
  },
  {
    method: 'DELETE',
    path: '/api/boards/:id/favorite',
    answer: (call) => setFavorite(call, false),
  },
  {
    // No board of the demo has a picture.
    method: 'GET',
    path: '/api/boards/:id/thumbnail',
    answer: () => notFound(),
  },
];
