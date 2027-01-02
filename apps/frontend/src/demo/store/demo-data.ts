import type { BoardInfo } from '../../app/board/board-api';

/**
 * The version of the stored data. Raise it with every change of {@link DemoData}: data of another version is removed and the
 * visitor starts again with the first visit.
 */
export const DEMO_DATA_VERSION = 2;

/** Everything the demo backend keeps, besides the bytes of files (`DemoStore.file`) and the documents of the boards. */
export interface DemoData {
  version: number;
  boards: BoardInfo[];
  /** The ids of the images on a board, by the id of the board. */
  images: Record<string, string[]>;
}
