import type { BoardInfo } from '../../app/board/board-api';
import { MAX_BOARD_NAME_LENGTH } from '../../app/board/board-api';
import { localizeTemplateInfo } from '../../app/board/built-in-templates';
import type { Language } from '../../app/shared/language';
import type { DemoBoard, DemoData } from '../store/demo-data';
import type { FileChange } from '../store/demo-store';
import { withPicture } from './board-content';
import type { DemoResponse, RouteCall } from './http';
import { created } from './http';
import { BUILT_IN_TEMPLATES } from './templates';
import { withBoard } from './with-board';

/** A random UUID. Not `crypto.randomUUID`: a page that is served over plain HTTP does not have it. */
export function newId(): string {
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

/** The board as the API answers with it: with its picture, and an example board with the name of its template in `language`. */
export function shown({ exampleTemplateId, ...board }: DemoBoard, language: Language): BoardInfo {
  const template = BUILT_IN_TEMPLATES.find(({ id }) => id === exampleTemplateId);
  return withPicture(
    template ? { ...board, name: localizeTemplateInfo(template, language).name } : board,
  );
}

/** The name of a board made from another one: "<name> (<label>)", with the name cut short when it would not fit. */
export function nameWithLabel(name: string, label: string): string {
  const suffix = ` (${label})`;
  return name.length + suffix.length <= MAX_BOARD_NAME_LENGTH
    ? name + suffix
    : name.slice(0, MAX_BOARD_NAME_LENGTH - suffix.length).trimEnd() + suffix;
}

/**
 * Adds a board that is made from the one in the address: `fill` stores its document first, then the board is added in one
 * transaction with what `complete` gives it, so the list never shows a board that is not complete. What was stored for a
 * board that is not made after all is removed again.
 */
export async function addFilledBoard(
  call: RouteCall,
  board: DemoBoard,
  fill: () => Promise<void>,
  complete: (source: DemoBoard, data: DemoData, files: FileChange[]) => void,
): Promise<DemoResponse> {
  let made = false;
  try {
    await fill();
    const answer = await withBoard(call, 'write', (source, data, files) => {
      complete(source, data, files);
      data.boards.push(board);
      return created(withPicture(board));
    });
    made = answer.status === 201;
    return answer;
  } finally {
    if (!made) await call.documents.remove(board.id);
  }
}
