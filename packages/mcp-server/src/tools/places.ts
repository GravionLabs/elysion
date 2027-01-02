import type { PlaceRef, Refusal } from '@elysion/board-fields';
import * as z from 'zod/v4';

/** How a tool is told a field or an area; `toPlaceRef` takes it apart. */
export const PLACE_REF = {
  id: z.string().min(1).max(200).optional().describe('Its id in read_board.'),
  name: z.string().min(1).max(200).optional().describe('Its name in read_board.'),
  meaning: z
    .object({ kind: z.string().max(50), part: z.string().max(50), number: z.int() })
    .optional()
    .describe('Its meaning in read_board, for example part `who` of `action` 1.'),
};

interface PlaceInput {
  id?: string | undefined;
  name?: string | undefined;
  meaning?: { kind: string; part: string; number: number } | undefined;
}

export const isOnePlace = ({ id, name, meaning }: PlaceInput): boolean =>
  [id, name, meaning].filter((value) => value !== undefined).length === 1;
export const ONE_PLACE = 'Give exactly one of id, name and meaning.';

export function toPlaceRef({ id, name, meaning }: PlaceInput): PlaceRef {
  if (id !== undefined) return { id };
  if (name !== undefined) return { name };
  if (meaning !== undefined) return { meaning };
  throw new Error(ONE_PLACE); // The schema refuses this.
}

/** What the agent is told. */
export const REASONS: Readonly<Record<Refusal, string>> = {
  'not-found':
    'The board has nothing with this id, name or meaning. read_board shows what there is.',
  double:
    'The board has more than one with this name or meaning. Use one of the ids in `candidates`.',
  repeated: 'This field is in the list a second time; only the first one counts.',
  'empty-text': 'The text is empty. No tool deletes a text.',
  locked:
    'The field is locked, so people cannot type into it either. Put a note on it with add_notes.',
  'not-typable':
    'Nothing can be typed into this, because it is an area, a picture or a line. Put a note on it with add_notes.',
  'has-content':
    'Something is written there already. Set `overwrite` for this field only if the person wants the typed text replaced.',
  'several-texts':
    'More than one text is typed into this field. A person has to choose in the app.',
  'too-long': 'The text does not fit, not even in the smallest size. Shorten it.',
  'no-space': 'There is no free place for this note. Use another field or area.',
};

export const REASON = z.string().describe('Why it was not written.');
export const CANDIDATES = z
  .array(z.string())
  .describe('The ids to choose from when a name or a meaning is there more than once.');
