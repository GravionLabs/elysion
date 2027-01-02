import { PEOPLE } from '../people';
import type { DemoData } from '../store/demo-data';
import { DEMO_DATA_VERSION } from '../store/demo-data';
import { newBoard } from './new-board';
import { newId } from './new-id';
import { join, record } from './sharing';
import { SAILBOAT_RETRO, SPRINT_PLANNING, STORY_MAPPING, WELCOME } from './templates';

const MINUTE_MS = 60_000;

/** The room of the first visit. A name that reads the same in both languages of the demo: it is content. */
export const EXAMPLE_ROOM_NAME = 'Team Phoenix';

/**
 * The data of the first visit: four example boards made from built-in templates, the welcome board first and starred, and
 * one room with the retrospective and the sprint planning board in it. Made-up people are members of the room and of the
 * retrospective board.
 */
export function firstVisit(now: Date): DemoData {
  const room = { id: newId(), name: EXAMPLE_ROOM_NAME, createdAt: now.toISOString() };
  const data: DemoData = {
    version: DEMO_DATA_VERSION,
    images: {},
    votings: {},
    snapshots: {},
    rooms: [room],
    templates: [],
    boards: [WELCOME, SAILBOAT_RETRO, SPRINT_PLANNING, STORY_MAPPING].map((template, index) => {
      // A minute apart, because the list is ordered by the time a board was made.
      const board = newBoard(template.en.name, new Date(now.getTime() - index * MINUTE_MS), {
        isFavorite: template === WELCOME,
        starterTemplateId: template.id,
        exampleTemplateId: template.id,
      });
      if (template === SAILBOAT_RETRO || template === SPRINT_PLANNING) board.roomId = room.id;
      return board;
    }),
    members: [],
    roomGroups: [],
    invitations: [],
    history: [],
  };
  // The boards are in the order of the templates above.
  const [, retrospective] = data.boards;
  const [bianca, chen, dana] = PEOPLE;
  const members = [
    { scope: 'room', id: room.id, userId: bianca.id, role: 'Editor' },
    { scope: 'room', id: room.id, userId: chen.id, role: 'Viewer' },
    { scope: 'board', id: retrospective.id, userId: dana.id, role: 'Editor' },
  ] as const;
  for (const { scope, id, userId, role } of members) {
    join(data, { scope, id }, userId, role);
    record(data, { scope, id }, 'member.added', { userId, role }, now);
  }
  return data;
}
