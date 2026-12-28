import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { silenceLeftMs, SilenceWatch } from './silence-watch.js';

describe('silenceLeftMs', () => {
  it.each([
    ['right after the message', 1000, 75_000],
    ['later', 61_000, 15_000],
    ['at the limit', 76_000, 0],
    ['after a sleep', 100_000, -24_000],
  ])('%s', (_, now, left) => {
    expect(silenceLeftMs(1000, 30_000, now)).toBe(left);
  });
});

describe('SilenceWatch', () => {
  const onSilent = vi.fn();
  let watch: SilenceWatch;

  beforeEach(() => {
    vi.useFakeTimers();
    onSilent.mockClear();
    watch = new SilenceWatch(onSilent);
  });

  afterEach(() => {
    watch.stop();
    vi.useRealTimers();
  });

  it('reports a silent server once, after two and a half intervals', () => {
    watch.expectEvery(1000);

    vi.advanceTimersByTime(2499);
    expect(onSilent).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(onSilent).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(60_000);

    expect(onSilent).toHaveBeenCalledTimes(1);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('starts over with every message', () => {
    watch.expectEvery(1000);
    vi.advanceTimersByTime(2000);
    watch.heard();

    vi.advanceTimersByTime(2499);
    expect(onSilent).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(onSilent).toHaveBeenCalledTimes(1);
  });

  it('watches nothing before the server named an interval', () => {
    watch.heard();

    expect(vi.getTimerCount()).toBe(0);
  });

  it('takes a new interval at once, also a shorter one', () => {
    watch.expectEvery(100_000);
    watch.expectEvery(1000);

    vi.advanceTimersByTime(2500);

    expect(onSilent).toHaveBeenCalledTimes(1);
  });

  it('waits for an interval that is longer than a timer can be', () => {
    watch.expectEvery(2 ** 31 - 1);

    vi.advanceTimersByTime(2 ** 31);

    expect(onSilent).not.toHaveBeenCalled();
    expect(vi.getTimerCount()).toBe(1);
  });

  it('leaves no timer when it is stopped, and can start again', () => {
    watch.expectEvery(1000);
    watch.stop();
    expect(vi.getTimerCount()).toBe(0);

    vi.advanceTimersByTime(10_000);
    watch.expectEvery(1000);
    vi.advanceTimersByTime(2499);
    expect(onSilent).not.toHaveBeenCalled();
  });
});
