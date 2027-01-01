import {
  type IntroductionEvent,
  type IntroductionState,
  type IntroductionStep,
  next,
  offerOn,
  readState,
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
