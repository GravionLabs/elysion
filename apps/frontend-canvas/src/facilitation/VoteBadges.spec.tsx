import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { CanvasApp, type CanvasControls } from '../CanvasApp';
import { excalidrawReady } from '../test-utils';
import {
  CLICK_TOLERANCE,
  DOT_SPACING,
  countAnchor,
  dotsAnchor,
  hintText,
  topRightCorner,
} from './VoteBadges';
import type { VotingView } from './voting';
import { fakeVotingApi } from './fake-voting-api';

type Point = [number, number];

const pointer = (point: Point, buttons = 1) => ({
  clientX: point[0],
  clientY: point[1],
  pointerId: 1,
  pointerType: 'mouse',
  button: 0,
  buttons,
});

/** A press and a release on the canvas: a click when they are at the same place, else a drag. */
function press(canvas: Element, from: Point, to: Point = from) {
  fireEvent.pointerDown(canvas, pointer(from));
  if (to !== from) fireEvent.pointerMove(canvas, pointer(to));
  fireEvent.pointerUp(canvas, pointer(to, 0));
}

/** A rectangle at (100,100)-(260,200) and the canvas to drive the voting on it. */
async function setup(options: { readOnly?: boolean; userId?: string } = {}) {
  const onControls = vi.fn();
  const server = fakeVotingApi();
  const onVotingChange = vi.fn();
  const boardId = `vote-${crypto.randomUUID()}`;
  const app = (readOnly?: boolean) => (
    <CanvasApp
      boardId={boardId}
      userId={options.userId ?? 'kc-1'}
      onControls={onControls}
      onVotingChange={onVotingChange}
      votingApi={server.api}
      readOnly={readOnly}
    />
  );
  const { container, rerender } = render(app(options.readOnly));
  await excalidrawReady(container);
  const controls: CanvasControls = onControls.mock.calls[0][0];
  const canvas = container.querySelector('canvas.interactive') as Element;
  fireEvent.click(screen.getByRole('button', { name: 'Rectangle' }));
  press(canvas, [100, 100], [260, 200]);
  fireEvent.click(screen.getByRole('button', { name: 'Selection' }));
  const view = () => onVotingChange.mock.calls.at(-1)?.[0] as VotingView | null | undefined;
  const dots = () => container.querySelectorAll('[data-vote-dot]');
  const hint = () => container.querySelector('.elysion-vote-hint')?.textContent ?? null;
  const open = async (votes = 3) => {
    await controls.startVoting({ name: 'Pick', votesPerPerson: votes });
    await waitFor(() => expect(view()?.status).toBe('open'));
  };
  /** The same canvas, now for a viewer: viewers vote like anybody else (ADR 0029), but do not start, close or clear. */
  const becomeViewer = () => rerender(app(true));
  return {
    container,
    controls,
    canvas,
    onVotingChange,
    view,
    dots,
    hint,
    open,
    becomeViewer,
    server,
  };
}

describe('dot voting on the canvas', () => {
  it('casts a vote with a click on an element and shows the own dot', async () => {
    const { canvas, open, dots, view } = await setup();
    await open();

    press(canvas, [180, 150]);

    await waitFor(() => expect(dots()).toHaveLength(1));
    expect(view()?.myVotes).toBe(1);
  });

  it('adds one dot per click and says what is left', async () => {
    const { canvas, open, dots, hint } = await setup();
    await open(3);
    expect(hint()).toBe('Voting: 3 of 3 votes left (click an element to vote)');

    press(canvas, [180, 150]);
    await waitFor(() => expect(dots()).toHaveLength(1));
    expect(hint()).toBe('Voting: 2 of 3 votes left (click an element to vote)');
    press(canvas, [180, 150]);
    await waitFor(() => expect(dots()).toHaveLength(2));
    expect(hint()).toBe('Voting: 1 of 3 votes left (click an element to vote)');
  });

  it('ends by itself when the last vote of the only person on the board is placed, and shows the result', async () => {
    const { container, canvas, open, dots, hint, view } = await setup();
    await open(2);

    press(canvas, [180, 150]);
    await waitFor(() => expect(view()?.myVotes).toBe(1));
    press(canvas, [180, 150]);

    await waitFor(() => expect(view()?.status).toBe('closed'));
    expect(view()?.tally?.[0]?.count).toBe(2);
    expect(container.querySelector('[data-vote-count]')?.textContent).toBe('2');
    expect(dots()).toHaveLength(0);
    expect(hint()).toBeNull();
  });

  it('does not end by itself while the person has votes left', async () => {
    const { canvas, open, view } = await setup();
    await open(3);

    press(canvas, [180, 150]);
    await waitFor(() => expect(view()?.myVotes).toBe(1));
    press(canvas, [180, 150]);
    await waitFor(() => expect(view()?.myVotes).toBe(2));
    await new Promise((resolve) => setTimeout(resolve, 150));

    expect(view()?.status).toBe('open');
  });

  it('takes a vote back with a click on one of the own dots', async () => {
    const { container, canvas, open, dots, view } = await setup();
    await open();
    press(canvas, [180, 150]);
    await waitFor(() => expect(dots()).toHaveLength(1));

    fireEvent.click(container.querySelector('[data-vote-dot]') as Element);

    await waitFor(() => expect(dots()).toHaveLength(0));
    expect(view()?.myVotes).toBe(0);
  });

  it('does not vote for a drag or for a click on empty canvas', async () => {
    const { canvas, open, dots, view } = await setup();
    await open();

    press(canvas, [180, 150], [180 + CLICK_TOLERANCE + 20, 150]); // a drag: the view moves, nothing is voted
    press(canvas, [600, 500]); // empty canvas
    await new Promise((resolve) => setTimeout(resolve, 100));

    expect(dots()).toHaveLength(0);
    expect(view()?.myVotes).toBe(0);
  });

  it('votes whatever tool was picked before the voting started', async () => {
    const { canvas, open, dots } = await setup();
    fireEvent.click(screen.getByRole('button', { name: 'Rectangle' }));
    await open();

    press(canvas, [180, 150]);

    await waitFor(() => expect(dots()).toHaveLength(1));
  });

  it('does nothing without an open voting', async () => {
    const { canvas, dots, hint } = await setup();

    press(canvas, [180, 150]);
    await new Promise((resolve) => setTimeout(resolve, 100));

    expect(dots()).toHaveLength(0);
    expect(hint()).toBeNull();
  });

  it('lets a viewer vote and take a vote back, with the hint, but not start or end a voting', async () => {
    const { container, canvas, controls, dots, hint, view, becomeViewer, open } = await setup();
    await open();
    becomeViewer();
    await waitFor(() => expect(hint()).not.toBeNull());

    press(canvas, [180, 150]);
    await waitFor(() => expect(dots()).toHaveLength(1));
    expect(view()?.myVotes).toBe(1);
    fireEvent.click(container.querySelector('[data-vote-dot]') as Element);
    await waitFor(() => expect(dots()).toHaveLength(0));

    await expect(controls.endVoting()).rejects.toThrow('read-only');
    await expect(controls.startVoting({ votesPerPerson: 1 })).rejects.toThrow('read-only');
  });

  it('shows count badges on the voted elements once closed, and no dots or hint', async () => {
    const { container, controls, canvas, open, dots, hint, view } = await setup();
    await open();
    press(canvas, [180, 150]);
    await waitFor(() => expect(dots()).toHaveLength(1));
    press(canvas, [180, 150]);
    await waitFor(() => expect(dots()).toHaveLength(2));

    await controls.endVoting();

    await waitFor(() => expect(view()?.status).toBe('closed'));
    const badge = container.querySelector('[data-vote-count]');
    expect(badge?.textContent).toBe('2');
    expect(dots()).toHaveLength(0);
    expect(hint()).toBeNull();
    expect(container.querySelector('.elysion-vote-badges')?.getAttribute('aria-hidden')).toBe(
      'true',
    );
  });

  it('keeps votes after the result is shown: a click no longer votes, and clearing removes the badges', async () => {
    const { container, controls, canvas, open, view } = await setup();
    await open();
    press(canvas, [180, 150]);
    await waitFor(() => expect(view()?.myVotes).toBe(1));
    await controls.endVoting();
    await waitFor(() => expect(container.querySelector('[data-vote-count]')).toBeTruthy());

    press(canvas, [180, 150]);
    await new Promise((resolve) => setTimeout(resolve, 100));
    expect(container.querySelector('[data-vote-count]')?.textContent).toBe('1');

    await controls.clearVotingResults();
    await waitFor(() => expect(container.querySelector('[data-vote-count]')).toBeNull());
  });

  it('puts none of it in an export of the board', async () => {
    const { controls, canvas, open, dots } = await setup();
    await open();
    press(canvas, [180, 150]);
    await waitFor(() => expect(dots()).toHaveLength(1));

    const file = JSON.parse(await ((await controls.exportBoard('excalidraw')) as Blob).text());
    const svg = await ((await controls.exportBoard('svg')) as Blob).text();

    expect(JSON.stringify(file)).not.toMatch(/vote|voting/i);
    expect(svg).not.toMatch(/elysion-vote/);
  });

  it('shows who voted when the voting is named', async () => {
    const { controls, canvas, dots, view } = await setup();
    await controls.startVoting({ votesPerPerson: 1, named: true });
    await waitFor(() => expect(view()?.named).toBe(true));
    press(canvas, [180, 150]);
    await waitFor(() => expect(dots()).toHaveLength(1));

    await controls.endVoting();

    await waitFor(() => expect(view()?.tally?.[0]?.voters).toEqual([{ id: 'u-me', name: 'Me' }]));
  });
});

describe('the corner of an element', () => {
  const element = (angle: number) =>
    ({ x: 100, y: 100, width: 40, height: 20, angle }) as Parameters<typeof topRightCorner>[0];

  it('is the top-right corner of a plain element', () => {
    expect(topRightCorner(element(0))).toEqual({ x: 140, y: 100 });
  });

  it('turns with the element', () => {
    const turned = topRightCorner(element(Math.PI / 2));
    expect(turned.x).toBeCloseTo(130, 5);
    expect(turned.y).toBeCloseTo(130, 5);
  });
});

describe('the size and place of the marks', () => {
  it('spaces the dots by the width of their clickable area, so neighbours do not overlap', async () => {
    const { canvas, open, dots } = await setup();
    await open(5);
    press(canvas, [180, 150]);
    press(canvas, [180, 150]);
    press(canvas, [180, 150]);
    await waitFor(() => expect(dots()).toHaveLength(3));

    // Each dot is placed from the corner by its index: its button is DOT_SPACING wide, so the next one starts where it ends.
    const offsets = Array.from(dots(), (dot) => parseFloat((dot as HTMLElement).style.right));
    expect(DOT_SPACING).toBe(24);
    expect(offsets).toEqual([0, 24, 48]);
  });

  it('leaves a mark on the corner of an element that is big enough for it', () => {
    expect(countAnchor({ x: 140, y: 100 }, { x: 100, y: 120 })).toEqual({ x: 140, y: 100 });
    expect(dotsAnchor({ x: 140, y: 100 }, { x: 100, y: 120 })).toEqual({ x: 140, y: 100 });
  });

  it('moves a count out along the diagonal when the middle of a small element would be under it', () => {
    const anchor = countAnchor({ x: 10, y: 10 }, { x: 0, y: 0 });
    expect(Math.hypot(anchor.x, anchor.y)).toBeCloseTo(24, 5);
    expect(anchor.x).toBeGreaterThan(0);
    expect(anchor.y).toBeGreaterThan(0);
  });

  it('raises the dots above the middle of an element that is too low for them', () => {
    expect(dotsAnchor({ x: 50, y: 100 }, { x: 40, y: 104 })).toEqual({ x: 50, y: 92 });
  });
});

describe('the hint', () => {
  it('counts what is left, and says what to do when nothing is', () => {
    expect(hintText(3, 5)).toBe('Voting: 3 of 5 votes left (click an element to vote)');
    expect(hintText(0, 5)).toContain('no votes left');
  });
});
