import type { DemoData } from '../store/demo-data';
import { DEMO_DATA_VERSION } from '../store/demo-data';
import { newBoard } from './new-board';
import { newId } from './new-id';
import { BRAINSTORMING, KANBAN, RETROSPECTIVE, WELCOME } from './templates';

const MINUTE_MS = 60_000;

/** The room of the first visit. A name that reads the same in both languages of the demo: it is content. */
export const EXAMPLE_ROOM_NAME = 'Team Phoenix';

/**
 * The data of the first visit: a board per built-in template, the welcome board first and starred, and one room with the
 * retrospective and the Kanban board in it.
 */
export function firstVisit(now: Date): DemoData {
  const room = { id: newId(), name: EXAMPLE_ROOM_NAME, createdAt: now.toISOString() };
  return {
    version: DEMO_DATA_VERSION,
    images: {},
    votings: {},
    snapshots: {},
    rooms: [room],
    templates: [],
    boards: [WELCOME, RETROSPECTIVE, KANBAN, BRAINSTORMING].map((template, index) => {
      // A minute apart, because the list is ordered by the time a board was made.
      const board = newBoard(template.en.name, new Date(now.getTime() - index * MINUTE_MS), {
        isFavorite: template === WELCOME,
        starterTemplateId: template.id,
        exampleTemplateId: template.id,
      });
      if (template === RETROSPECTIVE || template === KANBAN) board.roomId = room.id;
      return board;
    }),
  };
}
