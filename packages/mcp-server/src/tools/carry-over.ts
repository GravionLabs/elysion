import { randomUUID } from 'node:crypto';
import { type CarryOverPlan, planCarryOver, planFill } from '@elysion/board-fields';
import * as z from 'zod/v4';
import { type ElysionClient, ElysionError } from '../elysion-client.js';
import { defineTool } from './tool.js';

type LeftReason = CarryOverPlan['left'][number]['reason'];

const REASONS: Partial<Record<LeftReason, string>> = {
  'no-what': 'The action has no text in What. A person has to write in the old board what to do.',
  'no-free-row':
    'The new board has no free row left for it. Rows with content are not overwritten.',
  'too-long':
    'The text does not fit, not even in the smallest size. Write a shorter one with fill_fields.',
  locked: 'The field in the new board is locked, so nobody can type into it.',
  'not-typable':
    'The field in the new board is an area, a picture or a line: nothing can be typed.',
  double:
    'The new board has more than one field with this meaning. fill_fields can write into one by its id.',
  'not-found': 'The row in the new board has no field for it.',
};
const reasonOf = (reason: LeftReason) => REASONS[reason] ?? 'The field cannot be written.';

const HOW_TO_FIX =
  'Nothing was guessed. In the app, a person can select each field and set its meaning with "Field name…" in the menu of the canvas.';
const PROBLEMS = {
  source: `No field of the old board has the meaning of an action, so there is nothing to carry over. ${HOW_TO_FIX}`,
  target: `No field of the new board has the meaning "what" of a past action, so there is no place for the actions. ${HOW_TO_FIX} Or make the new board from a template that has such fields, such as the big retrospective.`,
};

const NUMBER = z.int().describe('The number of the action in the old board.');
const ROW = z.int().describe('The number of the `past-action` in the new board.');
const SUCCESS = z
  .string()
  .describe('How the team wanted to see the success. It has no place in the new board; tell it.');

const INPUT = z.object({
  fromBoardId: z.guid().describe('The old board with the agreed actions. It is not changed.'),
  toBoardId: z.guid().describe('The new board. Not the same as the old one.'),
});

const OUTPUT = z.object({
  carried: z
    .array(
      z.object({
        number: NUMBER,
        row: ROW,
        what: z.string().describe('The text for What; by when is the line below it.'),
        who: z.string().describe('The text for Who, empty when the action has none.'),
        whoNotWritten: z
          .string()
          .nullable()
          .describe('Why Who stays empty although there is a text for it, otherwise null.'),
        success: SUCCESS,
      }),
    )
    .describe('The actions that go into the new board, and where.'),
  unchanged: z
    .array(z.object({ number: NUMBER, row: ROW, success: SUCCESS }))
    .describe('The new board has a past action with the same text in What already.'),
  notWritten: z
    .array(
      z.object({
        number: NUMBER,
        what: z.string(),
        who: z.string(),
        byWhen: z.string(),
        success: SUCCESS,
        reason: z.string().describe('Why it does not go into the new board.'),
      }),
    )
    .describe('The actions that are left out.'),
  problems: z
    .array(z.string())
    .describe('What is missing in a board as a whole. Tell the person; empty when nothing is.'),
});

async function planFor(client: ElysionClient, { fromBoardId, toBoardId }: z.output<typeof INPUT>) {
  if (fromBoardId.toLowerCase() === toBoardId.toLowerCase()) {
    throw new ElysionError(
      'The old and the new board are the same one. Nothing was written. Give two different boards.',
    );
  }
  const [source, target] = await Promise.all([
    client.readElements(fromBoardId),
    client.readElements(toBoardId),
  ]);
  return { target, plan: planCarryOver(source, target) };
}

const toResult = (plan: CarryOverPlan): z.input<typeof OUTPUT> => ({
  carried: plan.carried.map(({ action: { number, parts }, row, what, whoRefusal }) => ({
    number,
    row,
    what,
    who: parts.who,
    whoNotWritten: whoRefusal && reasonOf(whoRefusal),
    success: parts.success,
  })),
  unchanged: plan.present.map(({ action: { number, parts }, row }) => ({
    number,
    row,
    success: parts.success,
  })),
  notWritten: plan.left.map(({ action: { number, parts }, reason }) => ({
    number,
    what: parts.what,
    who: parts.who,
    byWhen: parts['by-when'],
    success: parts.success,
    reason: reasonOf(reason),
  })),
  problems: plan.withoutMeaning.map((board) => PROBLEMS[board]),
});

export const previewCarryOver = defineTool({
  name: 'preview_carry_over',
  title: 'Preview carrying actions over',
  description:
    'Shows what carry_over would do with the same input, and writes nothing. Use it to show the person which agreed actions of an old board would go where in a new one, and which not and why. Both boards are read as they were last saved, which can be about 10 seconds old.',
  scope: 'boards:read',
  input: INPUT,
  output: OUTPUT,
  async run(client, input) {
    return toResult((await planFor(client, input)).plan);
  },
});

export const carryOver = defineTool({
  name: 'carry_over',
  title: 'Carry actions over',
  description:
    'Writes the agreed actions of an old board (`action`) into the free rows for past actions of a new one (`past-action`, in the big retrospective "What did we agree on?"), with the person. Use it to prepare the next retrospective from the last one: list_boards finds the old board, create_board makes the new one, and preview_carry_over shows the result before. The old board is not changed, rows with content are not overwritten, and the same call again changes nothing. Status and Effect stay empty for the meeting. The past actions of the old board are not carried over: read_board shows them with their status, so offer the person to take open ones along with fill_fields. Both boards can be about 10 seconds old when they are read, so a text that somebody typed just now can be missed.',
  scope: 'boards:write',
  input: INPUT,
  output: OUTPUT,
  async run(client, input) {
    const { target, plan } = await planFor(client, input);
    const { elements } = planFill(target, plan.wishes, randomUUID);
    if (elements.length > 0) await client.writeElements(input.toBoardId, elements);
    return toResult(plan);
  },
});
