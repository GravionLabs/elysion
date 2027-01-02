import { randomUUID } from 'node:crypto';
import { NOTE_COLORS, planNotes } from '@elysion/board-fields';
import * as z from 'zod/v4';
import {
  CANDIDATES,
  ONE_PLACE,
  PLACE_REF,
  REASON,
  REASONS,
  isOnePlace,
  toPlaceRef,
} from './places.js';
import { defineTool } from './tool.js';

const INDEX = z.int().describe('The place of its text in the call, from 0.');

export const addNotes = defineTool({
  name: 'add_notes',
  title: 'Add notes',
  description:
    'Puts sticky notes into a field or an area of a board, each in a free place, so that they cover nothing. Use it to collect ideas or points for a workshop, or for a field that is locked; for one text in a field use fill_fields. Everything of one call is written at once, and everybody who has the board open sees it. What does not fit is reported and not written. The board is read before the write and can be about 10 seconds old, so a note can land on something that was put there just now. The same call again adds the notes again.',
  scope: 'boards:write',
  input: z.object({
    boardId: z.guid().describe('An id of list_boards or create_board.'),
    place: z
      .object(PLACE_REF)
      .refine(isOnePlace, ONE_PLACE)
      .describe('The field or the area, by its id, its name or its meaning.'),
    texts: z
      .array(z.string().max(5000))
      .min(1)
      .max(50)
      .describe('One note for each text. A note has room for a few short sentences.'),
    color: z.enum(NOTE_COLORS).optional().describe('The color of the notes, yellow without it.'),
  }),
  output: z.object({
    written: z
      .array(z.object({ index: INDEX, id: z.string().describe('The id of the new note.') }))
      .describe('These notes are on the board now.'),
    notWritten: z
      .array(z.object({ index: INDEX, reason: REASON, candidates: CANDIDATES }))
      .describe('There are no notes for these texts.'),
  }),
  async run(client, { boardId, place, texts, color = 'yellow' }) {
    const wish = { place: toPlaceRef(place), texts, color };
    const plan = planNotes(await client.readElements(boardId), wish, randomUUID);
    if (plan.elements.length > 0) await client.writeElements(boardId, plan.elements);
    return {
      written: plan.written,
      notWritten: plan.refused.map((each) => ({ ...each, reason: REASONS[each.reason] })),
    };
  },
});
