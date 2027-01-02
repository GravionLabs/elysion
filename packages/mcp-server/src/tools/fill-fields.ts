import { randomUUID } from 'node:crypto';
import { planFill } from '@elysion/board-fields';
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

const FIELD = z.object({
  index: z.int().describe('Its place in the list of the call, from 0.'),
  id: z.string(),
  name: z.string().nullable(),
});

export const fillFields = defineTool({
  name: 'fill_fields',
  title: 'Fill fields',
  description:
    'Types texts into the fields of a board, as a person would. Use it to prepare a board or to write down results; read_board shows the fields. A field that has content is left as it is and reported, unless `overwrite` is set for it. Everything of one call is written at once, and everybody who has the board open sees it. The board is read before the write and can be about 10 seconds old, so a text that somebody typed just now can be missed and replaced. The same call again changes nothing.',
  scope: 'boards:write',
  input: z.object({
    boardId: z.guid().describe('An id of list_boards or create_board.'),
    fields: z
      .array(
        z
          .object({
            ...PLACE_REF,
            text: z.string().max(5000).describe('What to write, as plain text.'),
            overwrite: z
              .boolean()
              .optional()
              .describe(
                'Replaces the text typed into this field. Only when the person wants that. Notes on the field stay.',
              ),
          })
          .refine(isOnePlace, ONE_PLACE),
      )
      .min(1)
      .max(100)
      .describe('The fields, each by its id, its name or its meaning.'),
  }),
  output: z.object({
    written: z.array(FIELD).describe('These have the new text now.'),
    unchanged: z.array(FIELD).describe('These had exactly this text already.'),
    notWritten: z
      .array(z.object({ index: FIELD.shape.index, reason: REASON, candidates: CANDIDATES }))
      .describe('These were left as they are.'),
  }),
  async run(client, { boardId, fields }) {
    const wishes = fields.map(({ text, overwrite, ...place }) => ({
      field: toPlaceRef(place),
      text,
      overwrite,
    }));
    const plan = planFill(await client.readElements(boardId), wishes, randomUUID);
    if (plan.elements.length > 0) await client.writeElements(boardId, plan.elements);
    return {
      written: plan.written,
      unchanged: plan.unchanged,
      notWritten: plan.refused.map((each) => ({ ...each, reason: REASONS[each.reason] })),
    };
  },
});
