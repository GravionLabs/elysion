import { MAX_BOARD_NAME_LENGTH } from '../../app/board/board-api';
import type { DemoBoard, DemoData } from '../store/demo-data';
import type { FileChange } from '../store/demo-store';
import { withPicture } from './board-content';
import type { DemoResponse, RouteCall } from './http';
import { created } from './http';
import { newId } from './new-id';
import { withBoard } from './with-board';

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
