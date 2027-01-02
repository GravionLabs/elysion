import { createHash } from 'node:crypto';
import { readBoard as readFields } from '@elysion/board-fields';
import * as z from 'zod/v4';
import { ElysionError } from '../elysion-client.js';
import { partOf, stepsOf } from './board-parts.js';
import { CURSOR, defineTool, NEXT } from './tool.js';

const MORE = z
  .literal(true)
  .optional()
  .describe('The text goes on in the next entry with the same id, which can be in the next part.');
const CONTINUED = z
  .literal(true)
  .optional()
  .describe('It began in the part before, and this is the rest of it.');

const CONTENTS = {
  contents: z
    .array(
      z.object({
        id: z.string(),
        kind: z
          .enum(['typed', 'note', 'text'])
          .describe('typed: written into the field; note: a sticky note; text: a loose text.'),
        text: z.string(),
        more: MORE,
      }),
    )
    .describe('What people wrote, in reading order.'),
  labels: z
    .array(z.object({ id: z.string(), text: z.string(), more: MORE }))
    .describe('Headings and hints of the template.'),
  stamps: z
    .array(z.object({ stamp: z.string(), count: z.number() }))
    .describe('How many stamps of each kind lie here, such as ThumbsUp.'),
};

const PLACE = {
  continued: CONTINUED,
  ...CONTENTS,
  fields: z
    .array(
      z.object({
        id: z.string(),
        name: z.string().nullable(),
        meaning: z
          .object({ kind: z.string(), part: z.string(), number: z.number() })
          .nullable()
          .describe(
            'What the field is for, the same in every language: part `who` of `action` 1 is who does the first action. `past-action` is an action of an earlier meeting.',
          ),
        doubleName: z.boolean().describe('Another field of the board has the same name.'),
        doubleMeaning: z.boolean().describe('Another field of the board has the same meaning.'),
        continued: CONTINUED,
        ...CONTENTS,
      }),
    )
    .describe('The named places to fill in, in reading order, with what lies in each.'),
};

/** What a cursor stands for: the board and the area it is for, where to go on, and the content at that time. */
const POSITION = z.tuple([z.string(), z.string().nullable(), z.int().min(0), z.string()]);

const toCursor = (position: z.infer<typeof POSITION>) =>
  Buffer.from(JSON.stringify(position)).toString('base64url');

function fromCursor(cursor: string, boardId: string, areaId: string | null) {
  let value: unknown;
  try {
    value = JSON.parse(Buffer.from(cursor, 'base64url').toString());
  } catch {
    // Refused below.
  }
  const position = POSITION.safeParse(value).data;
  if (position?.[0] !== boardId || position[1] !== areaId) {
    throw new ElysionError(
      'This cursor is not one of this board and area. Use the "next" of the result before with the same boardId and areaId, or leave the cursor out to start again.',
    );
  }
  return { start: position[2], content: position[3] };
}

export const readBoard = defineTool({
  name: 'read_board',
  title: 'Read a board',
  description:
    'Reads what is on a board: its areas with their fields, the texts and notes in them, and counted stamps, each with its id. Use it when the person asks about the content of a board, for example the actions agreed in a retrospective; list_boards has the id. A large board comes in parts: go on with `next` until it is null before you say that something is not there. It shows the board as it was last saved, which can be about 10 seconds old, so a change made just now can be missing.',
  scope: 'boards:read',
  input: z.object({
    boardId: z.guid().describe('An id of list_boards.'),
    areaId: z
      .string()
      .min(1)
      .max(200)
      .optional()
      .describe('Only this area (an id of an earlier result). Without it the whole board.'),
    cursor: CURSOR,
  }),
  output: z.object({
    areas: z
      .array(z.object({ id: z.string(), name: z.string().nullable(), ...PLACE }))
      .describe('The frames of the board, in reading order.'),
    outside: z
      .object(PLACE)
      .nullable()
      .describe('What is in no area; null when it is not in this part.'),
    changed: z
      .boolean()
      .describe(
        'Somebody changed the board since the part before: something can be missing or double. Start again without a cursor when that matters.',
      ),
    next: NEXT,
  }),
  async run(client, { boardId, areaId, cursor }) {
    const area = areaId ?? null;
    const from = cursor === undefined ? undefined : fromCursor(cursor, boardId, area);
    const steps = stepsOf(readFields(await client.readElements(boardId)), areaId);
    if (areaId !== undefined && steps.length === 0) {
      throw new ElysionError(
        'The board has no area with this id. Read the board without areaId to see its areas.',
      );
    }
    const content = createHash('sha256').update(JSON.stringify(steps)).digest('base64url');
    const { nextStart, ...part } = partOf(steps, from?.start ?? 0);
    return {
      ...part,
      changed: from !== undefined && from.content !== content,
      next: nextStart === null ? null : toCursor([boardId, area, nextStart, content]),
    };
  },
});
