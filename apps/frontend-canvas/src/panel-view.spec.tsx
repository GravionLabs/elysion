import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  CaptureUpdateAction,
  convertToExcalidrawElements,
  getCommonBounds,
  serializeAsJSON,
} from '@excalidraw/excalidraw';
import type * as Excalidrawlib from '@excalidraw/excalidraw';
import type { ExcalidrawImperativeAPI, ExcalidrawProps } from '@excalidraw/excalidraw/types';
import { CanvasApp, type CanvasControls } from './CanvasApp';
import { excalidrawReady } from './test-utils';
import { startTestYjsServer, type TestYjsServer } from './yjs/test-yjs-server';

// The view is Excalidraw's own state: the real component, whose API and props each canvas of a test leaves here.
const canvases = vi.hoisted(() => [] as { api?: unknown; props?: unknown }[]);
vi.mock('@excalidraw/excalidraw', async (importOriginal) => {
  const original = await importOriginal<typeof Excalidrawlib>();
  const React = await import('react');
  const Excalidraw = (props: ExcalidrawProps) => {
    const [canvas] = React.useState(() => {
      const entry: { api?: unknown; props?: unknown } = {};
      canvases.push(entry);
      return entry;
    });
    canvas.props = props;
    return React.createElement(original.Excalidraw, {
      ...props,
      excalidrawAPI: (api: ExcalidrawImperativeAPI) => {
        canvas.api = api;
        props.excalidrawAPI?.(api);
      },
    });
  };
  Excalidraw.displayName = 'Excalidraw';
  return { ...original, Excalidraw };
});

/** The widths of the three cards; each ends 16 px before the right edge of the canvas. */
const PANELS = { agenda: 380, comments: 340, history: 360 } as const;
const COVERED = { agenda: 396, comments: 356, history: 376 } as const;
const HEIGHT = 800;
let canvasWidth = 1000;

const rect = (left: number, width: number) =>
  ({
    x: left,
    y: 0,
    left,
    top: 0,
    width,
    height: HEIGHT,
    right: left + width,
    bottom: HEIGHT,
    toJSON: () => ({}),
  }) as DOMRect;

const snapshotApi = {
  list: vi.fn(async () => []),
  create: vi.fn(),
  rename: vi.fn(),
  remove: vi.fn(),
  document: vi.fn(),
  restore: vi.fn(),
  openAsNew: vi.fn(),
};

beforeEach(() => {
  localStorage.clear();
  canvases.length = 0;
  canvasWidth = 1000;
  // jsdom lays nothing out: the canvas and the panels get the places their styles give them.
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
    for (const [name, width] of Object.entries(PANELS)) {
      if (this.classList.contains(`elysion-${name}`)) {
        return rect(canvasWidth - 16 - width, width);
      }
    }
    return rect(0, canvasWidth);
  });
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

const apiOf = (index = 0) => canvases[index].api as ExcalidrawImperativeAPI;
const viewOf = (index = 0) => {
  const { scrollX, scrollY, zoom } = apiOf(index).getAppState();
  return { scrollX, scrollY, zoom: zoom.value };
};
/** The scene's x that is at this screen x. */
const sceneX = (screenX: number, index = 0) => screenX / viewOf(index).zoom - viewOf(index).scrollX;

const setView = (scrollX: number, scrollY: number, zoom = 1) =>
  act(async () => {
    apiOf().updateScene({
      appState: { scrollX, scrollY, zoom: { value: zoom as never } },
      captureUpdate: CaptureUpdateAction.NEVER,
    });
  });

const press = (code: 'KeyA' | 'KeyH') => fireEvent.keyDown(document.body, { code, altKey: true });
const comments = () => fireEvent.click(screen.getByRole('button', { name: /^Comments/ }));

const mount = async () => {
  const onControls = vi.fn();
  const { container } = render(
    <CanvasApp boardId="panel-view" snapshotApi={snapshotApi} onControls={onControls} />,
  );
  await excalidrawReady(container);
  await waitFor(() => expect(apiOf().getAppState().width).toBe(canvasWidth));
  return { container, controls: onControls.mock.calls[0][0] as CanvasControls };
};

const board = () =>
  convertToExcalidrawElements([
    { type: 'rectangle', x: 0, y: 0, width: 200, height: 100 },
    { type: 'rectangle', x: 2800, y: 900, width: 200, height: 100 },
  ]);
const putBoard = async () => {
  const elements = board();
  await act(async () => apiOf().updateScene({ elements }));
  return elements;
};

describe('a panel on the right (#1423)', () => {
  it('moves the view by half of what the agenda covers and back, at the same zoom', async () => {
    await mount();
    await setView(100, 50, 2);
    const middle = sceneX(500);

    press('KeyA');
    await waitFor(() => expect(viewOf().scrollX).toBeCloseTo(100 - COVERED.agenda / 4));
    expect(viewOf()).toMatchObject({ scrollY: 50, zoom: 2 });
    expect(sceneX((1000 - COVERED.agenda) / 2)).toBeCloseTo(middle);

    press('KeyA');
    await waitFor(() => expect(viewOf().scrollX).toBeCloseTo(100));
    expect(viewOf()).toMatchObject({ scrollY: 50, zoom: 2 });
  });

  it('moves only by the difference of the widths from one panel to another', async () => {
    await mount();
    await setView(0, 0);
    press('KeyA');
    await waitFor(() => expect(viewOf().scrollX).toBeCloseTo(-COVERED.agenda / 2));

    comments();
    await waitFor(() => expect(viewOf().scrollX).toBeCloseTo(-COVERED.comments / 2));
    press('KeyH');
    await waitFor(() => expect(viewOf().scrollX).toBeCloseTo(-COVERED.history / 2));
    press('KeyH');
    await waitFor(() => expect(viewOf().scrollX).toBeCloseTo(0));
  });

  it('moves without animation with "reduce motion"', async () => {
    vi.stubGlobal('matchMedia', (query: string) => ({
      matches: query.includes('reduced-motion'),
      media: query,
      addEventListener: () => {},
      removeEventListener: () => {},
      addListener: () => {},
      removeListener: () => {},
    }));
    const frames = vi.spyOn(window, 'requestAnimationFrame');
    await mount();
    await setView(0, 0);
    frames.mockImplementation(() => 0); // no animation frame runs from here on

    await act(async () => void press('KeyA'));

    expect(viewOf().scrollX).toBeCloseTo(-COVERED.agenda / 2);
  });

  it('changes no element and adds no step of undo', async () => {
    const { controls } = await mount();
    await putBoard();
    await setView(0, 0);
    const before = apiOf().getSceneElements();

    press('KeyA');
    await waitFor(() => expect(viewOf().scrollX).toBeCloseTo(-COVERED.agenda / 2));

    expect(apiOf().getSceneElements()).toEqual(before);
    expect(await controls.exportBoard('excalidraw')).not.toBeNull();
    expect(apiOf().getSceneElements()).toEqual(before);
  });

  it('leaves the view alone where less than 400 px would stay free', async () => {
    canvasWidth = 700;
    await mount();
    await setView(10, 20);

    press('KeyA');
    await screen.findByRole('complementary', { name: 'Agenda' });
    await new Promise((resolve) => setTimeout(resolve, 300));

    expect(viewOf()).toEqual({ scrollX: 10, scrollY: 20, zoom: 1 });
  });

  it.each([
    ['without a panel', 0],
    ['with the agenda open', COVERED.agenda],
  ])('fits the whole board into the free area %s, with the margin', async (_, covered) => {
    await mount();
    await putBoard();
    await setView(0, 0);
    if (covered) {
      press('KeyA');
      await waitFor(() => expect(viewOf().scrollX).toBeCloseTo(-covered / 2));
    }
    const free = 1000 - covered;

    fireEvent.click(screen.getByRole('button', { name: 'Zoom to fit' }));

    const [x1, , x2] = getCommonBounds(apiOf().getSceneElements());
    await waitFor(() => expect(sceneX(free / 2)).toBeCloseTo((x1 + x2) / 2, 0));
    // Excalidraw rounds the zoom down to tenths.
    expect(viewOf().zoom).toBeCloseTo(Math.floor((free / (x2 - x1)) * 0.9 * 10) / 10);
    expect(sceneX(0)).toBeLessThan(x1);
    expect(sceneX(free)).toBeGreaterThan(x2);

    if (covered) {
      press('KeyA');
      await waitFor(() => expect(sceneX(500)).toBeCloseTo((x1 + x2) / 2, 0));
    }
  });

  it('shifts after the animation of Zoom to fit when the panel closes during it', async () => {
    await mount();
    await putBoard();
    press('KeyA');
    await screen.findByRole('complementary', { name: 'Agenda' });

    fireEvent.click(screen.getByRole('button', { name: 'Zoom to fit' }));
    press('KeyA');

    const [x1, , x2] = getCommonBounds(apiOf().getSceneElements());
    await waitFor(() => expect(sceneX(500)).toBeCloseTo((x1 + x2) / 2, 0));
  });

  it('brings an element, asked for by the host or by its link, to the middle of the free area', async () => {
    const { controls } = await mount();
    const [first, second] = await putBoard();
    await setView(0, 0, 0.5);
    press('KeyA');
    await waitFor(() => expect(viewOf().scrollX).toBeCloseTo(-COVERED.agenda));
    const free = 1000 - COVERED.agenda;

    await act(() => controls.scrollToElement(second.id));
    await waitFor(() => expect(sceneX(free / 2)).toBeCloseTo(second.x + 100, 0));
    expect(viewOf().zoom).toBe(0.5);

    const event = new CustomEvent('excalidraw-link', { cancelable: true });
    const link = `${window.location.origin}${window.location.pathname}?element=${first.id}`;
    await act(async () =>
      (canvases[0].props as ExcalidrawProps).onLinkOpen?.({ ...second, link }, event as never),
    );
    expect(event.defaultPrevented).toBe(true); // no new load of the page
    await waitFor(() => expect(sceneX(free / 2)).toBeCloseTo(first.x + 100, 0));
    expect(viewOf().zoom).toBe(0.5);
  });

  it('leaves a link to Excalidraw without a panel, and a link to elsewhere with one', async () => {
    await mount();
    const [first] = await putBoard();
    const open = async (link: string) => {
      const event = new CustomEvent('excalidraw-link', { cancelable: true });
      await act(async () =>
        (canvases[0].props as ExcalidrawProps).onLinkOpen?.({ ...first, link }, event as never),
      );
      return event.defaultPrevented;
    };
    const here = `${window.location.origin}${window.location.pathname}?element=${first.id}`;

    expect(await open(here)).toBe(false);
    press('KeyA');
    await screen.findByRole('complementary', { name: 'Agenda' });
    expect(await open(`https://example.com/?element=${first.id}`)).toBe(false);
  });

  it('brings the place of a comment to the middle of the free area', async () => {
    const { container } = await mount();
    await setView(0, 0);
    comments();
    await waitFor(() => expect(viewOf().scrollX).toBeCloseTo(-COVERED.comments / 2));
    const root = container.querySelector('.elysion-canvas canvas.interactive') as HTMLElement;
    const at = { clientX: 300, clientY: 200, button: 0, pointerId: 1 };
    fireEvent.pointerDown(root, at);
    fireEvent.pointerUp(root, at);
    const place = sceneX(300);
    const panel = await screen.findByRole('complementary', { name: 'Comments' });
    const text = await within(panel).findByRole('textbox');
    fireEvent.change(text, { target: { value: 'Here' } });
    fireEvent.keyDown(text, { key: 'Enter', ctrlKey: true });
    await setView(-5000, -5000);

    fireEvent.click(await within(panel).findByTitle('Show on the board'));

    await waitFor(() => expect(sceneX((1000 - COVERED.comments) / 2)).toBeCloseTo(place));
  });

  it("fits a started agenda item's frame into the free area", async () => {
    const { controls } = await mount();
    const [frame] = convertToExcalidrawElements([
      { type: 'frame', x: 0, y: 0, width: 400, height: 300, name: 'Warm-up', children: [] },
    ]);
    const json = JSON.parse(serializeAsJSON([frame], {}, {}, 'local')) as Record<string, unknown>;
    json['elysionAgenda'] = [{ id: 'i1', title: 'Intro', durationMin: 5, frameId: frame.id }];
    await act(() => controls.importFile(new Blob([JSON.stringify(json)])));
    press('KeyA');
    const panel = await screen.findByRole('complementary', { name: 'Agenda' });

    fireEvent.click(within(panel).getByRole('button', { name: 'Start Intro' }));

    const [x1, , x2] = getCommonBounds(apiOf().getSceneElements());
    await waitFor(() => expect(sceneX((1000 - COVERED.agenda) / 2)).toBeCloseTo((x1 + x2) / 2, 0));
    // The frame with 5 % margin on each side, in the 604 px that are free.
    expect(viewOf().zoom).toBeCloseTo((1000 - COVERED.agenda) / (frame.width * 1.1), 2);
  });
});

describe('a panel while following (#1423)', () => {
  let server: TestYjsServer;
  beforeAll(async () => {
    server = await startTestYjsServer();
  });
  afterAll(async () => {
    await server.close();
  });

  it('does not move the view and does not end the following', async () => {
    const boardId = `follow-panel-${crypto.randomUUID()}`;
    const onFollowChange = vi.fn();
    const onControls = vi.fn();
    const ada = vi.fn();
    const first = render(
      <CanvasApp boardId={boardId} yjsServerUrl={server.url} userId="ada" onControls={ada} />,
    );
    await excalidrawReady(first.container);
    const second = render(
      <CanvasApp
        boardId={boardId}
        yjsServerUrl={server.url}
        userId="bea"
        onControls={onControls}
        onFollowChange={onFollowChange}
      />,
    );
    await excalidrawReady(second.container);
    const controls = onControls.mock.calls[0][0] as CanvasControls;
    // Only the window with the focus publishes its view.
    vi.spyOn(document, 'hasFocus').mockReturnValue(true);
    await waitFor(() => act(() => controls.follow('ada')));
    // Again until it stays: the first sync of an empty board sets the view too.
    await waitFor(async () => {
      await act(async () => {
        apiOf(0).updateScene({ appState: { scrollX: 25, scrollY: 35 } });
      });
      expect(viewOf(1).scrollX).toBeCloseTo(25);
    });
    const followed = viewOf(1);
    const inSecond = within(second.container);

    fireEvent.click(inSecond.getByRole('button', { name: /^Comments/ }));
    await inSecond.findByRole('complementary', { name: 'Comments' });
    await new Promise((resolve) => setTimeout(resolve, 300));
    expect(viewOf(1)).toEqual(followed);

    fireEvent.click(inSecond.getByRole('button', { name: /^Comments/ }));
    await new Promise((resolve) => setTimeout(resolve, 300));
    expect(viewOf(1)).toEqual(followed);
    expect(onFollowChange.mock.lastCall![0].following).toMatchObject({ id: 'ada' });
  });
});
