import { type Action, readActions } from './actions.js';
import { type Refusal, fieldsOf } from './find-place.js';
import type { MeaningKind, MeaningPart } from './meaning.js';
import { type FillWish, planFill } from './plan-fill.js';
import { type Board, readBoard } from './read-board.js';
import { cleanText } from './text-layout.js';

type OldAction = Action<'action'>;

export interface CarriedAction {
  action: OldAction;
  /** The number of the past action it becomes. */
  row: number;
  /** The text for What: by when is a line of its own below it. */
  what: string;
  /** Why Who stays empty although the action has one, otherwise `null`. */
  whoRefusal: Refusal | null;
}

export interface CarryOverPlan {
  /** What to type into the new board, for `planFill`. */
  wishes: FillWish[];
  carried: CarriedAction[];
  /** A past action of the new board has the same text in What already. */
  present: { action: OldAction; row: number }[];
  left: { action: OldAction; reason: Refusal | 'no-what' | 'no-free-row' }[];
  /** No field of the old board means an action, or none of the new one means What of a past action. */
  withoutMeaning: ('source' | 'target')[];
}

const numbersOf = (board: Board, kind: MeaningKind, part?: MeaningPart): Set<number> =>
  new Set(
    fieldsOf(board).flatMap(({ place: { meaning } }) =>
      meaning?.kind === kind && (part === undefined || meaning.part === part)
        ? [meaning.number]
        : [],
    ),
  );

const wishFor = (part: 'what' | 'who', number: number, text: string): FillWish => ({
  field: { meaning: { kind: 'past-action', part, number } },
  text,
});

function cleaned({ number, parts }: OldAction): OldAction {
  return {
    number,
    parts: {
      what: cleanText(parts.what),
      who: cleanText(parts.who),
      'by-when': cleanText(parts['by-when']),
      success: cleanText(parts.success),
    },
  };
}

/**
 * Plans to carry the actions of one scene over to the past actions of another, in order and by what the fields mean. An
 * action takes the first row without any text that can hold its What. So one that is left finds no row in the board after
 * the write either, and a second call plans nothing.
 */
export function planCarryOver(source: unknown, target: unknown): CarryOverPlan {
  const from = readBoard(source);
  const to = readBoard(target);
  const pastActions = readActions(to, 'past-action');
  const rows = numbersOf(to, 'past-action', 'what');

  const rowWith = new Map<string, number>();
  for (const { number, parts } of pastActions) {
    const text = cleanText(parts.what);
    if (text !== '' && !rowWith.has(text)) rowWith.set(text, number);
  }
  const occupied = new Set(pastActions.map(({ number }) => number));
  let free = [...rows].filter((row) => !occupied.has(row)).toSorted((a, b) => a - b);

  const plan: CarryOverPlan = {
    wishes: [],
    carried: [],
    present: [],
    left: [],
    withoutMeaning: [
      ...(numbersOf(from, 'action').size === 0 ? (['source'] as const) : []),
      ...(rows.size === 0 ? (['target'] as const) : []),
    ],
  };

  /** Why each free row cannot take a text; a row that can is not in it. */
  const refusalsOf = (part: 'what' | 'who', text: string, candidates: number[]) => {
    const wishes = candidates.map((row) => wishFor(part, row, text));
    const { refused } = planFill(target, wishes, () => '');
    return new Map(refused.map(({ index, reason }) => [candidates[index], reason]));
  };

  for (const action of readActions(from, 'action').map(cleaned)) {
    const { what, who, 'by-when': byWhen } = action.parts;
    if (what === '') {
      plan.left.push({ action, reason: 'no-what' });
      continue;
    }
    const text = byWhen === '' ? what : `${what}\n${byWhen}`;
    const same = rowWith.get(text) ?? rowWith.get(what);
    if (same !== undefined) {
      plan.present.push({ action, row: same });
      continue;
    }
    if (free.length === 0) {
      plan.left.push({ action, reason: 'no-free-row' });
      continue;
    }
    const refusals = refusalsOf('what', text, free);
    const row = free.find((number) => !refusals.has(number));
    if (row === undefined) {
      const reasons = [...refusals.values()];
      // The one that a person can do something about in the old board.
      const reason = reasons.find((each) => each === 'too-long') ?? reasons[0];
      plan.left.push({ action, reason });
      continue;
    }
    free = free.filter((number) => number !== row);
    const whoRefusal = who === '' ? null : (refusalsOf('who', who, [row]).get(row) ?? null);
    plan.wishes.push(wishFor('what', row, text));
    if (who !== '' && whoRefusal === null) plan.wishes.push(wishFor('who', row, who));
    plan.carried.push({ action, row, what: text, whoRefusal });
  }
  return plan;
}
