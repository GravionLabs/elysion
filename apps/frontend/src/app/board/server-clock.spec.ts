import { beforeEach, describe, expect, it } from 'vitest';
import { ServerClock } from './server-clock';
import { timerRemaining } from './timer';

/** The server's time at the start of a test. */
const T0 = 1_800_000_000_000;

/** A device whose clock is `skewMs` off; its token request takes `tookMs` and the server answers in the middle. */
function answer(clock: ServerClock, skewMs: number, tookMs: number, serverAt = T0): void {
  const sentAt = serverAt - tookMs / 2 + skewMs;
  clock.measure(serverAt, sentAt, sentAt + tookMs);
}

describe('ServerClock', () => {
  let clock: ServerClock;
  beforeEach(() => (clock = new ServerClock()));

  it('corrects nothing before an answer arrived', () => {
    expect(clock.offsetMs()).toBe(0);
  });

  it('is the difference between the server time and the middle of the request', () => {
    clock.measure(10_000, 1000, 1400);
    expect(clock.offsetMs()).toBe(8800);
  });

  it('lets two clients whose clocks differ by 30 s show the same time left within one second', () => {
    const [ahead, behind] = [new ServerClock(), new ServerClock()];
    answer(ahead, 20_000, 100);
    // The worst a request of 2 s allows: the server answered right after it got the request.
    behind.measure(T0, T0 - 10_000, T0 - 8000);
    // Started by the client whose clock is ahead, on its corrected clock.
    const timer = {
      durationMs: 300_000,
      startedAt: T0 + 20_000 + ahead.offsetMs(),
      pausedAt: null,
      remainingAtPauseMs: null,
      startedBy: { id: 'u', name: 'Ada' },
    };
    const serverNow = T0 + 60_000;

    const seenAhead = timerRemaining(timer, serverNow + 20_000 + ahead.offsetMs());
    const seenBehind = timerRemaining(timer, serverNow - 10_000 + behind.offsetMs());

    expect(seenAhead).toBe(240_000);
    expect(Math.abs(seenAhead - seenBehind)).toBeLessThanOrEqual(1000);
  });

  it('corrects nothing for an answer without a time (an older BFF), and keeps what it has', () => {
    clock.measure(undefined, 1000, 1100);
    expect(clock.offsetMs()).toBe(0);
    answer(clock, 5000, 100);
    clock.measure(undefined, 1000, 1100);
    expect(clock.offsetMs()).toBe(-5000);
  });

  it('works the difference out again with every answer of a request of at most 2 s', () => {
    answer(clock, 5000, 100);
    answer(clock, 7000, 2000);
    expect(clock.offsetMs()).toBe(-7000);
  });

  it('does not let a request of more than 2 s replace a difference measured with a faster one', () => {
    answer(clock, 5000, 100);
    answer(clock, 9000, 2001);
    expect(clock.offsetMs()).toBe(-5000);
  });

  it('takes a slow request when there is nothing better, and replaces it with a faster one', () => {
    answer(clock, 5000, 6000);
    expect(clock.offsetMs()).toBe(-5000);
    answer(clock, 8000, 4000);
    expect(clock.offsetMs()).toBe(-8000);
    answer(clock, 1000, 5000);
    expect(clock.offsetMs()).toBe(-8000);
  });
});
