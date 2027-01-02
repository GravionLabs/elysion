import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { inflateSync } from 'node:zlib';
import { beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest';
import { convertToExcalidrawElements, serializeAsJSON } from '@excalidraw/excalidraw';
import { CanvasApp, type CanvasControls } from './CanvasApp';
import { fakeVotingApi } from './facilitation/fake-voting-api';
import { MAX_TIMER_MS } from './facilitation/timer';
import { de } from './i18n';
import { createConnector } from './connector';
import { STICKY_COLORS, borderColor, createStickyNote, paperColor } from './sticky-note';
import { excalidrawReady } from './test-utils';
import { startTestYjsServer } from './yjs/test-yjs-server';

/** Excalidraw's own theme shortcut, Alt+Shift+D; it listens on its container, once it has loaded. */
async function switchThemeWithShortcut(container: HTMLElement) {
  await excalidrawReady(container);
  fireEvent.keyDown(container.querySelector('.excalidraw') as HTMLElement, {
    key: 'D',
    code: 'KeyD',
    altKey: true,
    shiftKey: true,
  });
}

/** What the pages of a PDF of jsPDF draw, its compressed streams unpacked: enough to find a line of text. */
async function pdfText(blob: Blob): Promise<string> {
  const raw = Buffer.from(await blob.arrayBuffer()).toString('latin1');
  return [...raw.matchAll(/\/FlateDecode[^>]*>>\s*stream\r?\n([\s\S]*?)\r?\nendstream/g)]
    .map(([, stream]) => inflateSync(Buffer.from(stream, 'latin1')).toString('latin1'))
    .join('\n');
}

/** The text of the menu's "Field name…" (#1379) with nothing selected: its label and what to select. */
const FIELD_ITEM = 'Field name…Select one shape, frame or text';

describe('CanvasApp', () => {
  beforeEach(() => localStorage.clear()); // the sticky color and the grid are kept per browser
  it('renders the Excalidraw canvas', async () => {
    render(<CanvasApp boardId="test-board" />);

    expect(await screen.findByTestId('toolbar-rectangle')).toBeTruthy();
  });

  it('scopes the ariadne tokens to the canvas root and applies an explicit theme', async () => {
    const { container } = render(<CanvasApp boardId="test-board" theme="dark" />);
    await screen.findByTestId('toolbar-rectangle');

    const root = container.querySelector('.elysion-canvas');
    expect(root?.getAttribute('data-theme')).toBe('dark');
    expect(root?.querySelector('.excalidraw.theme--dark')).toBeTruthy();
  });

  it('defaults to the light theme when the system has no dark preference', async () => {
    const { container } = render(<CanvasApp boardId="test-board" />);
    await screen.findByTestId('toolbar-rectangle');

    expect(container.querySelector('.elysion-canvas')?.getAttribute('data-theme')).toBe('light');
  });

  it("keeps Excalidraw's theme shortcut (Alt+Shift+D) and the tokens follow it", async () => {
    const { container } = render(<CanvasApp boardId="test-board" theme="light" />);
    await screen.findByTestId('toolbar-rectangle');

    await switchThemeWithShortcut(container);

    await waitFor(() =>
      expect(container.querySelector('.elysion-canvas')?.getAttribute('data-theme')).toBe('dark'),
    );
    expect(container.querySelector('.excalidraw.theme--dark')).toBeTruthy();
  });

  it('reports a theme switched inside the canvas, but not one the host set', async () => {
    const onThemeChange = vi.fn();
    const { container, rerender } = render(
      <CanvasApp boardId="test-board" theme="light" onThemeChange={onThemeChange} />,
    );
    await screen.findByTestId('toolbar-rectangle');
    expect(onThemeChange).not.toHaveBeenCalled();

    // The host changes the attribute: the canvas follows, and nobody needs to be told.
    rerender(<CanvasApp boardId="test-board" theme="dark" onThemeChange={onThemeChange} />);
    await waitFor(() =>
      expect(container.querySelector('.elysion-canvas')?.getAttribute('data-theme')).toBe('dark'),
    );
    expect(onThemeChange).not.toHaveBeenCalled();

    // The user switches it with Excalidraw's own toggle.
    await switchThemeWithShortcut(container);

    await waitFor(() => expect(onThemeChange).toHaveBeenCalledWith('light'));
    expect(onThemeChange).toHaveBeenCalledTimes(1);
  });

  it('reports the connection status, starting with connecting', async () => {
    const onStatusChange = vi.fn();
    render(<CanvasApp boardId="test-board" onStatusChange={onStatusChange} />);
    await screen.findByTestId('toolbar-rectangle');

    expect(onStatusChange).toHaveBeenCalledWith('connecting');
  });

  it('hands the host controls once, and they open and close the library sidebar', async () => {
    const onControls = vi.fn();
    const onLibraryChange = vi.fn();
    render(
      <CanvasApp boardId="test-board" onControls={onControls} onLibraryChange={onLibraryChange} />,
    );
    await screen.findByTestId('toolbar-rectangle');

    expect(onControls).toHaveBeenCalledTimes(1);
    const { toggleLibrary } = onControls.mock.calls[0][0];
    expect(onLibraryChange).not.toHaveBeenCalled();

    act(() => {
      toggleLibrary();
    });
    await waitFor(() => expect(onLibraryChange).toHaveBeenLastCalledWith(true));

    act(() => {
      toggleLibrary();
    });
    await waitFor(() => expect(onLibraryChange).toHaveBeenLastCalledWith(false));
    expect(onLibraryChange).toHaveBeenCalledTimes(2);
  });

  describe('one panel on the right edge, the library included (#1276)', () => {
    const snapshotApi = {
      list: vi.fn(async () => []),
      create: vi.fn(),
      rename: vi.fn(),
      remove: vi.fn(),
      document: vi.fn(),
      restore: vi.fn(),
      openAsNew: vi.fn(),
    };
    const alt = (code: string) => () => {
      fireEvent.keyDown(document.body, { code, altKey: true });
    };
    const ways: [string, 'Agenda' | 'Comments' | 'History', () => void][] = [
      ['Alt+A', 'Agenda', alt('KeyA')],
      ['Alt+H', 'History', alt('KeyH')],
      [
        'the toolbar',
        'Comments',
        () => fireEvent.click(screen.getByRole('button', { name: /^Comments/ })),
      ],
    ];
    const renderWithLibrary = async () => {
      const onControls = vi.fn();
      const onLibraryChange = vi.fn();
      const { container } = render(
        <CanvasApp
          boardId="test-board"
          snapshotApi={snapshotApi}
          onControls={onControls}
          onLibraryChange={onLibraryChange}
        />,
      );
      await excalidrawReady(container);
      const toggle = onControls.mock.calls[0][0].toggleLibrary as () => void;
      return { container, onLibraryChange, toggleLibrary: () => act(() => toggle()) };
    };

    it.each(ways)('with %s, %s and the library close each other', async (_, name, open) => {
      const { onLibraryChange, toggleLibrary } = await renderWithLibrary();
      toggleLibrary();
      await waitFor(() => expect(onLibraryChange).toHaveBeenLastCalledWith(true));

      open();
      expect(await screen.findByRole('complementary', { name })).toBeTruthy();
      await waitFor(() => expect(onLibraryChange).toHaveBeenLastCalledWith(false));

      toggleLibrary();
      await waitFor(() => expect(screen.queryByRole('complementary', { name })).toBeNull());
      expect(onLibraryChange).toHaveBeenLastCalledWith(true);
    });

    it('gives up the comment being placed when the library opens', async () => {
      const { container, toggleLibrary } = await renderWithLibrary();
      fireEvent.click(screen.getByRole('button', { name: /^Comments/ }));
      expect(container.querySelector('[data-comment-mode]')).toBeTruthy();

      toggleLibrary();

      await waitFor(() => expect(container.querySelector('[data-comment-mode]')).toBeNull());
    });

    it('closes the panel when the library opens from inside Excalidraw', async () => {
      const { container, onLibraryChange } = await renderWithLibrary();
      alt('KeyA')();
      await screen.findByRole('complementary', { name: 'Agenda' });

      // Excalidraw's own shortcut of the search, a tab of the same sidebar.
      fireEvent.keyDown(container.querySelector('.excalidraw') as HTMLElement, {
        key: 'f',
        code: 'KeyF',
        ctrlKey: true,
      });

      await waitFor(() => expect(onLibraryChange).toHaveBeenLastCalledWith(true));
      expect(screen.queryByRole('complementary', { name: 'Agenda' })).toBeNull();
    });
  });

  it("does not show Excalidraw's own floating Library button", async () => {
    const { container } = render(<CanvasApp boardId="test-board" />);
    await screen.findByTestId('toolbar-rectangle');

    // Our hidden trigger takes the place of Excalidraw's fallback; its label wrapper stays empty.
    const triggers = [...container.querySelectorAll('.default-sidebar-trigger')];
    expect(triggers).toHaveLength(1);
    expect(getComputedStyle(triggers[0]).display).toBe('none');
    for (const label of container.querySelectorAll('.sidebar-trigger__label-element')) {
      expect(label.textContent).toBe('');
    }
  });

  it("hides Excalidraw's hamburger: the menu is in the toolbar", async () => {
    render(<CanvasApp boardId="test-board" />);
    await screen.findByTestId('toolbar-rectangle');

    // Excalidraw's own stylesheet is not applied in the test, so the rule that hides its trigger is checked as written.
    const css = readFileSync(join(process.cwd(), 'src/styles/toolbar.css'), 'utf8');
    expect(css).toMatch(/\.main-menu-trigger\s*\{\s*display:\s*none;/);
    expect(screen.getByRole('button', { name: 'Canvas menu' })).toBeTruthy();
  });

  it('exports a real sticky note and takes the file back in', async () => {
    const onControls = vi.fn();
    render(<CanvasApp boardId="test-board" onControls={onControls} />);
    await screen.findByTestId('toolbar-rectangle');
    const controls = onControls.mock.calls[0][0];

    expect(await controls.exportBoard('excalidraw')).toBeNull(); // nothing on the board yet

    fireEvent.click(screen.getByRole('button', { name: 'Sticky note' })); // one click: a note in the current color

    const file = (await controls.exportBoard('excalidraw')) as Blob;
    const ids = (JSON.parse(await file.text()).elements as { id: string }[]).map((e) => e.id);
    expect(ids).toHaveLength(2); // the card and its text

    expect(await controls.importFile(file)).toBe(2);
    const again = JSON.parse(await ((await controls.exportBoard('excalidraw')) as Blob).text());
    expect(again.elements.map((e: { id: string }) => e.id).sort()).toEqual([...ids].sort());
  });

  it('refuses what a person asks for in the words of the interface (#1088)', async () => {
    const onControls = vi.fn();
    render(<CanvasApp boardId="test-board" locale="de" onControls={onControls} />);
    await screen.findByTestId('toolbar-rectangle');
    const controls = onControls.mock.calls[0][0];
    const noBoard = new Blob(['not a board']);

    await expect(controls.importFile(noBoard)).rejects.toThrow(de.errorNotExcalidraw);
    await expect(controls.insertFile(noBoard)).rejects.toThrow(de.errorNotExcalidraw);
    await expect(controls.startTimer(0)).rejects.toThrow(de.errorTimerDuration(MAX_TIMER_MS));
  });

  it('counts the timer and the agenda on the local clock plus the difference to the server (clockOffsetMs)', async () => {
    const onControls = vi.fn();
    const onTimerChange = vi.fn();
    const app = (clockOffsetMs: number) => (
      <CanvasApp
        boardId="test-board"
        onControls={onControls}
        onTimerChange={onTimerChange}
        clockOffsetMs={clockOffsetMs}
      />
    );
    const view = render(app(30_000));
    await screen.findByTestId('toolbar-rectangle');
    const controls = onControls.mock.calls[0][0];
    const last = () => onTimerChange.mock.lastCall![0];
    /** `value` is a time of a clock that is `offset` ahead of this one, taken just now. */
    const expectNow = (value: number, offset: number) => {
      expect(Math.abs(value - (Date.now() + offset))).toBeLessThan(5000);
    };

    await act(() => controls.startTimer(10 * 60_000));
    expectNow(last().startedAt, 30_000);

    view.rerender(app(-60_000)); // a new difference reaches the controls handed out before
    await act(() => controls.pauseTimer());
    expectNow(last().pausedAt, -60_000);
    // Started 90 s "later" on this clock than it is now: that much more is left.
    expect(Math.abs(last().remainingAtPauseMs - (10 * 60_000 + 90_000))).toBeLessThan(5000);

    view.rerender(app(120_000));
    const left = last().remainingAtPauseMs as number;
    await act(() => controls.resumeTimer());
    expectNow(last().startedAt + last().durationMs - left, 120_000);

    // The timer has ended on the corrected clock only (it runs on the local one): exactly the added minute is left there.
    const ended = 120_000 + left + 5 * 60_000;
    view.rerender(app(ended));
    await act(() => controls.extendTimer(60_000));
    expectNow(last().startedAt + last().durationMs - 60_000, ended);

    view.rerender(app(180_000));
    const item = { id: 'i1', title: 'Intro', durationMin: 5, frameId: null };
    const second = { id: 'i2', title: 'Ideas', durationMin: 20, frameId: null };
    const board = { type: 'excalidraw', elements: [], elysionAgenda: [item, second] };
    await act(() => controls.importFile(new Blob([JSON.stringify(board)])));
    fireEvent.keyDown(document.body, { key: 'a', code: 'KeyA', altKey: true });
    const panel = await screen.findByRole('complementary', { name: 'Agenda' });
    fireEvent.click(within(panel).getByRole('button', { name: 'Start Intro' }));
    await waitFor(() => expect(last().durationMs).toBe(5 * 60_000));
    expectNow(last().startedAt, 180_000);

    view.rerender(app(240_000));
    // The panel counts on the same clock: a minute more of difference is a minute spent.
    expect(within(panel).getByText(/^1:0\d spent$/)).toBeTruthy();
    fireEvent.click(within(panel).getByRole('button', { name: 'Next' }));
    await waitFor(() => expect(last().durationMs).toBe(20 * 60_000));
    expectNow(last().startedAt, 240_000);
  });

  it('recolors the selected notes from their bar in one step of Undo, in the stored colors also in the dark theme', async () => {
    const onControls = vi.fn();
    const { container } = render(
      <CanvasApp boardId="test-board" theme="dark" onControls={onControls} />,
    );
    await screen.findByTestId('toolbar-rectangle');
    await excalidrawReady(container);
    const controls = onControls.mock.calls[0][0];
    const cards = async () =>
      (
        JSON.parse(await ((await controls.exportBoard('excalidraw')) as Blob).text()).elements as {
          type: string;
          backgroundColor: string;
          strokeColor: string;
        }[]
      )
        .filter((element) => element.type === 'rectangle')
        .map((element) => [element.backgroundColor, element.strokeColor]);
    const root = container.querySelector('.elysion-canvas')!;
    const red = STICKY_COLORS[2];

    fireEvent.click(screen.getByRole('button', { name: 'Sticky note' })); // selected at once
    const bar = await screen.findByRole('toolbar', { name: 'Note options' });
    expect(root.classList).toContain('elysion-canvas--sticky-bar'); // which hides Excalidraw's panel

    fireEvent.click(within(bar).getByRole('button', { name: 'Red' }));
    await waitFor(async () => expect(await cards()).toEqual([[paperColor(red), borderColor(red)]]));
    expect(within(bar).getByRole('button', { name: 'Red' }).getAttribute('aria-pressed')).toBe(
      'true',
    );

    fireEvent.click(screen.getByTestId('elysion-undo'));
    await waitFor(async () =>
      expect(await cards()).toEqual([
        [paperColor(STICKY_COLORS[0]), borderColor(STICKY_COLORS[0])],
      ]),
    );
  });

  it('sizes, duplicates and deletes the selected note from the bar, one Undo each', async () => {
    const onControls = vi.fn();
    const { container } = render(<CanvasApp boardId="test-board" onControls={onControls} />);
    await screen.findByTestId('toolbar-rectangle');
    await excalidrawReady(container);
    const controls = onControls.mock.calls[0][0];
    const elements = async () =>
      (
        JSON.parse(await ((await controls.exportBoard('excalidraw')) as Blob).text()).elements as {
          type: string;
          isDeleted: boolean;
          fontSize?: number;
          x: number;
          y: number;
          width: number;
          height: number;
        }[]
      ).filter((element) => !element.isDeleted);
    const sizes = async () =>
      (await elements()).flatMap((element) => (element.type === 'text' ? [element.fontSize] : []));
    const undo = () => fireEvent.click(screen.getByTestId('elysion-undo'));

    fireEvent.click(screen.getByRole('button', { name: 'Sticky note' }));
    const button = async (name: string) =>
      within(await screen.findByRole('toolbar', { name: 'Note options' })).getByRole('button', {
        name,
      });

    await waitFor(async () => expect((await elements())[1]?.height).toBeCloseTo(23));
    fireEvent.click(await button('Text size XL'));
    await waitFor(async () => expect(await sizes()).toEqual([36]));
    const [card, text] = await elements();
    expect(text.height).toBeCloseTo(41.4); // one line of the new size, laid out again
    // Centered in the note, and inside it.
    expect(text.x + text.width / 2).toBeCloseTo(card.x + card.width / 2);
    expect(text.y + text.height / 2).toBeCloseTo(card.y + card.height / 2);
    expect(text.height).toBeLessThan(card.height);
    expect((await button('Text size XL')).getAttribute('aria-pressed')).toBe('true');
    undo();
    await waitFor(async () => expect(await sizes()).toEqual([20]));

    fireEvent.click(await button('Duplicate'));
    await waitFor(async () => expect(await elements()).toHaveLength(4));
    // The copy is the selection: a size changes it alone.
    fireEvent.click(await button('Text size S'));
    await waitFor(async () => expect(await sizes()).toEqual([20, 16]));

    const remove = await button('Delete');
    remove.focus();
    fireEvent.click(remove);
    await waitFor(async () => expect(await elements()).toHaveLength(2));
    expect(document.activeElement).toBe(container.querySelector('.excalidraw'));
    undo();
    await waitFor(async () => expect(await elements()).toHaveLength(4));
  });

  it('sizes the other selected notes when one of them has an empty text', async () => {
    const server = await startTestYjsServer();
    onTestFinished(() => server.close());
    // Somebody else clears the text of a note to type another one: the note keeps an empty text.
    const notes = [
      ...createStickyNote(STICKY_COLORS[0], { x: 0, y: 0 }),
      ...createStickyNote(STICKY_COLORS[0], { x: 400, y: 0 }, 'Other'),
    ];
    const doc = server.docOf('test-board');
    const shared = doc.getMap('elements');
    let emptied = false;
    for (const note of notes) {
      const empty: boolean = !emptied && note.type === 'text';
      emptied ||= empty;
      shared.set(note.id, empty ? { ...note, text: '', originalText: '' } : { ...note });
    }
    const onSynced = vi.fn();
    const { container, unmount } = render(
      <CanvasApp boardId="test-board" yjsServerUrl={server.url} onSynced={onSynced} />,
    );
    onTestFinished(unmount);
    await excalidrawReady(container);
    await waitFor(() => expect(onSynced).toHaveBeenCalled());
    const texts = () =>
      [...shared.values()]
        .map((element) => element as { type: string; originalText: string; fontSize: number })
        .filter((element) => element.type === 'text')
        .map(({ originalText, fontSize }) => `${originalText}:${fontSize}`)
        .sort((a, b) => a.localeCompare(b));

    fireEvent.keyDown(container.querySelector('.excalidraw') as HTMLElement, {
      key: 'a',
      code: 'KeyA',
      ctrlKey: true,
      metaKey: true,
    });
    const bar = await screen.findByRole('toolbar', { name: 'Note options' });
    fireEvent.click(within(bar).getByRole('button', { name: 'Text size XL' }));

    await waitFor(() => expect(texts()).toEqual([':36', 'Other:36']));
  });

  it('grows a note whose text does not fit in the new size, so that the text stays inside it', async () => {
    const server = await startTestYjsServer();
    onTestFinished(() => server.close());
    // Five lines: 115 px high in the size M, 207 px in XL, more than the 160 px of the note.
    const shared = server.docOf('test-board').getMap('elements');
    for (const element of createStickyNote(
      STICKY_COLORS[0],
      { x: 0, y: 0 },
      'One\nTwo\nThree\nFour\nFive',
    )) {
      shared.set(element.id, { ...element });
    }
    const onSynced = vi.fn();
    const { container, unmount } = render(
      <CanvasApp boardId="test-board" yjsServerUrl={server.url} onSynced={onSynced} />,
    );
    onTestFinished(unmount);
    await excalidrawReady(container);
    await waitFor(() => expect(onSynced).toHaveBeenCalled());
    const element = (type: string) =>
      [...shared.values()]
        .map((value) => value as { type: string; y: number; height: number })
        .find((value) => value.type === type)!;
    expect(element('rectangle').height).toBe(160);
    expect(element('text').height).toBeCloseTo(115);

    fireEvent.keyDown(container.querySelector('.excalidraw') as HTMLElement, {
      key: 'a',
      code: 'KeyA',
      ctrlKey: true,
      metaKey: true,
    });
    const bar = await screen.findByRole('toolbar', { name: 'Note options' });
    fireEvent.click(within(bar).getByRole('button', { name: 'Text size XL' }));

    await waitFor(() => expect(element('text').height).toBeCloseTo(207));
    const card = element('rectangle');
    const text = element('text');
    expect(card.height).toBeGreaterThan(207);
    expect(text.y).toBeGreaterThan(card.y);
    expect(text.y + text.height).toBeLessThan(card.y + card.height);
  });

  it("shows Excalidraw's panel after More options, and the bar again for the next selection", async () => {
    const { container } = render(<CanvasApp boardId="test-board" />);
    await screen.findByTestId('toolbar-rectangle');
    await excalidrawReady(container);
    const root = container.querySelector('.elysion-canvas')!;

    fireEvent.click(screen.getByRole('button', { name: 'Sticky note' }));
    fireEvent.click(await screen.findByRole('button', { name: 'More options' }));
    expect(screen.queryByRole('toolbar', { name: 'Note options' })).toBeNull();
    expect(root.classList).not.toContain('elysion-canvas--sticky-bar');

    fireEvent.click(screen.getByRole('button', { name: 'Sticky note' })); // another selection
    expect(await screen.findByRole('toolbar', { name: 'Note options' })).toBeTruthy();
    expect(root.classList).toContain('elysion-canvas--sticky-bar');

    // Excalidraw's panel is hidden by its internal class, checked as written (its stylesheet is not applied here).
    const css = readFileSync(join(process.cwd(), 'src/styles/toolbar.css'), 'utf8');
    expect(css).toMatch(
      /\.elysion-canvas--sticky-bar \.selected-shape-actions\s*\{\s*display:\s*none;/,
    );
  });

  it('opens the panel with More options in the compact layout, and closes it for the next selection', async () => {
    // Excalidraw takes the layout from the size of the body and of its own container.
    const size = (value: number) => ({ configurable: true, get: () => value });
    Object.defineProperty(document.body, 'clientWidth', size(390));
    Object.defineProperty(document.body, 'clientHeight', size(800));
    onTestFinished(() => {
      Reflect.deleteProperty(document.body, 'clientWidth');
      Reflect.deleteProperty(document.body, 'clientHeight');
    });
    const { container } = render(<CanvasApp boardId="test-board" />);
    await screen.findByTestId('toolbar-rectangle');
    await excalidrawReady(container);
    const panel = () => container.querySelector('.App-mobile-menu');
    const bar = () => screen.queryByRole('toolbar', { name: 'Note options' });
    expect(container.querySelector('.mobile-misc-tools-container')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Sticky note' }));
    fireEvent.click(await screen.findByRole('button', { name: 'More options' }));
    await waitFor(() => expect(panel()).toBeTruthy());
    expect(bar()).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: 'Sticky note' })); // another selection
    await waitFor(() => expect(bar()).toBeTruthy());
    await waitFor(() => expect(panel()).toBeNull());

    // Excalidraw's own Edit button does the same as More options.
    fireEvent.click(screen.getByRole('button', { name: 'Edit' }));
    await waitFor(() => expect(panel()).toBeTruthy());
    expect(bar()).toBeNull();
  });

  it('has no bar for a viewer', async () => {
    const { container, rerender } = render(<CanvasApp boardId="test-board" />);
    await screen.findByTestId('toolbar-rectangle');
    await excalidrawReady(container);
    fireEvent.click(screen.getByRole('button', { name: 'Sticky note' }));
    await screen.findByRole('toolbar', { name: 'Note options' });

    rerender(<CanvasApp boardId="test-board" readOnly />);
    expect(screen.queryByRole('toolbar', { name: 'Note options' })).toBeNull();
    expect(container.querySelector('.elysion-canvas--sticky-bar')).toBeNull();
  });

  it('says whether the board is empty, and replaces it with its agenda in one step of Undo (#1421)', async () => {
    const onControls = vi.fn();
    render(<CanvasApp boardId="test-board" onControls={onControls} />);
    await screen.findByTestId('toolbar-rectangle');
    const controls = onControls.mock.calls[0][0];
    const scene = async () => {
      const blob = (await controls.exportBoard('excalidraw')) as Blob;
      return JSON.parse(await blob.text()) as {
        elements: { id: string }[];
        elysionAgenda?: { id: string }[];
      };
    };
    expect(controls.isEmpty()).toBe(true);
    fireEvent.click(screen.getByRole('button', { name: 'Sticky note' }));
    expect(controls.isEmpty()).toBe(false);
    const template = await scene();
    const item = { id: 'i1', title: 'Intro', durationMin: 5, frameId: null };
    const agenda = new Blob([JSON.stringify({ ...template, elysionAgenda: [item] })]);
    const plain = new Blob([
      JSON.stringify({
        ...template,
        elements: template.elements.map((e) => ({ ...e, id: `new-${e.id}` })),
      }),
    ]);

    await act(() => controls.importFile(agenda, { replaceAgenda: true }));
    expect((await scene()).elysionAgenda).toMatchObject([{ id: 'i1' }]);
    // A file without an agenda leaves it for an import, and removes it when the board is replaced by a template.
    await act(() => controls.importFile(plain));
    expect((await scene()).elysionAgenda).toHaveLength(1);
    await act(() => controls.importFile(plain, { replaceAgenda: true }));
    expect((await scene()).elysionAgenda).toBeUndefined();

    const before = (await scene()).elements.map((e) => e.id);
    await act(() => controls.importFile(new Blob([JSON.stringify(template)])));
    expect((await scene()).elements.map((e) => e.id)).not.toEqual(before);
    fireEvent.click(screen.getByTestId('elysion-undo'));
    await waitFor(async () => expect((await scene()).elements.map((e) => e.id)).toEqual(before));
  });

  it('inserts a template next to what is on the board, keeping it, as one undoable step', async () => {
    const onControls = vi.fn();
    render(<CanvasApp boardId="test-board" onControls={onControls} />);
    await screen.findByTestId('toolbar-rectangle');
    const controls = onControls.mock.calls[0][0];
    fireEvent.click(screen.getByRole('button', { name: 'Sticky note' })); // one click: a note in the current color
    const file = (await controls.exportBoard('excalidraw')) as Blob;
    const ids = async () =>
      (
        JSON.parse(await ((await controls.exportBoard('excalidraw')) as Blob).text()).elements as {
          id: string;
        }[]
      ).map((e) => e.id);
    const before = await ids();

    expect(await controls.insertFile(file)).toBe(2);

    const after = await ids();
    expect(after).toHaveLength(4);
    expect(after.filter((id) => !before.includes(id))).toHaveLength(2);
    expect(before.every((id) => after.includes(id))).toBe(true);

    fireEvent.click(screen.getByTestId('elysion-undo'));
    await waitFor(async () => expect(await ids()).toEqual(before));
  });

  it('zooms from the toolbar in steps of 10% and resets to 100%', async () => {
    render(<CanvasApp boardId="test-board" />);
    await screen.findByTestId('toolbar-rectangle');
    const level = () => screen.getByTestId('elysion-zoom-reset').textContent;
    expect(level()).toBe('100%');

    fireEvent.click(screen.getByRole('button', { name: 'Zoom in' }));
    await waitFor(() => expect(level()).toBe('110%'));
    fireEvent.click(screen.getByRole('button', { name: 'Zoom in' }));
    await waitFor(() => expect(level()).toBe('120%'));
    fireEvent.click(screen.getByRole('button', { name: 'Zoom out' }));
    await waitFor(() => expect(level()).toBe('110%'));

    fireEvent.click(screen.getByRole('button', { name: /Reset zoom to 100%/ }));
    await waitFor(() => expect(level()).toBe('100%'));
  });

  it('does not zoom out below 10%', async () => {
    render(<CanvasApp boardId="test-board" />);
    await screen.findByTestId('toolbar-rectangle');

    for (let i = 0; i < 12; i++) {
      fireEvent.click(screen.getByRole('button', { name: 'Zoom out' }));
    }

    await waitFor(() => expect(screen.getByTestId('elysion-zoom-reset').textContent).toBe('10%'));
  });

  it('fits an empty board back to 100%', async () => {
    render(<CanvasApp boardId="test-board" />);
    await screen.findByTestId('toolbar-rectangle');
    fireEvent.click(screen.getByRole('button', { name: 'Zoom in' }));
    await waitFor(() => expect(screen.getByTestId('elysion-zoom-reset').textContent).toBe('110%'));

    fireEvent.click(screen.getByRole('button', { name: 'Zoom to fit' }));

    await waitFor(() => expect(screen.getByTestId('elysion-zoom-reset').textContent).toBe('100%'));
  });

  it('undoes and redoes through the toolbar, the way the keyboard shortcut does', async () => {
    const onControls = vi.fn();
    const { container } = render(<CanvasApp boardId="test-board" onControls={onControls} />);
    await screen.findByTestId('toolbar-rectangle');
    await excalidrawReady(container);
    const controls = onControls.mock.calls[0][0];

    fireEvent.click(screen.getByRole('button', { name: 'Sticky note' })); // one click: a note in the current color
    expect(await controls.exportBoard('excalidraw')).not.toBeNull();

    // By test id: Excalidraw's own (CSS-hidden) Undo is in the DOM too, which jsdom does not hide.
    fireEvent.click(screen.getByTestId('elysion-undo'));
    await waitFor(async () => expect(await controls.exportBoard('excalidraw')).toBeNull());

    fireEvent.click(screen.getByTestId('elysion-redo'));
    await waitFor(async () => expect(await controls.exportBoard('excalidraw')).not.toBeNull());
  });
});

describe('the canvas menu', () => {
  const draw = (canvas: Element) => {
    const init = (x: number, y: number, buttons = 1) => ({
      clientX: x,
      clientY: y,
      pointerId: 1,
      pointerType: 'mouse',
      button: 0,
      buttons,
    });
    fireEvent.click(screen.getByRole('button', { name: 'Rectangle' }));
    fireEvent.pointerDown(canvas, init(100, 100));
    fireEvent.pointerMove(canvas, init(180, 150));
    fireEvent.pointerMove(canvas, init(260, 200));
    fireEvent.pointerUp(canvas, init(260, 200, 0));
  };

  it('opens Excalidraw’s help dialog with Help', async () => {
    const { container } = render(<CanvasApp boardId="test-board" />);
    await excalidrawReady(container);

    fireEvent.click(screen.getByRole('button', { name: 'Canvas menu' }));
    fireEvent.click(screen.getByRole('menuitem', { name: /Help/ }));

    // The dialog is a portal outside the canvas, and takes the focus.
    await waitFor(() => expect(document.querySelector('.HelpDialog__btn')).toBeTruthy(), {
      timeout: 3000,
    });
  }, 20000);

  it.each([
    [
      'an editor of a host that asks for it',
      true,
      false,
      [FIELD_ITEM, 'Help?', 'Start the introduction', 'Clear canvas…'],
    ],
    ['a viewer', true, true, ['Help?']],
    ['an editor of a host that does not ask', false, false, [FIELD_ITEM, 'Help?', 'Clear canvas…']],
  ])('lists the introduction below Help for %s', async (_who, introduction, readOnly, entries) => {
    const onIntroduction = vi.fn();
    const { container } = render(
      <CanvasApp
        boardId="test-board"
        readOnly={readOnly}
        introduction={introduction}
        onIntroduction={onIntroduction}
      />,
    );
    await excalidrawReady(container);

    fireEvent.click(screen.getByRole('button', { name: 'Canvas menu' }));
    expect(screen.getAllByRole('menuitem').map((item) => item.textContent)).toEqual(entries);

    const item = screen.queryByRole('menuitem', { name: 'Start the introduction' });
    if (item) fireEvent.click(item);
    expect(onIntroduction).toHaveBeenCalledTimes(item ? 1 : 0);
  });

  it('clears the board only after the question, as tombstones, and one undo brings it back', async () => {
    const onControls = vi.fn();
    const { container } = render(<CanvasApp boardId="test-board" onControls={onControls} />);
    await excalidrawReady(container);
    const controls = onControls.mock.calls[0][0];
    draw(container.querySelector('canvas.interactive')!);
    // An empty board exports as nothing: `null` counts as no live element.
    const live = async () => {
      const blob = (await controls.exportBoard('excalidraw')) as Blob | null;
      if (!blob) return 0;
      return (JSON.parse(await blob.text()).elements as { isDeleted?: boolean }[]).filter(
        (e) => !e.isDeleted,
      ).length;
    };
    await waitFor(async () => expect(await live()).toBe(1));

    fireEvent.click(screen.getByRole('button', { name: 'Canvas menu' }));
    fireEvent.click(screen.getByRole('menuitem', { name: /Clear canvas/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Keep it' }));
    expect(await live()).toBe(1); // declined: nothing happened

    fireEvent.click(screen.getByRole('menuitem', { name: /Clear canvas/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Clear everything' }));
    await waitFor(async () => expect(await live()).toBe(0));

    fireEvent.click(
      within(screen.getByRole('toolbar', { name: 'Canvas tools' })).getByRole('button', {
        name: 'Undo',
      }),
    );
    await waitFor(async () => expect(await live()).toBe(1));
  });

  it.each([
    ['an editor', false, [FIELD_ITEM, 'Help?', 'Clear canvas…']],
    ['a viewer', true, ['Help?']],
  ])('holds only the view for %s, Clear canvas last', async (_who, readOnly, entries) => {
    const snapshotApi = {
      list: vi.fn(async () => []),
      create: vi.fn(),
      rename: vi.fn(),
      remove: vi.fn(),
      document: vi.fn(),
      restore: vi.fn(),
      openAsNew: vi.fn(),
    };
    const { container } = render(
      <CanvasApp boardId="test-board" readOnly={readOnly} snapshotApi={snapshotApi} />,
    );
    await excalidrawReady(container);

    fireEvent.click(screen.getByRole('button', { name: 'Canvas menu' }));

    const items = screen.getAllByRole('menuitem');
    expect(items.map((item) => item.textContent)).toEqual(entries);
    expect(screen.queryByRole('menuitem', { name: /Agenda|History/ })).toBeNull();
    expect(
      items.filter((item) => item.classList.contains('elysion-menu__item--danger')),
    ).toHaveLength(readOnly ? 0 : 1);
  });

  describe('the history (#846)', () => {
    const snapshotApi = () => ({
      list: vi.fn(async () => []),
      create: vi.fn(),
      rename: vi.fn(),
      remove: vi.fn(),
      document: vi.fn(),
      restore: vi.fn(),
      openAsNew: vi.fn(),
    });

    it('opens with Alt+H and closes with its close button', async () => {
      const api = snapshotApi();
      const { container } = render(<CanvasApp boardId="test-board" snapshotApi={api} />);
      await excalidrawReady(container);

      fireEvent.keyDown(document.body, { key: 'h', code: 'KeyH', altKey: true });

      expect(await screen.findByRole('complementary', { name: 'History' })).toBeTruthy();
      expect(api.list).toHaveBeenCalled();
      fireEvent.click(screen.getByRole('button', { name: 'Close the history' }));
      expect(screen.queryByRole('complementary', { name: 'History' })).toBeNull();
    });

    it('opens and closes with Alt+H, also on a Mac where Option+H types another character', async () => {
      const { container } = render(<CanvasApp boardId="test-board" snapshotApi={snapshotApi()} />);
      await excalidrawReady(container);

      fireEvent.keyDown(document.body, { key: '˙', code: 'KeyH', altKey: true });
      expect(await screen.findByRole('complementary', { name: 'History' })).toBeTruthy();

      fireEvent.keyDown(document.body, { key: '˙', code: 'KeyH', altKey: true });
      expect(screen.queryByRole('complementary', { name: 'History' })).toBeNull();
    });

    it('opens with Alt+H while the focus is on the canvas, after drawing, where Excalidraw handles the keys first', async () => {
      const { container } = render(<CanvasApp boardId="test-board" snapshotApi={snapshotApi()} />);
      await excalidrawReady(container);

      // A shape just drawn leaves the focus on Excalidraw's container, whose own key handler stops the key from bubbling.
      fireEvent.keyDown(container.querySelector('.excalidraw') as HTMLElement, {
        key: 'h',
        code: 'KeyH',
        altKey: true,
      });

      expect(await screen.findByRole('complementary', { name: 'History' })).toBeTruthy();
    });

    it('ignores H without Alt, Alt+Ctrl+H, and a key typed into another field', async () => {
      const { container } = render(<CanvasApp boardId="test-board" snapshotApi={snapshotApi()} />);
      await excalidrawReady(container);
      const outside = document.createElement('input');
      document.body.append(outside);

      fireEvent.keyDown(document.body, { key: 'h', code: 'KeyH' });
      fireEvent.keyDown(document.body, { key: 'h', code: 'KeyH', altKey: true, ctrlKey: true });
      fireEvent.keyDown(outside, { key: 'h', code: 'KeyH', altKey: true });

      expect(screen.queryByRole('complementary', { name: 'History' })).toBeNull();
      outside.remove();
    });

    it("ignores Alt+H typed into the History panel's own name field, and during an IME composition", async () => {
      const { container } = render(<CanvasApp boardId="test-board" snapshotApi={snapshotApi()} />);
      await excalidrawReady(container);
      fireEvent.keyDown(document.body, { key: 'h', code: 'KeyH', altKey: true });
      await screen.findByRole('complementary', { name: 'History' });
      fireEvent.click(screen.getByRole('button', { name: 'Save version' }));
      const name = screen.getByLabelText('Version name (optional)');

      const typed = fireEvent.keyDown(name, { key: '˙', code: 'KeyH', altKey: true });
      fireEvent.keyDown(document.body, { key: 'h', code: 'KeyH', altKey: true, isComposing: true });

      expect(typed).toBe(true); // not prevented: the character reaches the field
      expect(screen.getByRole('complementary', { name: 'History' })).toBeTruthy();
      expect(screen.getByLabelText('Version name (optional)')).toBeTruthy();
    });

    it('ignores Alt+H typed into a text being edited on the canvas', async () => {
      const { container } = render(<CanvasApp boardId="test-board" snapshotApi={snapshotApi()} />);
      await excalidrawReady(container);
      // A click with the text tool opens Excalidraw's text editor.
      const at = { clientX: 200, clientY: 200, pointerId: 1, pointerType: 'mouse', button: 0 };
      const canvas = container.querySelector('canvas.interactive') as Element;
      fireEvent.click(screen.getByRole('button', { name: 'Text' }));
      fireEvent.pointerDown(canvas, { ...at, buttons: 1 });
      fireEvent.pointerUp(canvas, { ...at, buttons: 0 });
      await waitFor(() =>
        expect(container.querySelector('textarea.excalidraw-wysiwyg')).toBeTruthy(),
      );
      const editor = container.querySelector('textarea.excalidraw-wysiwyg') as HTMLElement;

      const typed = fireEvent.keyDown(editor, { key: '˙', code: 'KeyH', altKey: true });

      expect(typed).toBe(true);
      expect(screen.queryByRole('complementary', { name: 'History' })).toBeNull();
      fireEvent.keyDown(editor, { key: 'Escape' });
    });

    it('is unavailable without a snapshotApi: Alt+H does nothing', async () => {
      const { container } = render(<CanvasApp boardId="test-board" />);
      await excalidrawReady(container);

      fireEvent.keyDown(document.body, { key: 'h', code: 'KeyH', altKey: true });

      expect(screen.queryByRole('complementary', { name: 'History' })).toBeNull();
    });

    it('gives a viewer the list without Save version', async () => {
      const { container } = render(
        <CanvasApp boardId="test-board" readOnly snapshotApi={snapshotApi()} />,
      );
      await excalidrawReady(container);

      fireEvent.keyDown(document.body, { key: 'h', code: 'KeyH', altKey: true });

      expect(await screen.findByRole('complementary', { name: 'History' })).toBeTruthy();
      expect(screen.queryByRole('button', { name: 'Save version' })).toBeNull();
    });
  });

  describe('the agenda (#849)', () => {
    /** A template: a frame and an agenda whose first item is linked to it, with a run that a new board must not take over. */
    const template = () => {
      const [frame] = convertToExcalidrawElements([
        { type: 'frame', x: 0, y: 0, width: 400, height: 300, name: 'Warm-up', children: [] },
      ]);
      const json = JSON.parse(serializeAsJSON([frame], {}, {}, 'local')) as Record<string, unknown>;
      json['elysionAgenda'] = [
        { id: 'i1', title: 'Intro', durationMin: 5, frameId: frame.id, state: 'done', spentMs: 9 },
        { id: 'i2', title: 'Ideas', durationMin: 20, frameId: null },
      ];
      return { frameId: frame.id, file: new Blob([JSON.stringify(json)]) };
    };

    it('opens and closes with Alt+A (also as Option+A on a Mac)', async () => {
      const { container } = render(<CanvasApp boardId="test-board" />);
      await excalidrawReady(container);

      fireEvent.keyDown(document.body, { key: 'a', code: 'KeyA', altKey: true });
      expect(await screen.findByRole('complementary', { name: 'Agenda' })).toBeTruthy();
      fireEvent.click(screen.getByRole('button', { name: 'Close the agenda' }));
      expect(screen.queryByRole('complementary', { name: 'Agenda' })).toBeNull();

      fireEvent.keyDown(container.querySelector('.excalidraw') as HTMLElement, {
        key: 'å',
        code: 'KeyA',
        altKey: true,
      });
      expect(await screen.findByRole('complementary', { name: 'Agenda' })).toBeTruthy();
      // Typing into the panel's own field is typing.
      const typed = fireEvent.keyDown(screen.getByRole('textbox', { name: 'New item' }), {
        key: 'å',
        code: 'KeyA',
        altKey: true,
      });
      expect(typed).toBe(true);
      expect(screen.getByRole('complementary', { name: 'Agenda' })).toBeTruthy();
      fireEvent.keyDown(document.body, { key: 'a', code: 'KeyA', altKey: true });
      expect(screen.queryByRole('complementary', { name: 'Agenda' })).toBeNull();
    });

    it('ignores A without Alt and Ctrl+Alt+A', async () => {
      const { container } = render(<CanvasApp boardId="test-board" />);
      await excalidrawReady(container);
      fireEvent.keyDown(document.body, { key: 'a', code: 'KeyA' });
      fireEvent.keyDown(document.body, { key: 'a', code: 'KeyA', altKey: true, ctrlKey: true });
      expect(screen.queryByRole('complementary', { name: 'Agenda' })).toBeNull();
    });

    it('takes the place of the history: one panel on the right at a time', async () => {
      const snapshotApi = {
        list: vi.fn(async () => []),
        create: vi.fn(),
        rename: vi.fn(),
        remove: vi.fn(),
        document: vi.fn(),
        restore: vi.fn(),
        openAsNew: vi.fn(),
      };
      const { container } = render(<CanvasApp boardId="test-board" snapshotApi={snapshotApi} />);
      await excalidrawReady(container);
      fireEvent.keyDown(document.body, { key: 'h', code: 'KeyH', altKey: true });
      await screen.findByRole('complementary', { name: 'History' });

      fireEvent.keyDown(document.body, { key: 'a', code: 'KeyA', altKey: true });
      expect(await screen.findByRole('complementary', { name: 'Agenda' })).toBeTruthy();
      expect(screen.queryByRole('complementary', { name: 'History' })).toBeNull();
    });

    it('comes with a board made from a template, as a plan with nothing run, and its Start runs the timer', async () => {
      const onControls = vi.fn();
      const onTimerChange = vi.fn();
      const { container } = render(
        <CanvasApp boardId="test-board" onControls={onControls} onTimerChange={onTimerChange} />,
      );
      await excalidrawReady(container);
      const controls = onControls.mock.calls[0][0];
      const { file, frameId } = template();

      await act(() => controls.importFile(file));
      fireEvent.keyDown(document.body, { key: 'a', code: 'KeyA', altKey: true });
      const panel = await screen.findByRole('complementary', { name: 'Agenda' });

      expect(within(panel).getAllByRole('listitem')).toHaveLength(2);
      expect(within(panel).getByText('Frame: Warm-up')).toBeTruthy();
      expect(within(panel).queryByText('Done')).toBeNull(); // the template's run is not taken over

      fireEvent.click(within(panel).getByRole('button', { name: 'Start Intro' }));
      await waitFor(() =>
        expect(onTimerChange).toHaveBeenLastCalledWith(
          expect.objectContaining({ durationMs: 5 * 60_000 }),
        ),
      );
      expect(within(panel).getByRole('status').textContent).toBe('Now: Intro');

      fireEvent.click(within(panel).getByRole('button', { name: 'Next' }));
      await waitFor(() =>
        expect(onTimerChange).toHaveBeenLastCalledWith(
          expect.objectContaining({ durationMs: 20 * 60_000 }),
        ),
      );
      expect(within(panel).getByRole('status').textContent).toBe('Now: Ideas');

      // Saving the board as a template carries the plan again, with the frame link.
      const saved = JSON.parse(await ((await controls.exportBoard('excalidraw')) as Blob).text());
      expect(saved.elysionAgenda).toEqual([
        { id: 'i1', title: 'Intro', durationMin: 5, frameId },
        { id: 'i2', title: 'Ideas', durationMin: 20, frameId: null },
      ]);
    });

    it('writes the time spent on the corrected clock on the agenda page of the PDF', async () => {
      // svg2pdf.js asks every SVG element for its box, which jsdom does not have.
      const prototype = SVGElement.prototype as unknown as { getBBox?: () => object };
      const getBBox = prototype.getBBox;
      prototype.getBBox = () => ({ x: 0, y: 0, width: 50, height: 20 });
      onTestFinished(() => {
        if (getBBox) prototype.getBBox = getBBox;
        else delete prototype.getBBox;
      });
      const onControls = vi.fn();
      const app = (clockOffsetMs: number) => (
        <CanvasApp boardId="test-board" onControls={onControls} clockOffsetMs={clockOffsetMs} />
      );
      const { container, rerender } = render(app(60 * 60_000));
      await excalidrawReady(container);
      const controls = onControls.mock.calls[0][0];
      await act(() => controls.importFile(template().file));
      fireEvent.keyDown(document.body, { key: 'a', code: 'KeyA', altKey: true });
      const panel = await screen.findByRole('complementary', { name: 'Agenda' });
      fireEvent.click(within(panel).getByRole('button', { name: 'Start Intro' }));

      rerender(app(63 * 60_000)); // three minutes later on the server's clock
      const text = await pdfText((await controls.exportBoard('pdf', { agenda: true })) as Blob);

      expect(text).toContain('Planned 5 min, spent 3 min');
      expect(text).toContain('Total: planned 25 min, spent 3 min');
    });

    it('links the selected frame', async () => {
      const onControls = vi.fn();
      const { container } = render(<CanvasApp boardId="test-board" onControls={onControls} />);
      await excalidrawReady(container);
      const { file } = template();
      await act(() => onControls.mock.calls[0][0].importFile(file));
      fireEvent.keyDown(document.body, { key: 'a', code: 'KeyA', altKey: true });
      const panel = await screen.findByRole('complementary', { name: 'Agenda' });
      const link = within(panel).getByRole('button', { name: 'Link Ideas to the selected frame' });
      expect(link).toHaveProperty('disabled', true);

      // Ctrl+A selects everything there is: the frame.
      fireEvent.keyDown(container.querySelector('.excalidraw') as HTMLElement, {
        key: 'a',
        code: 'KeyA',
        ctrlKey: true,
        metaKey: true,
      });
      await waitFor(() => expect(link).toHaveProperty('disabled', false));
      fireEvent.click(link);
      await waitFor(() => expect(within(panel).getAllByText('Frame: Warm-up')).toHaveLength(2));
    });

    it('shows a viewer the agenda without controls', async () => {
      const { container } = render(<CanvasApp boardId="test-board" readOnly />);
      await excalidrawReady(container);
      fireEvent.keyDown(document.body, { key: 'a', code: 'KeyA', altKey: true });
      const panel = await screen.findByRole('complementary', { name: 'Agenda' });
      expect(within(panel).getByText('This board has no agenda.')).toBeTruthy();
      expect(within(panel).queryByRole('button', { name: 'Next' })).toBeNull();
    });
  });

  it('gives a viewer Help but no Clear canvas', async () => {
    const { container } = render(<CanvasApp boardId="test-board" readOnly />);
    await excalidrawReady(container);

    fireEvent.click(screen.getByRole('button', { name: 'Canvas menu' }));

    expect(screen.getByRole('menuitem', { name: /Help/ })).toBeTruthy();
    expect(screen.queryByRole('menuitem', { name: /Clear canvas/ })).toBeNull();
  });
});

describe('the grid', () => {
  const LEGACY_KEYS = ['elysion.grid.show', 'elysion.grid.snap', 'elysion.grid.size'];

  /** Draws a rectangle with the real tool between two points (jsdom has no layout: client = canvas coordinates). */
  const draw = (canvas: Element, from: [number, number], to: [number, number]) => {
    const init = (point: [number, number], buttons = 1) => ({
      clientX: point[0],
      clientY: point[1],
      pointerId: 1,
      pointerType: 'mouse',
      button: 0,
      buttons,
    });
    fireEvent.click(screen.getByRole('button', { name: 'Rectangle' }));
    fireEvent.pointerDown(canvas, init(from));
    fireEvent.pointerMove(canvas, init([(from[0] + to[0]) / 2, (from[1] + to[1]) / 2]));
    fireEvent.pointerMove(canvas, init(to));
    fireEvent.pointerUp(canvas, init(to, 0));
  };
  const open = () => fireEvent.click(screen.getByRole('button', { name: 'Canvas menu' }));

  /** The scene as exported, with the app state's grid values, and the first rectangle. */
  async function exported(controls: { exportBoard(format: string): Promise<Blob | null> }) {
    const blob = (await controls.exportBoard('excalidraw')) as Blob;
    const file = JSON.parse(await blob.text());
    return {
      grid: file.appState as { gridModeEnabled: boolean; gridSize: number },
      rectangle: file.elements.find((e: { type: string }) => e.type === 'rectangle') as {
        x: number;
        y: number;
      },
    };
  }

  async function setup(props: { readOnly?: boolean } = {}) {
    const onControls = vi.fn();
    const { container } = render(
      <CanvasApp boardId="test-board" onControls={onControls} {...props} />,
    );
    await excalidrawReady(container);
    return {
      container,
      controls: onControls.mock.calls[0][0],
      canvas: container.querySelector('canvas.interactive')!,
    };
  }

  it('offers Show grid, Snap to grid and the sizes, starting with the grid shown, snapping and 20 px (a board without settings)', async () => {
    await setup();

    open();

    expect(
      screen.getByRole('menuitemcheckbox', { name: 'Show grid' }).getAttribute('aria-checked'),
    ).toBe('true');
    expect(
      screen.getByRole('menuitemcheckbox', { name: 'Snap to grid' }).getAttribute('aria-checked'),
    ).toBe('true');
    expect(
      ['10 px', '20 px', '40 px'].map((name) =>
        screen.getByRole('menuitemradio', { name }).getAttribute('aria-checked'),
      ),
    ).toEqual(['false', 'true', 'false']);
  });

  it('shows the dots at the chosen size, keeps the settings in the document and forgets the browser ones', async () => {
    LEGACY_KEYS.forEach((key) => localStorage.setItem(key, 'true'));
    const { container, controls, canvas } = await setup();
    draw(canvas, [100, 100], [260, 200]); // an empty board exports as nothing
    const root = container.querySelector('.elysion-canvas') as HTMLElement;
    expect(root.getAttribute('data-grid')).toBe('dots');
    expect(LEGACY_KEYS.map((key) => localStorage.getItem(key))).toEqual([null, null, null]);

    open();
    fireEvent.click(screen.getByRole('menuitemradio', { name: '40 px' }));
    fireEvent.click(screen.getByRole('menuitemcheckbox', { name: 'Show grid' }));

    await waitFor(async () => expect((await exported(controls)).grid.gridSize).toBe(40));
    expect(root.getAttribute('data-grid')).toBeNull();
    expect(root.style.getPropertyValue('--grid-spacing')).toBe('40px');
    // Nothing is written to the browser any more: the settings are the board's.
    expect(LEGACY_KEYS.map((key) => localStorage.getItem(key))).toEqual([null, null, null]);
  }, 20000);

  it("toggles the dots with Excalidraw's grid shortcut, Ctrl+', and leaves snapping alone", async () => {
    const { container } = await setup();
    const root = container.querySelector('.elysion-canvas') as HTMLElement;
    const excalidraw = container.querySelector('.excalidraw') as HTMLElement;
    expect(root.getAttribute('data-grid')).toBe('dots');

    fireEvent.keyDown(excalidraw, { key: "'", ctrlKey: true });
    expect(root.getAttribute('data-grid')).toBeNull();
    fireEvent.keyDown(excalidraw, { key: "'", ctrlKey: true });
    expect(root.getAttribute('data-grid')).toBe('dots');
    open(); // snapping is its own setting: the shortcut left it on
    expect(
      screen.getByRole('menuitemcheckbox', { name: 'Snap to grid' }).getAttribute('aria-checked'),
    ).toBe('true');
  });

  it('keeps the canvas itself transparent: the board color and the dots are the background behind it', async () => {
    const { controls, canvas } = await setup();
    draw(canvas, [100, 100], [260, 200]);

    await waitFor(
      async () =>
        expect(
          JSON.parse(await ((await controls.exportBoard('excalidraw')) as Blob).text()).appState
            .viewBackgroundColor,
        ).toBe('#f4f5f7'), // what leaves the canvas carries the board's color
    );
  });

  it('snaps a new rectangle to the grid by default, and not once Snap to grid is off', async () => {
    const { controls, canvas } = await setup();

    draw(canvas, [103, 107], [258, 203]);
    await waitFor(async () => expect((await exported(controls)).rectangle.x % 20).toBe(0));

    open();
    fireEvent.click(screen.getByRole('menuitemcheckbox', { name: 'Snap to grid' }));
    fireEvent.keyDown(screen.getByRole('menu'), { key: 'Escape' });
    draw(canvas, [413, 337], [578, 453]);

    await waitFor(async () => {
      const scene = JSON.parse(await ((await controls.exportBoard('excalidraw')) as Blob).text())
        .elements as {
        type: string;
        x: number;
        y: number;
      }[];
      const second = scene.filter((e) => e.type === 'rectangle')[1];
      expect(second.x).toBe(413);
      expect(second.y).toBe(337);
    });
  }, 20000);

  it("keeps Excalidraw's object snapping in step with Snap to objects (on by default)", async () => {
    // jsdom cannot show the guides (the browser test does); what is checked is the state Excalidraw snaps by (`window.h` is its
    // debug handle in a test environment).
    const state = () =>
      (window as unknown as { h: { state: { objectsSnapModeEnabled: boolean } } }).h.state
        .objectsSnapModeEnabled;
    await setup();
    // The effect that puts the setting into Excalidraw's state runs a moment after the first render, longer on a loaded machine.
    await waitFor(() => expect(state()).toBe(true));
    open();
    expect(
      screen
        .getByRole('menuitemcheckbox', { name: 'Snap to objects' })
        .getAttribute('aria-checked'),
    ).toBe('true');

    fireEvent.click(screen.getByRole('menuitemcheckbox', { name: 'Snap to objects' }));
    await waitFor(() => expect(state()).toBe(false));
    fireEvent.click(screen.getByRole('menuitemcheckbox', { name: 'Snap to objects' }));
    await waitFor(() => expect(state()).toBe(true));
  });

  it('turns object snapping off on a viewer canvas', async () => {
    const state = () =>
      (window as unknown as { h: { state: { objectsSnapModeEnabled: boolean } } }).h.state
        .objectsSnapModeEnabled;
    await setup({ readOnly: true });

    await waitFor(() => expect(state()).toBe(false));
  });

  it('shows a viewer the grid and its menu items, disabled: the grid is the editors', async () => {
    await setup({ readOnly: true });

    open();

    for (const name of ['Show grid', 'Snap to grid', 'Snap to objects']) {
      const item = screen.getByRole('menuitemcheckbox', { name });
      expect(item.getAttribute('aria-disabled')).toBe('true');
    }
    expect(screen.getByRole('menuitemradio', { name: '20 px' }).getAttribute('aria-disabled')).toBe(
      'true',
    );
    expect(screen.getByText('Grid size (set by the editors)')).toBeTruthy();
    fireEvent.click(screen.getByRole('menuitemcheckbox', { name: 'Show grid' }));
    expect(
      screen.getByRole('menuitemcheckbox', { name: 'Show grid' }).getAttribute('aria-checked'),
    ).toBe('true'); // a click changes nothing
  });
});

describe('sticky notes made with one click', () => {
  beforeEach(() => localStorage.clear());

  /** The notes of the board: the rectangles that carry a bound text, with their colors. */
  async function notes(controls: { exportBoard(format: string): Promise<Blob | null> }) {
    const blob = await controls.exportBoard('excalidraw');
    if (!blob) return [];
    const elements = JSON.parse(await blob.text()).elements as {
      type: string;
      backgroundColor: string;
      boundElements: { type: string }[] | null;
    }[];
    return elements
      .filter((e) => e.type === 'rectangle' && e.boundElements?.some((b) => b.type === 'text'))
      .map((e) => e.backgroundColor);
  }

  async function setup() {
    const onControls = vi.fn();
    const { container } = render(<CanvasApp boardId="test-board" onControls={onControls} />);
    await excalidrawReady(container);
    return { container, controls: onControls.mock.calls[0][0] };
  }

  it('makes a yellow note with the first click, a note in the chosen color after choosing, and then that color again', async () => {
    const { controls } = await setup();
    const sticky = () => fireEvent.click(screen.getByRole('button', { name: 'Sticky note' }));

    sticky();
    await waitFor(async () =>
      expect(await notes(controls)).toEqual([paperColor(STICKY_COLORS[0])]),
    );

    fireEvent.click(screen.getByRole('button', { name: 'Sticky note color' }));
    fireEvent.click(screen.getByRole('menuitemradio', { name: 'Teal sticky note' }));
    sticky();

    await waitFor(async () =>
      expect(await notes(controls)).toEqual([
        paperColor(STICKY_COLORS[0]),
        paperColor(STICKY_COLORS[6]),
        paperColor(STICKY_COLORS[6]),
      ]),
    );
    expect(localStorage.getItem('elysion.sticky.color')).toBe('Teal');
  }, 20000);

  it('shows the colors as note icons with the current one checked, and starts with the stored color after a reload', async () => {
    localStorage.setItem('elysion.sticky.color', 'Pink');
    await setup();

    fireEvent.click(screen.getByRole('button', { name: 'Sticky note color' }));

    const items = screen.getAllByRole('menuitemradio');
    expect(items).toHaveLength(STICKY_COLORS.length);
    expect(items.every((item) => item.querySelector('svg path'))).toBe(true); // a note icon, not a plain circle
    expect(
      items
        .find((item) => item.getAttribute('aria-checked') === 'true')
        ?.getAttribute('aria-label'),
    ).toBe('Pink sticky note');
  });

  it('makes a note with the key N, in the current color, and not while typing in a field', async () => {
    const { controls } = await setup();
    const input = document.createElement('input');
    document.body.appendChild(input);

    fireEvent.keyDown(input, { key: 'n' });
    fireEvent.keyDown(window, { key: 'n', ctrlKey: true });
    expect(await notes(controls)).toEqual([]);

    fireEvent.keyDown(window, { key: 'n' });
    await waitFor(async () => expect(await notes(controls)).toHaveLength(1));
    input.remove();
  });

  it('has no sticky button for a viewer, and N makes nothing there', async () => {
    const onControls = vi.fn();
    const { container } = render(
      <CanvasApp boardId="test-board" onControls={onControls} readOnly />,
    );
    await excalidrawReady(container);

    fireEvent.keyDown(window, { key: 'n' });

    expect(screen.queryByRole('button', { name: 'Sticky note' })).toBeNull();
    expect(await notes(onControls.mock.calls[0][0])).toEqual([]);
  });
});

describe('the lock of an open voting (#1306)', () => {
  type Point = [number, number];
  const REASON = 'The voting “Pick” is open. The board can be changed again when it ends.';
  const pointer = ([clientX, clientY]: Point, buttons = 1) => ({
    clientX,
    clientY,
    pointerId: 1,
    pointerType: 'mouse',
    button: 0,
    buttons,
  });
  const drag = (canvas: Element, from: Point, to: Point) => {
    fireEvent.pointerDown(canvas, pointer(from));
    fireEvent.pointerMove(canvas, pointer([(from[0] + to[0]) / 2, (from[1] + to[1]) / 2]));
    fireEvent.pointerMove(canvas, pointer(to));
    fireEvent.pointerUp(canvas, pointer(to, 0));
  };
  /** A drag that leaves the view where it was: while the board is locked a drag pans. */
  const dragOnBoard = (canvas: Element, from: Point, to: Point) => {
    const pans = canvas.closest('.excalidraw--view-mode') !== null;
    drag(canvas, from, to);
    if (pans) drag(canvas, to, from);
  };
  interface Element_ {
    id: string;
    type: string;
    x: number;
    y: number;
    width: number;
    text?: string;
  }

  /** A synced board with two rectangles, (100,100)-(260,200) and (400,100)-(560,200), the second one selected. */
  async function setup(server = fakeVotingApi()) {
    const yjs = await startTestYjsServer();
    onTestFinished(() => yjs.close());
    const onControls = vi.fn();
    const onNotice = vi.fn();
    const onSynced = vi.fn();
    const onSelectionCount = vi.fn();
    const app = (readOnly = false) => (
      <CanvasApp
        boardId="lock-board"
        yjsServerUrl={yjs.url}
        userId="kc-1"
        votingApi={server.api}
        onControls={onControls}
        onNotice={onNotice}
        onSynced={onSynced}
        onSelectionCount={onSelectionCount}
        readOnly={readOnly}
        introduction
        imagesEnabled
      />
    );
    const { container, unmount, rerender } = render(app());
    onTestFinished(unmount);
    await excalidrawReady(container);
    await waitFor(() => expect(onSynced).toHaveBeenCalled());
    const controls = onControls.mock.calls[0][0];
    const canvas = container.querySelector('canvas.interactive')!;
    const excalidraw = container.querySelector<HTMLElement>('.excalidraw')!;
    /** What the board holds, as the others get it. */
    const board = () =>
      [...yjs.docOf('lock-board').getMap('elements').values()]
        .map((element) => element as Element_ & { isDeleted: boolean })
        .filter((element) => !element.isDeleted);
    const key = (init: KeyboardEventInit) => fireEvent.keyDown(excalidraw, init);
    for (const x of [100, 400]) {
      fireEvent.click(screen.getByTestId('elysion-tool-rectangle'));
      drag(canvas, [x, 100], [x + 160, 200]);
    }
    await waitFor(() => expect(board()).toHaveLength(2));
    const start = async () => {
      await act(() => controls.startVoting({ name: 'Pick', votesPerPerson: 3 }));
      await waitFor(() => expect(container.querySelector('.excalidraw--view-mode')).toBeTruthy());
    };
    const end = async () => {
      await act(() => controls.endVoting());
      await waitFor(() => expect(container.querySelector('.excalidraw--view-mode')).toBeNull());
    };
    const scene = (id: string) =>
      new Blob([
        JSON.stringify({
          type: 'excalidraw',
          elements: createStickyNote(STICKY_COLORS[0], { x: 0, y: 0 }, id),
        }),
      ]);
    const selected = () => onSelectionCount.mock.lastCall?.[0] as number | undefined;
    return {
      yjs,
      server,
      container,
      controls,
      canvas,
      excalidraw,
      board,
      key,
      start,
      end,
      scene,
      selected,
      /** What the host was told last: how many elements are selected, and how many of them can take votes. */
      told: () => onSelectionCount.mock.lastCall,
      onNotice,
      rerender: (readOnly: boolean) => rerender(app(readOnly)),
    };
  }

  /** Long enough for a change to have reached the server of the test. */
  const settle = () => act(() => new Promise((resolve) => setTimeout(resolve, 200)));

  /** The ways to change the board without a file: each does it on an unlocked board with the second rectangle selected. */
  const WAYS: [string, (canvas: Awaited<ReturnType<typeof setup>>) => void][] = [
    ['resizing', ({ canvas }) => dragOnBoard(canvas, [480, 100], [480, 60])],
    [
      'moving',
      ({ canvas, key }) => {
        key({ key: 'a', code: 'KeyA', ctrlKey: true, metaKey: true });
        dragOnBoard(canvas, [330, 150], [370, 190]); // between the two, in the box of the selection
      },
    ],
    ['Delete', ({ key }) => key({ key: 'Delete', code: 'Delete' })],
    ['Ctrl+D', ({ key }) => key({ key: 'd', code: 'KeyD', ctrlKey: true, metaKey: true })],
    // More than once: a change of the selection is a step of its own.
    [
      'Ctrl+Z',
      ({ key }) => {
        for (let step = 0; step < 4; step++)
          key({ key: 'z', code: 'KeyZ', ctrlKey: true, metaKey: true });
      },
    ],
    [
      'the Undo button',
      () => {
        for (let step = 0; step < 4; step++) fireEvent.click(screen.getByTestId('elysion-undo'));
      },
    ],
    ['N', () => fireEvent.keyDown(document.body, { key: 'n', code: 'KeyN' })],
    ['the note button', () => fireEvent.click(screen.getByTestId('elysion-tool-sticky'))],
    [
      'drawing',
      ({ canvas, key }) => {
        key({ key: 'r', code: 'KeyR' });
        dragOnBoard(canvas, [100, 300], [200, 400]);
      },
    ],
    [
      'Clear canvas',
      () => {
        fireEvent.click(screen.getByRole('button', { name: 'Canvas menu' }));
        fireEvent.click(screen.getByRole('menuitem', { name: /Clear canvas/ }));
        const sure = screen.queryByRole('button', { name: 'Clear everything' });
        if (sure) fireEvent.click(sure);
      },
    ],
  ];

  it.each(WAYS)('%s changes nothing during a voting, and works after it', async (_way, change) => {
    const canvas = await setup();
    const before = canvas.board();
    await canvas.start();

    change(canvas);
    await settle();
    expect(canvas.board()).toEqual(before);

    await canvas.end();
    fireEvent.click(screen.getByTestId('elysion-tool-selection'));
    drag(canvas.canvas, [480, 100], [480, 100]); // a click on the edge selects the second rectangle
    await waitFor(() => expect(canvas.selected()).toBe(1));
    const menu = screen.getByRole('button', { name: 'Canvas menu' });
    if (menu.getAttribute('aria-expanded') === 'true') fireEvent.click(menu);
    change(canvas);
    await waitFor(() => expect(canvas.board()).not.toEqual(before));
  });

  it('disables Start the introduction while a voting is open', async () => {
    const { start, end } = await setup();
    const disabled = () => {
      const menu = screen.getByRole('button', { name: 'Canvas menu' });
      fireEvent.click(menu);
      const item = screen.getByRole('menuitem', { name: 'Start the introduction' });
      const value = item.getAttribute('aria-disabled');
      fireEvent.click(menu);
      return value;
    };
    await start();
    expect(disabled()).toBe('true');
    await end();
    expect(disabled()).toBeNull();
  });

  it('connects nothing with C, which opens the comments, and connects after the voting', async () => {
    const { board, key, start, end, selected } = await setup();
    key({ key: 'a', code: 'KeyA', ctrlKey: true, metaKey: true });
    await waitFor(() => expect(selected()).toBe(2));
    await screen.findByTestId('elysion-connect');
    await start();
    await waitFor(() => expect(selected()).toBe(0));
    expect(screen.queryByTestId('elysion-connect')).toBeNull();

    fireEvent.keyDown(document.body, { key: 'c', code: 'KeyC' });
    expect(await screen.findByRole('complementary', { name: 'Comments' })).toBeTruthy();
    await settle();
    expect(board()).toHaveLength(2);

    await end();
    key({ key: 'a', code: 'KeyA', ctrlKey: true, metaKey: true });
    await waitFor(() => expect(selected()).toBe(2));
    fireEvent.keyDown(document.body, { key: 'c', code: 'KeyC' });
    await waitFor(() => expect(board()).toHaveLength(3));
  });

  it('refuses an import, a template, a CSV and a PDF with the name of the voting, and takes them after it', async () => {
    const { controls, board, start, end, scene } = await setup();
    const csv = new Blob(['text\nIdea']);
    await start();

    await expect(controls.importFile(scene('import'))).rejects.toThrow(REASON);
    await expect(controls.insertFile(scene('template'))).rejects.toThrow(REASON);
    await expect(controls.importCsv(csv)).rejects.toThrow(REASON);
    await expect(controls.importPdf(new Blob(['%PDF']))).rejects.toThrow(REASON);
    expect(board()).toHaveLength(2);

    await end();
    await act(() => controls.insertFile(scene('template')));
    await waitFor(() => expect(board()).toHaveLength(4));
  });

  it('refuses a template whose file was still being read when the voting started', async () => {
    const { controls, board, start, scene } = await setup();
    const file = scene('late');
    let read: (value: string) => void = () => {};
    const text = await file.text();
    const slow = new Promise<string>((resolve) => (read = resolve));
    Object.defineProperty(file, 'text', { value: () => slow });
    const buffer = new TextEncoder().encode(text).buffer;
    Object.defineProperty(file, 'arrayBuffer', { value: () => slow.then(() => buffer) });
    const inserted = controls.insertFile(file) as Promise<number>;
    const outcome = inserted.then(
      () => 'inserted',
      (error: Error) => error.message,
    );
    await start();
    read(text);

    expect(await outcome).toBe(REASON);
    expect(board()).toHaveLength(2);
  });

  it('takes a dropped and a pasted file away from Excalidraw and says why', async () => {
    const { canvas, board, start, onNotice } = await setup();
    await start();
    const file = new File(['x'], 'photo.png', { type: 'image/png' });
    const files = { files: [file], types: ['Files'], items: [], getData: () => '' };

    // `false`: the default (the browser opening the file) was prevented.
    expect(fireEvent.drop(canvas, { dataTransfer: files })).toBe(false);
    expect(fireEvent.paste(document.body, { clipboardData: files })).toBe(false);

    expect(onNotice.mock.calls).toEqual([[REASON], [REASON]]);
    await settle();
    expect(board()).toHaveLength(2);
  });

  it('closes the dialog of a PDF that was being imported, and says why', async () => {
    const { controls, start, onNotice } = await setup();
    let imported: Promise<number> | undefined;
    act(() => {
      imported = controls.importPdf(new Blob(['%PDF']));
    });

    await start();

    expect(await imported).toBe(0);
    expect(onNotice).toHaveBeenCalledWith(REASON);
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('closes the context menu, whose Paste would still add elements', async () => {
    const { container, canvas, start } = await setup();
    // jsdom has neither; Excalidraw asks for the element below the pointer before it opens the menu.
    const elementFromPoint = Object.getOwnPropertyDescriptor(document, 'elementFromPoint');
    Object.defineProperty(document, 'elementFromPoint', {
      configurable: true,
      value: () => canvas,
    });
    onTestFinished(() => {
      if (elementFromPoint) Object.defineProperty(document, 'elementFromPoint', elementFromPoint);
      else Reflect.deleteProperty(document, 'elementFromPoint');
    });
    fireEvent.contextMenu(canvas, { clientX: 300, clientY: 400, button: 2 });
    await waitFor(() =>
      expect(container.querySelector('.context-menu [data-testid="paste"]')).toBeTruthy(),
    );

    await start();

    await waitFor(() => expect(container.querySelector('.context-menu')).toBeNull());
  });

  it('closes the library, whose items a click would add, and does not open it', async () => {
    const { container, controls, start, onNotice } = await setup();
    act(() => {
      controls.toggleLibrary();
    });
    await waitFor(() => expect(container.querySelector('.layer-ui__library')).toBeTruthy());

    await start();
    await waitFor(() => expect(container.querySelector('.layer-ui__library')).toBeNull());

    act(() => {
      controls.toggleLibrary();
    });
    expect(onNotice).toHaveBeenCalledWith(REASON);
    expect(container.querySelector('.layer-ui__library')).toBeNull();
  });

  it('clears the selection with its bar and points, and a click that votes selects nothing', async () => {
    const { container, canvas, board, start, selected, server } = await setup();
    fireEvent.click(screen.getByTestId('elysion-tool-sticky'));
    await screen.findByRole('toolbar', { name: 'Note options' });
    await waitFor(() => expect(container.querySelector('[data-connection-point]')).not.toBeNull());

    await start();
    await waitFor(() => expect(selected()).toBe(0));
    expect(screen.queryByRole('toolbar', { name: 'Note options' })).toBeNull();
    expect(container.querySelector('[data-connection-point]')).toBeNull();

    // The note was selected, so the voting is about it.
    const note = board().find((element) => element.id === server.sessions[0].elementIds?.[0])!;
    const at: Point = [note.x + 20, note.y + 20];
    drag(canvas, at, at);
    await waitFor(() => expect(server.sessions[0].votes).toEqual([note.id]));
    expect(selected()).toBe(0);
  });

  it('keeps a text as it was typed when the voting starts, and ends the editing', async () => {
    const { container, board, key, start } = await setup();
    key({ key: 'Enter', code: 'Enter' });
    const editor = await waitFor(() => {
      const found = container.querySelector<HTMLTextAreaElement>('textarea.excalidraw-wysiwyg');
      expect(found).toBeTruthy();
      return found!;
    });
    fireEvent.input(editor, { target: { value: 'Half a sent' } });

    await start();

    expect(container.querySelector('textarea.excalidraw-wysiwyg')).toBeNull();
    await waitFor(() =>
      expect(board().flatMap((element) => element.text ?? [])).toEqual(['Half a sent']),
    );
  });

  it('ends a shape that is being drawn where it is', async () => {
    const { canvas, board, start } = await setup();
    const width = () => board()[2]?.width;
    fireEvent.click(screen.getByTestId('elysion-tool-rectangle'));
    fireEvent.pointerDown(canvas, pointer([100, 300]));
    fireEvent.pointerMove(canvas, pointer([150, 350]));
    fireEvent.pointerMove(canvas, pointer([200, 400]));
    await waitFor(() => expect(width()).toBeGreaterThan(0));
    await start();
    await settle();
    const held = width();

    fireEvent.pointerMove(canvas, pointer([500, 500]));
    fireEvent.pointerUp(canvas, pointer([500, 500], 0));
    await settle();

    expect(held).toBeGreaterThan(0);
    expect(width()).toBe(held);
  });

  it('ends a line with several points where it is', async () => {
    const { canvas, board, start } = await setup();
    const line = () => board().find((element) => element.type === 'line')?.width;
    fireEvent.click(screen.getByTestId('elysion-tool-line'));
    for (const point of [
      [100, 300],
      [200, 300],
    ] as Point[]) {
      fireEvent.pointerDown(canvas, pointer(point));
      fireEvent.pointerUp(canvas, pointer(point, 0));
      fireEvent.pointerMove(canvas, pointer([point[0] + 50, 320], 0));
    }
    await start();
    await settle();
    const held = line();
    expect(held).toBeGreaterThan(0);

    fireEvent.pointerMove(canvas, pointer([600, 400], 0));
    await settle();

    expect(line()).toBe(held);
  });

  it('leaves the timer, the agenda, presenting and the voting to an editor', async () => {
    const { controls, start, server } = await setup();
    await start();

    await act(() => controls.startTimer(60_000));
    await act(() => controls.startPresenting());
    await act(() => controls.stopPresenting());
    fireEvent.keyDown(document.body, { key: 'a', code: 'KeyA', altKey: true });
    const panel = await screen.findByRole('complementary', { name: 'Agenda' });
    expect(within(panel).getAllByRole('textbox').length).toBeGreaterThan(0); // the field for a new item
    await act(() => controls.endVoting());
    await act(() => controls.clearVotingResults());

    expect(server.sessions).toEqual([]);
  });

  it('follows the server: there for somebody who joins during the voting, gone when it ended while the connection was lost', async () => {
    const server = fakeVotingApi();
    const canvas = await setup(server);
    // Somebody else starts it: this canvas learns it with the next connection, as somebody who joins or reloads does.
    await server.api.start({ name: 'Pick', votesPerPerson: 3 });
    canvas.yjs.dropConnections();
    await waitFor(() =>
      expect(canvas.container.querySelector('.excalidraw--view-mode')).toBeTruthy(),
    );

    await server.api.close(server.sessions[0].id);
    canvas.yjs.dropConnections();
    await waitFor(() =>
      expect(canvas.container.querySelector('.excalidraw--view-mode')).toBeNull(),
    );
    expect(screen.getByTestId('elysion-tool-rectangle').getAttribute('aria-disabled')).toBeNull();
  });

  describe('limited to the selected elements (#1309)', () => {
    const framesOf = (canvas: Awaited<ReturnType<typeof setup>>) =>
      [...canvas.container.querySelectorAll<HTMLElement>('[data-voting-frame]')].map(
        (frame) => frame.dataset['votingFrame'],
      );
    /** The ids of the left and the right rectangle; the right one is selected. */
    const idsOf = (canvas: Awaited<ReturnType<typeof setup>>) =>
      canvas
        .board()
        .sort((one, other) => one.x - other.x)
        .map((element) => element.id);

    it('starts on the selected element, frames it, and takes votes for it only', async () => {
      const canvas = await setup();
      const [left, right] = idsOf(canvas);
      const vote = vi.spyOn(canvas.server.api, 'vote');

      await canvas.start();

      expect(canvas.server.sessions[0].elementIds).toEqual([right]);
      await waitFor(() => expect(framesOf(canvas)).toEqual([right]));
      expect(canvas.selected()).toBe(0); // the lock cleared the selection, the frames stay
      expect(canvas.container.querySelector('.elysion-vote-hint')?.textContent).toContain(
        'click a framed element to vote',
      );

      drag(canvas.canvas, [180, 150], [180, 150]); // the left one, which is not framed
      drag(canvas.canvas, [480, 150], [480, 150]);
      await waitFor(() => expect(vote).toHaveBeenCalled());
      expect(vote.mock.calls.map(([, elementId]) => elementId)).toEqual([right]);
      expect(left).not.toBe(right);
    });

    it('tells the host how many of the selected elements can take votes', async () => {
      const canvas = await setup();
      await waitFor(() => expect(canvas.told()).toEqual([1, 1]));

      fireEvent.click(screen.getByTestId('elysion-tool-arrow'));
      drag(canvas.canvas, [100, 400], [300, 500]);
      await waitFor(() => expect(canvas.board()).toHaveLength(3));
      await waitFor(() => expect(canvas.told()).toEqual([1, 0])); // the arrow

      canvas.key({ key: 'a', code: 'KeyA', ctrlKey: true, metaKey: true });
      await waitFor(() => expect(canvas.told()).toEqual([3, 2]));
    });

    it('is about everything, without frames, when nothing is selected', async () => {
      const canvas = await setup();
      drag(canvas.canvas, [700, 500], [700, 500]); // a click on the empty board
      await waitFor(() => expect(canvas.selected()).toBe(0));

      await canvas.start();

      expect(canvas.server.sessions[0].elementIds).toBeUndefined();
      expect(framesOf(canvas)).toEqual([]);
      expect(canvas.container.querySelector('.elysion-vote-hint')?.textContent).toContain(
        'click an element to vote',
      );
    });

    it('takes the frames away when the voting ends, and never has them on the board or in an export', async () => {
      const canvas = await setup();
      await canvas.start();
      await waitFor(() => expect(framesOf(canvas)).toHaveLength(1));
      await settle();

      expect(canvas.board()).toHaveLength(2);
      const svg = await ((await canvas.controls.exportBoard('svg')) as Blob).text();
      expect(svg).not.toContain('voting-frame');
      const file = await ((await canvas.controls.exportBoard('excalidraw')) as Blob).text();
      expect(JSON.parse(file).elements).toHaveLength(2);

      await canvas.end();
      expect(framesOf(canvas)).toEqual([]);
    });

    it('shows the frames to a viewer and to somebody who joins during the voting, not for an element that is gone', async () => {
      const server = fakeVotingApi();
      const canvas = await setup(server);
      const [left, right] = idsOf(canvas);
      canvas.rerender(true);
      await server.api.start({ votesPerPerson: 3, elementIds: [left, right, 'gone'] });
      canvas.yjs.dropConnections(); // learns it with the next connection, as somebody who joins does

      await waitFor(() => expect(new Set(framesOf(canvas))).toEqual(new Set([left, right])));
    });
  });

  it('shows a viewer the same canvas with and without a voting', async () => {
    const { rerender, start } = await setup();
    await start();
    rerender(true);

    const toolbar = screen.getByRole('toolbar', { name: 'Canvas tools' });
    expect(within(toolbar).queryByTestId('elysion-tool-rectangle')).toBeNull();
    expect(toolbar.querySelector('[aria-disabled]')).toBeNull();
  });
});

describe('what the person did (onUserAction)', () => {
  beforeEach(() => localStorage.clear());

  /** Longer than an action takes to be over: 1 s for a key whose release is not seen. */
  const settled = () => act(() => new Promise((resolve) => setTimeout(resolve, 1200)));

  async function setup() {
    const server = await startTestYjsServer();
    onTestFinished(() => server.close());
    const shared = server.docOf('test-board').getMap<object>('elements');
    // Two notes of somebody else, far from the middle of the view, where a new one goes.
    const notes = [
      ...createStickyNote(STICKY_COLORS[0], { x: 300, y: 300 }, 'One'),
      ...createStickyNote(STICKY_COLORS[0], { x: 700, y: 300 }, 'Two'),
    ];
    for (const element of notes) shared.set(element.id, { ...element });
    const onUserAction = vi.fn();
    const onControls = vi.fn();
    const onSynced = vi.fn();
    const { container, unmount } = render(
      <CanvasApp
        boardId="test-board"
        yjsServerUrl={server.url}
        onSynced={onSynced}
        onControls={onControls}
        onUserAction={onUserAction}
      />,
    );
    onTestFinished(unmount);
    await excalidrawReady(container);
    await waitFor(() => expect(onSynced).toHaveBeenCalled());
    const canvas = container.querySelector('canvas.interactive') as HTMLElement;
    const pointer = (x: number, y: number, buttons = 1) => ({
      clientX: x,
      clientY: y,
      pointerId: 1,
      pointerType: 'mouse',
      button: 0,
      buttons,
    });
    const key = (init: KeyboardEventInit) => {
      const target = container.querySelector('.excalidraw') as HTMLElement;
      fireEvent.keyDown(target, init);
      fireEvent.keyUp(target, init);
    };
    return {
      container,
      shared,
      notes,
      controls: onControls.mock.calls[0][0] as CanvasControls,
      canvas,
      pointer,
      key,
      kinds: () => onUserAction.mock.calls.map(([kind]) => kind as string),
    };
  }

  it('sends nothing for the first sync, for other people, and for an import', async () => {
    const { kinds, shared, notes, controls, canvas, pointer } = await setup();
    await settled();
    // Somebody else adds, moves and connects while this person holds the pointer down.
    fireEvent.pointerDown(canvas, pointer(20, 20));
    const [first, , second] = notes;
    const moved = { ...first, x: first.x + 40, version: first.version + 5 };
    const { arrow, updated } = createConnector([moved, second], first.id, second.id);
    act(() => {
      for (const element of [
        ...createStickyNote(STICKY_COLORS[1], { x: 0, y: 900 }),
        ...updated,
        arrow,
      ])
        shared.set(element.id, { ...element });
    });
    await waitFor(async () => {
      const file = (await controls.exportBoard('excalidraw')) as Blob;
      expect(JSON.parse(await file.text()).elements).toHaveLength(7);
    });
    fireEvent.pointerUp(canvas, pointer(20, 20, 0));
    await settled();

    fireEvent.keyDown(document.body, { key: 'Enter', code: 'Enter' }); // the button of the shell that imports
    const file = new Blob([
      serializeAsJSON(createStickyNote(STICKY_COLORS[0], { x: 0, y: 0 }), {}, {}, 'local'),
    ]);
    await act(() => controls.insertFile(file));
    await act(() => controls.importFile(file));
    await settled();

    expect(kinds()).toEqual([]);
  }, 20000);

  it('sends note-added for the button and the key, and nothing for undo and redo', async () => {
    const { kinds, key } = await setup();

    fireEvent.click(screen.getByRole('button', { name: 'Sticky note' }));
    await waitFor(() => expect(kinds()).toEqual(['note-added']));
    key({ key: 'n', code: 'KeyN' });
    await waitFor(() => expect(kinds()).toEqual(['note-added', 'note-added']));

    key({ key: 'z', code: 'KeyZ', ctrlKey: true });
    // Ours and Excalidraw's own, which its compact layout has.
    for (const name of ['Undo', 'Redo']) {
      const buttons = screen.getAllByRole('button', { name });
      expect(buttons).toHaveLength(2);
      for (const button of buttons) fireEvent.click(button);
    }
    await settled();
    expect(kinds()).toHaveLength(2);
  }, 20000);

  it('sends element-moved once for a drag, when it is over', async () => {
    const { kinds, canvas, pointer } = await setup();
    // A note in the middle of the view, which is the corner of the window: jsdom has no layout.
    fireEvent.click(screen.getByRole('button', { name: 'Sticky note' }));
    await waitFor(() => expect(kinds()).toEqual(['note-added']));
    const from = { x: 3, y: 3 };

    fireEvent.pointerDown(canvas, pointer(from.x, from.y));
    for (let step = 1; step <= 10; step++)
      fireEvent.pointerMove(canvas, pointer(from.x + step * 10, from.y + step * 5));
    await settled();
    expect(kinds()).toEqual(['note-added']);

    fireEvent.pointerUp(canvas, pointer(from.x + 100, from.y + 50, 0));
    await waitFor(() => expect(kinds()).toEqual(['note-added', 'element-moved']));
    await settled();
    expect(kinds()).toEqual(['note-added', 'element-moved']);
  }, 20000);

  it('sends connected for the key C with two elements selected', async () => {
    const { kinds, key } = await setup();
    key({ key: 'a', code: 'KeyA', ctrlKey: true });
    await screen.findByTestId('elysion-connect');

    key({ key: 'c', code: 'KeyC' });

    await waitFor(() => expect(kinds()).toEqual(['connected']));
  }, 20000);

  it('sends view-moved once for a turn of the wheel and for a zoom button, not for a scroll by the host', async () => {
    const { kinds, canvas, controls, notes } = await setup();
    for (let step = 0; step < 5; step++) fireEvent.wheel(canvas, { deltaY: 30 });
    await waitFor(() => expect(kinds()).toEqual(['view-moved']));

    fireEvent.click(screen.getByRole('button', { name: 'Zoom in' }));
    await waitFor(() => expect(kinds()).toEqual(['view-moved', 'view-moved']));

    fireEvent.keyDown(document.body, { key: 'Enter', code: 'Enter' }); // a result in the shell's panel
    await act(() => controls.scrollToElement(notes[0].id));
    await settled();
    expect(kinds()).toHaveLength(2);
  }, 20000);

  it('sends text-edited when the changed text of a note is finished, not for one left as it was', async () => {
    const { kinds, key, container } = await setup();
    fireEvent.click(screen.getByRole('button', { name: 'Sticky note' }));
    await waitFor(() => expect(kinds()).toEqual(['note-added']));
    const edit = async (text?: string) => {
      key({ key: 'Enter', code: 'Enter' });
      const editor = await waitFor(() => {
        const found = container.querySelector<HTMLTextAreaElement>('textarea.excalidraw-wysiwyg');
        expect(found).toBeTruthy();
        return found as HTMLTextAreaElement;
      });
      if (text) fireEvent.input(editor, { target: { value: text } });
      await settled();
      expect(kinds()).toEqual(['note-added']);
      fireEvent.keyDown(editor, { key: 'Escape', code: 'Escape' });
    };

    await edit();
    await settled();
    await edit('Pairing');
    await waitFor(() => expect(kinds()).toEqual(['note-added', 'text-edited']));
  }, 20000);
});
