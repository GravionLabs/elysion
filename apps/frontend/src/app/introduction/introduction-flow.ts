import type { CanvasControlName, UserActionKind } from '../board/canvas-element';
import type { TopBarControlName } from '../topbar/top-bar';

/** A control a step can highlight: one of the canvas, or one of the top bar. */
export type IntroductionControl = CanvasControlName | TopBarControlName;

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
  /** The control that is highlighted, or `null` for a step without one. */
  readonly control: IntroductionControl | null;
  /** The step is done when all of them happened, in any order. A step without any is left with Next. */
  readonly goals: readonly IntroductionGoal[];
  /** The step is done when a timer runs. */
  readonly waitsForTimer?: boolean;
  /** The step is done when a voting that was started in it is closed. */
  readonly waitsForVoting?: boolean;
  /** Only for a person who may share the board; others do not get the step. */
  readonly needsShare?: boolean;
}

/** What the flow has to know about a voting. */
export interface IntroductionVoting {
  readonly id: string;
  readonly status: 'open' | 'closed';
  /** How many votes the person has placed. */
  readonly myVotes: number;
}

/** What the flow has to know about the board. */
export interface IntroductionBoard {
  readonly canShare: boolean;
  /** Whether there is a timer on the board, or `null` before the canvas said. */
  readonly timer: boolean | null;
  /** The voting on the board or its results, `null` without one, `undefined` while the server has not said. */
  readonly voting?: IntroductionVoting | null;
  /** How many of the selected elements can be voted on. */
  readonly votable?: number;
}

/** `offered` until the person starts or declines; `ended` also stands for declined. The last two are for good. */
const STATUSES = ['offered', 'running', 'ended', 'finished'] as const;

/** The timer step: nothing runs yet, a timer started during the step, or one already ran when it began. */
const TIMER_PHASES = ['waiting', 'started', 'found'] as const;

/** How far the voting step is. */
export type VotingProgress =
  /** There is no voting yet; `votable`: how many elements that can be voted on are selected. */
  | { readonly phase: 'waiting'; readonly votable: number }
  /** This voting was started during the step and is open. */
  | {
      readonly phase: 'started';
      readonly id: string;
      /** Nothing was selected, so it is about everything. */
      readonly everything: boolean;
      /** The person has a vote in it. */
      readonly voted: boolean;
    }
  /** The voting that was started during the step is over. */
  | { readonly phase: 'closed' }
  /** There was a voting, or its results, before the step: it is left alone. */
  | { readonly phase: 'found' };

/** What a person does in the voting step, in this order. */
export type VotingPart = 'select' | 'start' | 'vote' | 'end';

export interface VotingPartState {
  readonly part: VotingPart;
  readonly reached: boolean;
  readonly next: boolean;
}

/** As many notes as the step asks for; a voting on fewer is fine too. */
const NOTES_TO_SELECT = 2;

/** Where a person is in the introduction: always one board and one step. */
export interface IntroductionState {
  readonly boardId: string;
  readonly stepId: string;
  readonly status: (typeof STATUSES)[number];
  /** The goals of the step that are reached. */
  readonly reached: readonly UserActionKind[];
  /** Only in the step that waits for the timer, once the board said whether there is one. */
  readonly timer?: (typeof TIMER_PHASES)[number];
  /** Only in the step that waits for a voting, once the board said whether there is one. */
  readonly voting?: VotingProgress;
  /** Started from the canvas menu, on a board of the person's choice: a sample board does not take its place. */
  readonly fromMenu?: true;
}

export type IntroductionEvent =
  /** `board`: what is known about the board changed. */
  | { readonly type: 'start' | 'skip' | 'end' | 'board' }
  | { readonly type: 'action'; readonly kind: UserActionKind };

type Steps = readonly IntroductionStep[];

export const isOver = (state: IntroductionState): boolean =>
  state.status === 'ended' || state.status === 'finished';

/** The parts of the voting step while there is something left to do in it. */
export function votingParts(progress: VotingProgress | undefined): readonly VotingPartState[] {
  if (progress?.phase === 'closed' || progress?.phase === 'found') return [];
  const started = progress?.phase === 'started' ? progress : null;
  const selected = started
    ? !started.everything
    : progress?.phase === 'waiting' && progress.votable >= NOTES_TO_SELECT;
  const voted = started?.voted ?? false;
  const nextPart = started ? (voted ? 'end' : 'vote') : selected ? 'start' : 'select';
  const reached = { select: selected, start: started !== null, vote: voted, end: false };
  return (['select', 'start', 'vote', 'end'] as const).map((part) => ({
    part,
    reached: reached[part],
    next: part === nextPart,
  }));
}

/** The open voting that was started in this step, which locks the board when the person goes on without ending it. */
export const openVotingId = (state: IntroductionState | null): string | null =>
  state?.status === 'running' && state.voting?.phase === 'started' ? state.voting.id : null;

/**
 * The person opened this board, which is their sample board. What was begun there goes on, and after an end there is no second
 * offer in this browser. An offer or progress on another sample board gives way: a person has one, so that one was somebody
 * else's. What was started from the canvas menu stays.
 */
export function offerOn(
  state: IntroductionState | null,
  boardId: string,
  steps: Steps,
): IntroductionState {
  if (state && (isOver(state) || state.fromMenu || state.boardId === boardId)) return state;
  return { boardId, stepId: steps[0].id, status: 'offered', reached: [] };
}

/** The person chose to start it on this board: at the first step, whatever there was before. */
export const startOn = (boardId: string, steps: Steps): IntroductionState => ({
  boardId,
  stepId: steps[0].id,
  status: 'running',
  reached: [],
  fromMenu: true,
});

/** The steps this person gets; all of them while nothing is known about the board. */
export const stepsFor = (steps: Steps, board: IntroductionBoard | null): Steps =>
  board && !board.canShare ? steps.filter((step) => !step.needsShare) : steps;

/** The state after an event; the same object when the event means nothing now. */
export function next(
  state: IntroductionState,
  event: IntroductionEvent,
  steps: Steps,
  board: IntroductionBoard | null = null,
): IntroductionState {
  return settle(transition(state, event, steps), steps, board);
}

/** What follows from the board alone: a step is passed that this person does not get, and the timer or the voting is seen. */
function settle(
  state: IntroductionState,
  steps: Steps,
  board: IntroductionBoard | null,
): IntroductionState {
  if (state.status !== 'running' || !board) return state;
  const step = steps.find(({ id }) => id === state.stepId);
  if (!step) return state;
  if (!stepsFor(steps, board).includes(step)) {
    return settle(stepAfter(state, steps), steps, board);
  }
  if (step.waitsForVoting) {
    const voting = votingProgress(state.voting, board);
    return voting === state.voting ? state : { ...state, voting };
  }
  if (!step.waitsForTimer || board.timer === null) return state;
  if (!state.timer) return { ...state, timer: board.timer ? 'found' : 'waiting' };
  return state.timer === 'waiting' && board.timer ? { ...state, timer: 'started' } : state;
}

function votingProgress(
  progress: VotingProgress | undefined,
  { voting, votable = 0 }: IntroductionBoard,
): VotingProgress | undefined {
  if (voting === undefined) {
    // Nobody sees what starts now: a voting that is there afterwards counts as found, never as started in the step.
    return progress?.phase === 'waiting' ? undefined : progress;
  }
  if (!progress) return voting ? { phase: 'found' } : { phase: 'waiting', votable };
  if (progress.phase === 'waiting') {
    if (!voting) return progress.votable === votable ? progress : { phase: 'waiting', votable };
    if (voting.status === 'closed') return { phase: 'closed' };
    // The selection from before the start: the open voting locks the board and may take it away.
    const everything = progress.votable === 0;
    return { phase: 'started', id: voting.id, everything, voted: voting.myVotes > 0 };
  }
  if (progress.phase !== 'started') return progress;
  // Another voting, or none, means that this one is over.
  if (voting?.id !== progress.id || voting.status === 'closed') return { phase: 'closed' };
  const voted = voting.myVotes > 0;
  return voted === progress.voted ? progress : { ...progress, voted };
}

function transition(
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
    ? { ...state, stepId: following.id, reached: [], timer: undefined, voting: undefined }
    : { ...state, status: 'finished', reached: [], timer: undefined, voting: undefined };
}

function readVoting(value: unknown): VotingProgress | undefined {
  if (typeof value !== 'object' || value === null) return undefined;
  const { phase, votable, id, everything, voted } = value as Record<string, unknown>;
  if (phase === 'closed' || phase === 'found') return { phase };
  if (phase === 'waiting' && typeof votable === 'number') return { phase, votable };
  if (phase === 'started' && typeof id === 'string') {
    return { phase, id, everything: everything === true, voted: voted === true };
  }
  return undefined;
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
  const { boardId, stepId, status, reached, timer, voting, fromMenu } = value as Record<
    string,
    unknown
  >;
  const known = STATUSES.find((name) => name === status);
  const step = steps.find(({ id }) => id === stepId);
  if (typeof boardId !== 'string' || boardId === '' || !known || !step || !Array.isArray(reached)) {
    return null;
  }
  const kinds = step.goals.map((goal) => goal.kind).filter((kind) => reached.includes(kind));
  const phase = step.waitsForTimer ? TIMER_PHASES.find((name) => name === timer) : undefined;
  const progress = step.waitsForVoting ? readVoting(voting) : undefined;
  return {
    boardId,
    stepId: step.id,
    status: known,
    reached: kinds,
    ...(phase && { timer: phase }),
    ...(progress && { voting: progress }),
    ...(fromMenu === true && { fromMenu }),
  };
}
