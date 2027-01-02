import type { BoardInfo } from '../../app/board/board-api';
import { isStoredBoardId } from '../../app/board/board-api';
import type { DemoData } from '../store/demo-data';
import type { FileChange } from '../store/demo-store';
import type { DemoResponse, RouteCall } from './http';
import { notFound } from './http';

/** Answers with what `work` makes of the board in the address, or 404 when there is none. All of it is one transaction. */
export function withBoard(
  { params, store }: RouteCall,
  mode: 'read' | 'write',
  work: (board: BoardInfo, data: DemoData, files: FileChange[]) => DemoResponse,
): DemoResponse | Promise<DemoResponse> {
  const id = params['id'].toLowerCase();
  if (!isStoredBoardId(id)) return notFound();
  return store.transaction(mode, (data, files) => {
    const board = data.boards.find((candidate) => candidate.id === id);
    return board ? work(board, data, files) : notFound();
  });
}
