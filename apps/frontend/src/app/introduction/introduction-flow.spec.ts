import {
  type IntroductionEvent,
  type IntroductionState,
  type IntroductionStep,
  type IntroductionVoting,
  type VotingProgress,
  next,
  offerOn,
  openVotingId,
  readState,
  startOn,
  stepsFor,
  votingParts,
} from './introduction-flow';

const STEPS: IntroductionStep[] = [
  { id: 'one', title: '', text: '', control: 'sticky', goals: [{ kind: 'note-added' }] },
  {
    id: 'two',
    title: '',
    text: '',
    control: null,
    goals: [{ kind: 'element-moved' }, { kind: 'view-moved' }],
  },
];

const at = (change: Partial<IntroductionState> = {}): IntroductionState => ({
  boardId: 'a',
  stepId: 'one',
  status: 'running',
  reached: [],
  ...change,
});
const after = (state: IntroductionState, ...events: IntroductionEvent[]) =>
  events.reduce((current, event) => next(current, event, STEPS), state);
const did = (kind: Extract<IntroductionEvent, { type: 'action' }>['kind']) =>
  ({ type: 'action', kind }) as const;

describe('the flow of the introduction', () => {
  it('starts only when the person starts it', () => {
    const offered = offerOn(null, 'a', STEPS);
    expect(offered).toEqual(at({ status: 'offered' }));

    expect(after(offered, did('note-added'), { type: 'skip' })).toEqual(offered);
    expect(after(offered, { type: 'start' })).toEqual(at());
  });

  it('goes on when what the step asks for was done, and not for anything else', () => {
    expect(after(at(), did('view-moved'))).toEqual(at());
    expect(after(at(), did('note-added'))).toEqual(at({ stepId: 'two' }));
  });

  it('finishes a step with two goals only when both are reached, in any order', () => {
    const two = at({ stepId: 'two' });
    const half = after(two, did('view-moved'), did('view-moved'));
    expect(half).toEqual(at({ stepId: 'two', reached: ['view-moved'] }));

    expect(after(half, did('element-moved')).status).toBe('finished');
    expect(after(two, did('element-moved'), did('view-moved')).status).toBe('finished');
  });

  it('skips a step, and finishes after the last one', () => {
    const second = after(at(), { type: 'skip' });
    expect(second.stepId).toBe('two');
    expect(after(second, { type: 'skip' }).status).toBe('finished');
  });

  it.each(['ended', 'finished'] as const)('takes no events once it is %s', (status) => {
    const over = at({ status });
    expect(
      after(over, { type: 'start' }, { type: 'skip' }, did('note-added'), { type: 'end' }),
    ).toEqual(over);
  });

  it('ends from the offer and from a step', () => {
    expect(after(at({ status: 'offered' }), { type: 'end' }).status).toBe('ended');
    expect(after(at({ stepId: 'two' }), { type: 'end' }).status).toBe('ended');
  });

  it('goes on where it was on the same board, and is offered on another sample board', () => {
    const second = at({ stepId: 'two' });
    expect(offerOn(second, 'a', STEPS)).toEqual(second);
    expect(offerOn(second, 'b', STEPS)).toEqual(at({ boardId: 'b', status: 'offered' }));
  });

  it('is not offered a second time, on any board', () => {
    expect(offerOn(at({ status: 'ended' }), 'b', STEPS).status).toBe('ended');
    expect(offerOn(at({ status: 'finished' }), 'a', STEPS).status).toBe('finished');
  });
});

describe('starting again from the canvas menu', () => {
  it('begins at the first step on the board that is given', () => {
    expect(startOn('c', STEPS)).toEqual(at({ boardId: 'c', fromMenu: true }));
  });

  it('is kept when a sample board is opened, and over a reload', () => {
    const second = after(startOn('own', STEPS), { type: 'skip' });
    expect(offerOn(second, 'sample', STEPS)).toBe(second);
    expect(readState(JSON.stringify(second), STEPS)).toEqual(second);
  });
});

describe('the timer step and the sharing step', () => {
  const FULL: IntroductionStep[] = [
    ...STEPS,
    { id: 'timer', title: '', text: '', control: 'timer', goals: [], waitsForTimer: true },
    { id: 'share', title: '', text: '', control: 'share', goals: [], needsShare: true },
  ];
  const owner = (timer: boolean | null) => ({ canShare: true, timer });
  const onTimer = at({ stepId: 'timer' });
  const seen = (state: IntroductionState, timer: boolean | null) =>
    next(state, { type: 'board' }, FULL, owner(timer));

  it('is done once a timer runs, and stays done when that timer is stopped', () => {
    const waiting = seen(onTimer, false);
    expect(waiting.timer).toBe('waiting');

    const started = seen(waiting, true);
    expect(started.timer).toBe('started');
    expect(seen(started, false)).toBe(started);
  });

  it('knows a timer that ran already when the step began', () => {
    const entered = next(at({ stepId: 'two' }), { type: 'skip' }, FULL, owner(true));

    expect(entered).toEqual(at({ stepId: 'timer', timer: 'found' }));
    expect(seen(entered, false)).toBe(entered);
  });

  it('decides nothing before the board said whether there is a timer', () => {
    expect(seen(onTimer, null)).toBe(onTimer);
  });

  it('leaves the sharing step out for a person who may not share', () => {
    const editor = { canShare: false, timer: false };
    expect(stepsFor(FULL, editor).map((step) => step.id)).toEqual(['one', 'two', 'timer']);
    expect(stepsFor(FULL, owner(false))).toHaveLength(4);
    expect(stepsFor(FULL, null)).toHaveLength(4);

    expect(next(onTimer, { type: 'skip' }, FULL, editor).status).toBe('finished');
    // The right is lost while the step is shown.
    expect(next(at({ stepId: 'share' }), { type: 'board' }, FULL, editor).status).toBe('finished');
  });

  it('keeps what it knows of the timer over a reload', () => {
    const state = at({ stepId: 'timer', timer: 'started' });
    expect(readState(JSON.stringify(state), FULL)).toEqual(state);
    expect(readState(JSON.stringify({ ...state, timer: 'gone' }), FULL)).toEqual(onTimer);
  });
});

describe('the voting step', () => {
  const FULL: IntroductionStep[] = [
    { id: 'voting', title: '', text: '', control: 'voting', goals: [], waitsForVoting: true },
    ...STEPS,
  ];
  const open = (myVotes = 0, id = 'v1'): IntroductionVoting => ({ id, status: 'open', myVotes });
  const results = (id = 'v1'): IntroductionVoting => ({ id, status: 'closed', myVotes: 1 });
  const onVoting = (voting?: VotingProgress) => at({ stepId: 'voting', voting });
  const waiting = (votable = 0) => onVoting({ phase: 'waiting', votable });
  const started = (change: object = {}) =>
    onVoting({ phase: 'started', id: 'v1', everything: false, voted: false, ...change });
  /** What the step makes of one look at the board after the other. */
  const seen = (
    state: IntroductionState,
    ...looks: [voting: IntroductionVoting | null | undefined, votable?: number][]
  ) =>
    looks.reduce(
      (current, [voting, votable = 0]) =>
        next(current, { type: 'board' }, FULL, { canShare: true, timer: null, voting, votable }),
      state,
    );
  const parts = (state: IntroductionState) => {
    const all = votingParts(state.voting);
    return {
      reached: all.filter((part) => part.reached).map(({ part }) => part),
      next: all.filter((part) => part.next).map(({ part }) => part),
    };
  };

  it('leads through its four parts', () => {
    expect(parts(onVoting())).toEqual({ reached: [], next: ['select'] });
    const one = seen(onVoting(), [null, 1]);
    expect(parts(one)).toEqual({ reached: [], next: ['select'] });
    const two = seen(one, [null, 2]);
    expect(parts(two)).toEqual({ reached: ['select'], next: ['start'] });
    const begun = seen(two, [open(), 2]);
    expect(parts(begun)).toEqual({ reached: ['select', 'start'], next: ['vote'] });
    const voted = seen(begun, [open(1)]);
    expect(parts(voted)).toEqual({ reached: ['select', 'start', 'vote'], next: ['end'] });
    // The vote is taken back.
    expect(parts(seen(voted, [open(0)])).next).toEqual(['vote']);

    const done = seen(voted, [results()]);
    expect(done).toEqual(onVoting({ phase: 'closed' }));
    expect(votingParts(done.voting)).toEqual([]);
  });

  it('knows a voting about everything by the selection before the start', () => {
    expect(seen(waiting(0), [open(), 2])).toEqual(started({ everything: true }));
    // The open voting locks the board, which may take the selection away.
    expect(seen(waiting(2), [open(), 0])).toEqual(started());
    expect(parts(started({ everything: true }))).toEqual({ reached: ['start'], next: ['vote'] });
  });

  it('is done when its voting ends by itself, is cleared or gives way to another one', () => {
    for (const end of [results(), null, open(0, 'v2')]) {
      expect(seen(started(), [end])).toEqual(onVoting({ phase: 'closed' }));
    }
    // Started and over between two looks.
    expect(seen(waiting(), [results()])).toEqual(onVoting({ phase: 'closed' }));
  });

  it('stays done whatever happens on the board afterwards', () => {
    const done = onVoting({ phase: 'closed' });
    expect(seen(done, [null], [open(0, 'v2')])).toBe(done);
  });

  it.each([
    ['an open voting', open()],
    ['results', results()],
  ])('leaves %s from before alone', (_, voting) => {
    const found = seen(onVoting(), [undefined], [voting]);
    expect(found).toEqual(onVoting({ phase: 'found' }));
    expect(openVotingId(found)).toBeNull();
    expect(votingParts(found.voting)).toEqual([]);
    expect(seen(found, [null], [open(0, 'v2')])).toBe(found);
  });

  it('counts what started while the server had not said as found', () => {
    expect(seen(waiting(2), [undefined], [open()])).toEqual(onVoting({ phase: 'found' }));
    // What it saw start it still knows.
    expect(seen(started(), [undefined])).toEqual(started());
  });

  it('knows the voting that would be left open, and only the one it saw start', () => {
    expect(openVotingId(started())).toBe('v1');
    for (const state of [
      waiting(2),
      onVoting({ phase: 'closed' }),
      after(started(), { type: 'end' }),
    ]) {
      expect(openVotingId(state)).toBeNull();
    }

    const left = next(started(), { type: 'skip' }, FULL);
    expect(left).toEqual(at({ stepId: 'one' }));
    expect(openVotingId(left)).toBeNull();
  });

  it('keeps what it knows of the voting over a reload', () => {
    for (const state of [started({ voted: true }), waiting(2), onVoting({ phase: 'found' })]) {
      expect(readState(JSON.stringify(state), FULL)).toEqual(state);
    }
    for (const broken of [7, { phase: 'gone' }, { phase: 'started' }, { phase: 'waiting' }]) {
      expect(readState(JSON.stringify({ ...onVoting(), voting: broken }), FULL)).toEqual(
        onVoting(),
      );
    }
  });
});

describe('a stored state', () => {
  const read = (value: unknown) => readState(JSON.stringify(value), STEPS);

  it('is read as it was written', () => {
    const state = at({ stepId: 'two', reached: ['view-moved'] });
    expect(read(state)).toEqual(state);
  });

  it('counts as none when it cannot be read or names no board or no known step', () => {
    expect(readState(null, STEPS)).toBeNull();
    expect(readState('{not json', STEPS)).toBeNull();
    for (const broken of [
      7,
      {},
      at({ boardId: '' }),
      at({ stepId: 'gone' }),
      { ...at(), status: 'paused' },
      { ...at(), reached: 'note-added' },
    ]) {
      expect(read(broken)).toBeNull();
    }
  });
});
