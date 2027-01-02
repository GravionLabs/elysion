import type { DemoData } from '../store/demo-data';
import { DEMO_DATA_VERSION } from '../store/demo-data';
import { newBoard } from './new-board';
import { BRAINSTORMING, KANBAN, RETROSPECTIVE, WELCOME } from './templates';

const MINUTE_MS = 60_000;

/** The data of the first visit: a board per built-in template, the welcome board first and starred. */
export function firstVisit(now: Date): DemoData {
  return {
    version: DEMO_DATA_VERSION,
    images: {},
    votings: {},
    snapshots: {},
    boards: [WELCOME, RETROSPECTIVE, KANBAN, BRAINSTORMING].map((template, index) =>
      // A minute apart, because the list is ordered by the time a board was made.
      newBoard(template.name, new Date(now.getTime() - index * MINUTE_MS), {
        isFavorite: template === WELCOME,
        starterTemplateId: template.id,
        exampleTemplateId: template.id,
      }),
    ),
  };
}
