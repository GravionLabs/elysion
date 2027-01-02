import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { CanvasApp, type CanvasAppProps, type CanvasControls } from '../CanvasApp';
import { fakeVotingApi } from '../facilitation/fake-voting-api';
import { excalidrawReady } from '../test-utils';

interface SceneElement {
  type: string;
  text?: string;
  x: number;
  y: number;
  width: number;
  height: number;
  customData?: { elysionStamp?: string };
}

/** A canvas with the real Excalidraw (jsdom has no layout: client = canvas coordinates, at 100 % zoom). */
async function openCanvas(props: Partial<CanvasAppProps> = {}) {
  const onControls = vi.fn<(controls: CanvasControls) => void>();
  const app = (change: Partial<CanvasAppProps> = {}) => (
    <CanvasApp boardId="test-board" onControls={onControls} {...props} {...change} />
  );
  const { container, rerender } = render(app());
  await excalidrawReady(container);
  const controls = onControls.mock.calls[0][0];
  const canvas = container.querySelector('canvas.interactive')!;
  const excalidraw = container.querySelector<HTMLElement>('.excalidraw')!;
  return {
    canvas,
    excalidraw,
    controls,
    update: (change: Partial<CanvasAppProps>) => rerender(app(change)),
    stamps: async () => {
      const blob = await controls.exportBoard('excalidraw');
      if (!blob) return [];
      const { elements } = JSON.parse(await blob.text()) as { elements: SceneElement[] };
      return elements.filter((element) => element.customData?.elysionStamp);
    },
    click: (x: number, y: number) => {
      const init = {
        clientX: x,
        clientY: y,
        pointerId: 1,
        pointerType: 'mouse',
        isPrimary: true,
        button: 0,
      };
      fireEvent.pointerMove(canvas, init);
      fireEvent.pointerDown(canvas, init);
      fireEvent.pointerUp(canvas, init);
    },
  };
}

const button = () => screen.getByTestId('elysion-tool-stamp');
const pressed = (element: HTMLElement) => element.getAttribute('aria-pressed') === 'true';
const tool = (name: string) => screen.getByRole('button', { name });
async function startStamping() {
  fireEvent.click(button());
  await waitFor(() => expect(pressed(button())).toBe(true));
}
const stopped = () => waitFor(() => expect(pressed(button())).toBe(false));
const stampsLeft = (board: Awaited<ReturnType<typeof openCanvas>>, count: number) =>
  waitFor(async () => expect(await board.stamps()).toHaveLength(count));

beforeEach(() => window.localStorage.clear());

describe('stamping on the canvas', () => {
  it('puts a stamp with its center at each click until the button is clicked again', async () => {
    const board = await openCanvas();
    await startStamping();
    expect(pressed(tool('Selection'))).toBe(false);

    board.click(200, 150);
    board.click(400, 300);

    const placed = await board.stamps();
    expect(placed.map((s) => [s.x + s.width / 2, s.y + s.height / 2])).toEqual([
      [200, 150],
      [400, 300],
    ]);
    expect(placed.map((s) => s.text)).toEqual(['👍', '👍']);
    expect(pressed(button())).toBe(true);

    fireEvent.click(button());
    await stopped();
    board.click(500, 300);
    expect(await board.stamps()).toHaveLength(2);
    expect(pressed(tool('Selection'))).toBe(true);
  });

  it('goes on with the stamp chosen in the menu and remembers it', async () => {
    const board = await openCanvas();
    await startStamping();
    fireEvent.click(screen.getByTestId('elysion-stamp-choose'));
    fireEvent.click(screen.getByRole('menuitemradio', { name: 'Rocket' }));

    board.click(200, 150);

    expect((await board.stamps()).map((s) => s.text)).toEqual(['🚀']);
    expect(button().textContent).toBe('🚀');
    expect(window.localStorage.getItem('elysion.stamp')).toBe('Rocket');
  });

  it('shows the stamp at the mouse over the canvas only', async () => {
    const board = await openCanvas();
    const preview = () => screen.queryByTestId('elysion-stamp-preview');
    await startStamping();

    fireEvent.pointerMove(board.canvas, { clientX: 120, clientY: 90, pointerType: 'mouse' });
    expect(preview()?.textContent).toBe('👍');
    expect([preview()?.style.left, preview()?.style.top]).toEqual(['120px', '90px']);
    fireEvent.pointerMove(button(), { clientX: 10, clientY: 10, pointerType: 'mouse' });
    expect(preview()).toBeNull();
    fireEvent.pointerMove(board.canvas, { clientX: 120, clientY: 90, pointerType: 'touch' });
    expect(preview()).toBeNull();
  });

  it('puts one in the middle of the view with Enter, where the focus is after the start', async () => {
    const board = await openCanvas();
    button().focus();
    await startStamping();
    expect(document.activeElement).toBe(board.excalidraw);

    fireEvent.keyDown(document.activeElement!, { key: 'Enter', code: 'Enter' });
    fireEvent.keyDown(document.activeElement!, { key: 'Enter', code: 'Enter', repeat: true });

    expect(await board.stamps()).toHaveLength(1);
  });

  it('leaves Enter on a button to the button', async () => {
    const board = await openCanvas();
    await startStamping();

    fireEvent.keyDown(screen.getByTestId('elysion-undo'), { key: 'Enter', code: 'Enter' });

    expect(await board.stamps()).toHaveLength(0);
  });

  it('makes each stamp one undo step', async () => {
    const board = await openCanvas();
    await startStamping();
    board.click(200, 150);
    board.click(400, 300);

    fireEvent.click(screen.getByTestId('elysion-undo'));
    await stampsLeft(board, 1);
    fireEvent.click(screen.getByTestId('elysion-undo'));
    await stampsLeft(board, 0);
    expect(pressed(button())).toBe(true);
  });

  it('is no added note', async () => {
    const onUserAction = vi.fn();
    const board = await openCanvas({ onUserAction });
    await startStamping();
    board.click(200, 150);

    // The note comes after it: only that one is told.
    fireEvent.click(tool('Sticky note'));
    await waitFor(() => expect(onUserAction).toHaveBeenCalledWith('note-added'));
    expect(await board.stamps()).toHaveLength(1);
    expect(onUserAction).toHaveBeenCalledTimes(1);
  });
});

describe('the end of stamping', () => {
  it('is Escape, on the canvas and on the toolbar', async () => {
    const board = await openCanvas();
    for (const target of [board.excalidraw, button()]) {
      await startStamping();
      fireEvent.keyDown(target, { key: 'Escape', code: 'Escape' });
      await stopped();
      expect(pressed(tool('Selection'))).toBe(true);
    }
  });

  it('is another tool, from the toolbar or by its key, which is not locked afterwards', async () => {
    const board = await openCanvas();
    await startStamping();
    fireEvent.click(tool('Rectangle'));
    await stopped();
    expect(pressed(tool('Rectangle'))).toBe(true);
    // A tool that is not locked gives way to the selection after one shape.
    const at = (x: number) => ({ clientX: x, clientY: x, pointerId: 1, button: 0, buttons: 1 });
    fireEvent.pointerDown(board.canvas, at(100));
    fireEvent.pointerMove(board.canvas, at(150));
    fireEvent.pointerMove(board.canvas, at(200));
    fireEvent.pointerUp(board.canvas, at(200));
    await waitFor(() => expect(pressed(tool('Selection'))).toBe(true));

    await startStamping();
    fireEvent.keyDown(board.excalidraw, { key: 'e', code: 'KeyE' });
    await stopped();
    // The eraser goes back to the tool before it: not to stamping.
    fireEvent.keyDown(board.excalidraw, { key: 'e', code: 'KeyE' });
    await waitFor(() => expect(pressed(tool('Selection'))).toBe(true));
    expect(pressed(button())).toBe(false);
  });

  it('is placing a comment, and stamping ends that in turn', async () => {
    const { canvas } = await openCanvas();
    const root = canvas.closest('.elysion-canvas')!;
    await startStamping();

    fireEvent.click(screen.getByTestId('elysion-tool-comments'));
    await stopped();
    expect(root.hasAttribute('data-comment-mode')).toBe(true);

    await startStamping();
    expect(root.hasAttribute('data-comment-mode')).toBe(false);
  });

  it('is the change to read-only: no stamp is written any more, also not after it', async () => {
    const board = await openCanvas();
    await startStamping();

    board.update({ readOnly: true });
    board.click(200, 150);
    fireEvent.keyDown(board.excalidraw, { key: 'Enter', code: 'Enter' });
    expect(screen.queryByTestId('elysion-tool-stamp')).toBeNull();

    board.update({ readOnly: false });
    await stopped();
    board.click(200, 150);
    expect(await board.stamps()).toHaveLength(0);
  });

  it('is an open voting, and it does not come back after it', async () => {
    const server = fakeVotingApi();
    const board = await openCanvas({ votingApi: server.api });
    await startStamping();

    await board.controls.startVoting({ votesPerPerson: 3, name: 'Pick' });
    await waitFor(() => expect(button().getAttribute('aria-disabled')).toBe('true'));
    await stopped();
    board.click(200, 150);

    await board.controls.endVoting();
    await waitFor(() => expect(button().getAttribute('aria-disabled')).toBeNull());
    expect(pressed(button())).toBe(false);
    board.click(200, 150);
    expect(await board.stamps()).toHaveLength(0);
  });
});
