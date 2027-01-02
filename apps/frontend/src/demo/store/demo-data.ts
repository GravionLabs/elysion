import type { BoardInfo } from '../../app/board/board-api';

/**
 * The version of the stored data. Raise it with every change of {@link DemoData}: data of another version is removed and the
 * visitor starts again with the first visit.
 */
export const DEMO_DATA_VERSION = 1;

/** Everything the demo backend keeps. */
export interface DemoData {
  version: number;
  boards: BoardInfo[];
}
