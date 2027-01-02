import type { ExcalidrawImperativeAPI } from '@excalidraw/excalidraw/types';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { GLIDE_MS, ViewGlide } from './view-glide';

/** A view whose state follows `updateScene` only on `commit`, as React's does. */
function lateView() {
  const state = { scrollX: 0, zoom: { value: 1 } };
  const queued: number[] = [];
  const api = {
    getAppState: () => state,
    updateScene: ({ appState }: { appState: { scrollX: number } }) => queued.push(appState.scrollX),
  } as unknown as ExcalidrawImperativeAPI;
  return {
    api,
    state,
    /** Applies the oldest `count` queued values. */
    commit(count = queued.length) {
      for (const scrollX of queued.splice(0, count)) state.scrollX = scrollX;
    },
  };
}

const frame = () => vi.advanceTimersToNextFrame();

describe('ViewGlide with a state that lags behind', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['requestAnimationFrame', 'cancelAnimationFrame', 'performance'] });
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  /** Runs `count` frames, committing only before every third: two of three see an old state. */
  const lagging = (view: ReturnType<typeof lateView>, count = 30) => {
    for (let i = 0; i < count; i++) {
      if (i % 3 === 0) view.commit();
      frame();
    }
    view.commit();
  };

  it('shifts the whole way when frames run before the state is committed', () => {
    const view = lateView();
    new ViewGlide().move(view.api, 400, true);
    frame();
    frame();
    frame();
    lagging(view);
    expect(view.state.scrollX).toBe(-200);
  });

  it('accepts a state that is only partly caught up', () => {
    const view = lateView();
    new ViewGlide().move(view.api, 400, true);
    frame();
    frame();
    frame();
    view.commit(1);
    frame();
    lagging(view);
    expect(view.state.scrollX).toBe(-200);
  });

  it.each([true, false])(
    'moves back the whole way when closed before the state is committed, animated: %s',
    (animate) => {
      const view = lateView();
      const glide = new ViewGlide();
      glide.move(view.api, 400, animate);
      frame();
      frame();
      glide.move(view.api, -400, animate);
      lagging(view);
      expect(view.state.scrollX).toBeCloseTo(0);
    },
  );

  it('starts from the last value of a finished shift that is not committed yet', () => {
    const view = lateView();
    const glide = new ViewGlide();
    glide.move(view.api, 400, true);
    vi.advanceTimersByTime(GLIDE_MS + 100);
    glide.move(view.api, -100, false);
    lagging(view);
    expect(view.state.scrollX).toBe(-150);
  });

  it("stops where the person's own pan puts the view", () => {
    const view = lateView();
    new ViewGlide().move(view.api, 400, true);
    frame();
    frame();
    view.commit();
    view.state.scrollX = 37;
    lagging(view);
    expect(view.state.scrollX).toBe(37);
  });

  it('shifts from where the person panned to after a shift, also back to its start', () => {
    const view = lateView();
    const glide = new ViewGlide();
    glide.move(view.api, 400, true);
    lagging(view);
    frame();
    view.state.scrollX = 0;
    glide.move(view.api, -400, false);
    view.commit();
    expect(view.state.scrollX).toBe(200);
  });
});
