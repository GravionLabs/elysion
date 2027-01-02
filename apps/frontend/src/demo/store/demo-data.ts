import type { BoardInfo } from '../../app/board/board-api';

/**
 * The version of the stored data. Raise it with every change of {@link DemoData}: data of another version is removed and the
 * visitor starts again with the first visit.
 */
export const DEMO_DATA_VERSION = 2;

/** A board as the demo stores it. */
export interface DemoBoard extends BoardInfo {
  /**
   * Set for an example board until the visitor renames it: its name is then the one of this template in the language of the
   * running copy, and `name` is not shown.
   */
  exampleTemplateId?: string;
}

/** Everything the demo backend keeps. */
export interface DemoData {
  version: number;
  boards: DemoBoard[];
}
