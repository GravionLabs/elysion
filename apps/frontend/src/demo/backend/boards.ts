import type { BoardInfo } from '../../app/board/board-api';
import { MAX_BOARD_NAME_LENGTH } from '../../app/board/board-api';
import type { Member } from '../../app/share/members-api';
import { copyFiles, removeFiles } from './board-content';
import type { Route, RouteCall } from './http';
import { badRequest, created, noContent, ok } from './http';
import { addFilledBoard, nameWithLabel, newBoard } from './new-board';
import { DEMO_PERSON } from './person';
import { shown } from './shown-board';
import { removeSnapshots } from './snapshot-files';
import { withBoard } from './with-board';

const OWNER: Member = {
  userId: DEMO_PERSON.id,
  displayName: DEMO_PERSON.name,
  email: DEMO_PERSON.email ?? null,
  role: 'Owner',
};

/** The name of a create or rename as it is stored, or why it is refused (`Board.TryNormalizeName` of the business backend). */
function boardName(body: unknown): { name: string } | { refused: string } {
  const raw = (body as { name?: unknown } | null | undefined)?.name;
  if (typeof raw !== 'string') return { refused: 'A board needs a name.' };
  const name = raw.trim();
  return name.length >= 1 && name.length <= MAX_BOARD_NAME_LENGTH
    ? { name }
    : { refused: `The name must be between 1 and ${MAX_BOARD_NAME_LENGTH} characters.` };
}

/** Duplicates a board with its content, images and picture; its votings and versions stay with it. */
async function duplicate(call: RouteCall) {
  const found = await withBoard(call, 'read', (board) => ok(shown(board, call.language)));
  if (found.status !== 200) return found;
  const source = found.body as BoardInfo;
  // As it was before the document was copied: a template that is taken meanwhile is not in the document yet.
  const copy = newBoard(nameWithLabel(source.name, 'copy'), call.now, {
    starterTemplateId: source.starterTemplateId,
  });
  return addFilledBoard(
    call,
    copy,
    () => call.documents.copy(source.id, copy.id),
    (board, data, files) => copyFiles(board, copy, data, files, call.now),
  );
}

/** Deletes a board: first from the list, so that a tab that shows it finds no board when it loads again. */
async function remove(call: RouteCall) {
  const id = call.params['id'].toLowerCase();
  const answer = await withBoard(call, 'write', (board, data, files) => {
    data.boards.splice(data.boards.indexOf(board), 1);
    removeFiles(board.id, data, files);
    removeSnapshots(board.id, data, files);
    delete data.votings[board.id];
    return noContent();
  });
  if (answer.status === 204) await call.documents.remove(id);
  return answer;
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
    answer: remove,
  },
  {
    // The copy is a board of its own: in no room, without the star and never opened.
    method: 'POST',
    path: '/api/boards/:id/duplicate',
    answer: duplicate,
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
    // Nobody else is on a board yet (#1355).
    method: 'GET',
    path: '/api/boards/:id/members',
    answer: (call) => withBoard(call, 'read', () => ok([OWNER])),
  },
];
