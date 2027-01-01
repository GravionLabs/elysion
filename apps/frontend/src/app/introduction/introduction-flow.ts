import type { CanvasControlName, UserActionKind } from '../board/canvas-element';

/** One thing that has to happen for a step to be done. */
export interface IntroductionGoal {
  readonly kind: UserActionKind;
  /** What the card calls it in a step with several goals, where each is marked when it is reached. */
  readonly label?: string;
}

export interface IntroductionStep {
  /** Kept in the browser with the progress, so it does not change. */
  readonly id: string;
  readonly title: string;
  readonly text: string;
  /** The control of the canvas that is highlighted, or `null` for a step without one. */
  readonly control: CanvasControlName | null;
  /** The step is done when all of them happened, in any order. */
  readonly goals: readonly IntroductionGoal[];
}

/** `offered` until the person starts or declines; `ended` also stands for declined. The last two are for good. */
const STATUSES = ['offered', 'running', 'ended', 'finished'] as const;

/** Where a person is in the introduction: always one board and one step. */
export interface IntroductionState {
  readonly boardId: string;
  readonly stepId: string;
  readonly status: (typeof STATUSES)[number];
  /** The goals of the step that are reached. */
  readonly reached: readonly UserActionKind[];
}

export type IntroductionEvent =
  | { readonly type: 'start' | 'skip' | 'end' }
  | { readonly type: 'action'; readonly kind: UserActionKind };

type Steps = readonly IntroductionStep[];

export const isOver = (state: IntroductionState): boolean =>
  state.status === 'ended' || state.status === 'finished';

/**
 * The person opened this board, which is their sample board. What was begun there goes on, and after an end there is no second
 * offer in this browser. Progress on another board gives way: a person has one sample board, so that one was somebody else's.
 */
export function offerOn(
  state: IntroductionState | null,
  boardId: string,
  steps: Steps,
): IntroductionState {
  if (state && (isOver(state) || state.boardId === boardId)) return state;
  return { boardId, stepId: steps[0].id, status: 'offered', reached: [] };
}

/** The state after an event; the same object when the event means nothing now. */
export function next(
  state: IntroductionState,
  event: IntroductionEvent,
  steps: Steps,
): IntroductionState {
  if (isOver(state)) return state;
  if (event.type === 'end') return { ...state, status: 'ended' };
  if (state.status === 'offered') {
    return event.type === 'start' ? { ...state, status: 'running' } : state;
  }
  if (event.type === 'skip') return stepAfter(state, steps);
  if (event.type !== 'action') return state;

  const goals = steps.find((step) => step.id === state.stepId)?.goals ?? [];
  if (!goals.some((goal) => goal.kind === event.kind) || state.reached.includes(event.kind)) {
    return state;
  }
  const reached = [...state.reached, event.kind];
  return goals.every((goal) => reached.includes(goal.kind))
    ? stepAfter(state, steps)
    : { ...state, reached };
}

function stepAfter(state: IntroductionState, steps: Steps): IntroductionState {
  const following = steps[steps.findIndex((step) => step.id === state.stepId) + 1];
  return following
    ? { ...state, stepId: following.id, reached: [] }
    : { ...state, status: 'finished', reached: [] };
}

/** The state as it was stored, or `null` when it cannot be read: it then counts as none. */
export function readState(stored: string | null, steps: Steps): IntroductionState | null {
  let value: unknown;
  try {
    value = JSON.parse(stored ?? 'null');
  } catch {
    return null;
  }
  if (typeof value !== 'object' || value === null) return null;
  const { boardId, stepId, status, reached } = value as Record<string, unknown>;
  const known = STATUSES.find((name) => name === status);
  const step = steps.find(({ id }) => id === stepId);
  if (typeof boardId !== 'string' || boardId === '' || !known || !step || !Array.isArray(reached)) {
    return null;
  }
  const kinds = step.goals.map((goal) => goal.kind).filter((kind) => reached.includes(kind));
  return { boardId, stepId: step.id, status: known, reached: kinds };
}
