import { describe, expect, it } from 'vitest';
import {
  DEFAULT_DOCUMENT_MESSAGES_PER_SECOND,
  DEFAULT_PRESENCE_MESSAGES_PER_SECOND,
} from './connection-options.js';
import { MessageBudget, type MessageKind, messageKind } from './message-budget.js';

/** How many of `count` messages arriving at `now` are within the budget. */
function taken(budget: MessageBudget, kind: MessageKind, count: number, now: number): number {
  let within = 0;
  for (let i = 0; i < count; i += 1) {
    if (budget.take(kind, now)) within += 1;
  }
  return within;
}

describe('MessageBudget', () => {
  const rates = { presence: 2, document: 5 };

  it('allows the messages of ten seconds at once, each kind by itself', () => {
    const budget = new MessageBudget(rates, 0);

    expect(taken(budget, 'document', 60, 0)).toBe(50);
    expect(taken(budget, 'presence', 60, 0)).toBe(20);
  });

  it('gets the rate per second back', () => {
    const budget = new MessageBudget(rates, 0);
    taken(budget, 'document', 50, 0);

    expect(taken(budget, 'document', 10, 100)).toBe(0); // half a message is none
    expect(taken(budget, 'document', 10, 200)).toBe(1);
    expect(taken(budget, 'document', 100, 3200)).toBe(15);
  });

  it('never holds more than the messages of ten seconds', () => {
    const budget = new MessageBudget(rates, 0);

    expect(taken(budget, 'document', 100, 3_600_000)).toBe(50);
  });

  it.each(['presence', 'document'] as const)('has no limit on %s with a rate of 0', (kind) => {
    const budget = new MessageBudget({ ...rates, [kind]: 0 }, 0);

    expect(taken(budget, kind, 100_000, 0)).toBe(100_000);
  });
});

describe('messageKind', () => {
  it.each([
    [[1, 5], 'presence'],
    [[0, 2], 'document'],
    [[5], 'document'],
    [[99], 'document'],
    [[], 'document'],
  ])('takes a message that starts with %j as %s', (bytes, expected) => {
    expect(messageKind(Uint8Array.from(bytes))).toBe(expected);
  });
});

describe('the default rates', () => {
  const MINUTES = 5;
  const STALL_MS = 10_000;
  const defaults = {
    presence: DEFAULT_PRESENCE_MESSAGES_PER_SECOND,
    document: DEFAULT_DOCUMENT_MESSAGES_PER_SECOND,
  };

  /** Sends `perSecond` messages a second from `from` for `durationMs`; the number over the budget. */
  function refused(
    budget: MessageBudget,
    kind: MessageKind,
    perSecond: number,
    durationMs: number,
    from = 0,
  ): number {
    let over = 0;
    for (let i = 0; i < (durationMs / 1000) * perSecond; i += 1) {
      if (!budget.take(kind, from + (i * 1000) / perSecond)) over += 1;
    }
    return over;
  }

  it.each([
    ['the client of the load scenarios one-board and stress', 'document', 2],
    ['a drag on a 240 Hz display', 'document', 240],
    ['a pointer that moves while the view is panned', 'presence', 50],
  ] as const)('allow %s for minutes', (_, kind, perSecond) => {
    const budget = new MessageBudget(defaults, 0);

    expect(refused(budget, kind, perSecond, MINUTES * 60_000)).toBe(0);
  });

  it('allow the messages of a 10 s network stall during a drag arriving at once', () => {
    const budget = new MessageBudget(defaults, 0);
    const before = MINUTES * 60_000;
    refused(budget, 'document', 240, before);
    const end = before + STALL_MS;

    expect(taken(budget, 'document', 2400, end)).toBe(2400);
    expect(refused(budget, 'document', 240, 60_000, end)).toBe(0);
  });
});
