import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import axe from 'axe-core';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import type { DemoCanvas } from './canvas';
import { DemoHeader, DOCS_URL, formatTime, REPOSITORY_URL } from './DemoHeader';
import { SAMPLES } from './samples';

const done = () => vi.fn(() => Promise.resolve());

function fakeCanvas() {
  return Object.assign(new EventTarget(), {
    startTimer: done(),
    pauseTimer: done(),
    resumeTimer: done(),
    extendTimer: done(),
    stopTimer: done(),
    startVoting: done(),
    endVoting: done(),
    clearVotingResults: done(),
    scrollToElement: done(),
    exportBoard: vi.fn(() => Promise.resolve<Blob | null>(new Blob(['x']))),
    exportThumbnail: vi.fn(() => Promise.resolve<Blob | null>(null)),
    importFile: vi.fn(() => Promise.resolve(1)),
  }) satisfies DemoCanvas;
}

function setup(theme: 'light' | 'dark' = 'light', locale: 'en' | 'de' = 'en') {
  const canvas = fakeCanvas();
  const props = { onLocale: vi.fn(), onTheme: vi.fn(), onReset: vi.fn() };
  const view = render(<DemoHeader canvas={canvas} locale={locale} theme={theme} {...props} />);
  const emit = (name: string, detail: unknown) =>
    act(() => void canvas.dispatchEvent(new CustomEvent(name, { detail })));
  return { canvas, emit, view, ...props };
}

const click = (name: string | RegExp) => fireEvent.click(screen.getByRole('button', { name }));

beforeAll(() => {
  // jsdom has no modal dialogs.
  HTMLDialogElement.prototype.showModal = function () {
    this.open = true;
  };
  HTMLDialogElement.prototype.close = function () {
    this.open = false;
  };
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('DemoHeader', () => {
  it('starts, pauses, extends and stops the timer', () => {
    const { canvas, emit } = setup();
    click('Timer');
    fireEvent.change(screen.getByLabelText('Minutes'), { target: { value: '2' } });
    click('Start');
    expect(canvas.startTimer).toHaveBeenCalledWith(120_000);

    const state = {
      durationMs: 120_000,
      startedAt: Date.now(),
      pausedAt: null,
      remainingAtPauseMs: null,
      startedBy: { id: 'a', name: 'A' },
    };
    emit('timer', { state });
    expect(screen.getByRole('timer').textContent).toBe('2:00');
    click('Pause');
    click('Add 1 minute');
    click('Stop');
    expect(canvas.pauseTimer).toHaveBeenCalled();
    expect(canvas.extendTimer).toHaveBeenCalledWith(60_000);
    expect(canvas.stopTimer).toHaveBeenCalled();

    emit('timer', { state: { ...state, pausedAt: Date.now(), remainingAtPauseMs: 5000 } });
    click('Resume');
    expect(canvas.resumeTimer).toHaveBeenCalled();
    expect(screen.getByRole('button', { name: 'Timer 0:05' })).toBeTruthy();
  });

  it('starts, ends and clears a voting and goes to a result', () => {
    const { canvas, emit } = setup();
    click('Voting');
    click('Start voting');
    expect(canvas.startVoting).toHaveBeenCalledWith({ votesPerPerson: 3 });

    emit('voting', { session: { status: 'open', myVotes: 1, votesPerPerson: 3 } });
    expect(screen.getByText('1 of 3 votes used')).toBeTruthy();
    click('End voting');
    expect(canvas.endVoting).toHaveBeenCalled();

    emit('voting', {
      session: { status: 'closed', tally: [{ elementId: 'e1', count: 2, label: 'Idea' }] },
    });
    click('Idea (2)');
    click('Clear results');
    expect(canvas.scrollToElement).toHaveBeenCalledWith('e1');
    expect(canvas.clearVotingResults).toHaveBeenCalled();
  });

  it.each([
    ['PNG', 'png'],
    ['SVG', 'svg'],
    ['PDF', 'pdf'],
    ['.excalidraw', 'excalidraw'],
  ])('exports %s as a file', async (label, format) => {
    URL.createObjectURL = vi.fn(() => 'blob:board');
    URL.revokeObjectURL = vi.fn();
    const saved: string[] = [];
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (
      this: HTMLAnchorElement,
    ) {
      saved.push(this.download);
    });
    const { canvas } = setup();

    click('Export');
    click(label);

    await waitFor(() => expect(saved).toEqual([`elysion-board.${format}`]));
    expect(canvas.exportBoard).toHaveBeenCalledWith(format);
  });

  it('imports the chosen file and says why a file was refused', async () => {
    const { canvas, view } = setup();
    canvas.importFile.mockRejectedValueOnce(new Error('Not an .excalidraw file'));
    const file = new File(['{}'], 'a.excalidraw');
    const input = view.container.querySelector('input[type="file"]');

    fireEvent.change(input!, { target: { files: [file] } });

    expect(canvas.importFile).toHaveBeenCalledWith(file);
    await waitFor(() =>
      expect(screen.getByRole('alert').textContent).toBe('Not an .excalidraw file'),
    );
  });

  it.each([
    ['en', 'Samples', 'Big retrospective', '75 minutes · 8 areas'],
    ['de', 'Beispiele', 'Große Retrospektive', '75 Minuten · 8 Bereiche'],
  ] as const)('lists the samples in %s', (locale, open, name, size) => {
    setup('light', locale);

    click(open);

    const list = screen.getByRole('group', { name: open });
    expect(list.querySelectorAll('li')).toHaveLength(SAMPLES.length);
    expect(screen.getByRole('button', { name: new RegExp(`^${name}`) }).textContent).toBe(
      `${name}${size}`,
    );
  });

  const scene = new Blob(['{}']);
  const serve = (ok = true) => {
    const fetched = vi.fn((_address: string) =>
      Promise.resolve({ ok, blob: () => Promise.resolve(scene) }),
    );
    vi.stubGlobal('fetch', fetched);
    return fetched;
  };
  const chooseBigRetro = () => {
    click('Samples');
    click(/^Big retrospective/);
  };

  it('puts a sample on an empty board without a question', async () => {
    const fetched = serve();
    const { canvas } = setup();
    click('Samples');
    expect(fetched).not.toHaveBeenCalled();

    click(/^Big retrospective/);

    await waitFor(() => expect(canvas.importFile).toHaveBeenCalledWith(scene));
    expect(fetched.mock.calls[0]?.[0]).toContain('big-retro');
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Samples' }));
  });

  it('asks before a sample replaces the board', async () => {
    const fetched = serve();
    const { canvas } = setup();
    canvas.exportThumbnail.mockResolvedValue(new Blob(['x']));

    chooseBigRetro();
    await waitFor(() => expect(screen.getByRole('dialog').textContent).toMatch(/is removed/));
    click('Cancel');
    expect(fetched).not.toHaveBeenCalled();

    chooseBigRetro();
    await screen.findByRole('dialog');
    click('Replace');
    await waitFor(() => expect(canvas.importFile).toHaveBeenCalledTimes(1));
  });

  it('says that a sample could not be loaded and leaves the board', async () => {
    serve(false);
    const { canvas } = setup();

    chooseBigRetro();

    await waitFor(() =>
      expect(screen.getByRole('alert').textContent).toBe('The sample could not be loaded.'),
    );
    expect(canvas.importFile).not.toHaveBeenCalled();
  });

  it('says why the canvas refused a sample, as while a voting is open', async () => {
    serve();
    const { canvas } = setup();
    canvas.importFile.mockRejectedValueOnce(new Error('A voting is open'));

    chooseBigRetro();

    await waitFor(() => expect(screen.getByRole('alert').textContent).toBe('A voting is open'));
  });

  it('asks before it resets the board', () => {
    const { onReset } = setup();

    click('Reset board');
    click('Cancel');
    expect(onReset).not.toHaveBeenCalled();

    click('Reset board');
    const confirm = screen.getByRole('dialog').querySelector('.demo-danger');
    fireEvent.click(confirm!);
    expect(onReset).toHaveBeenCalledTimes(1);
  });

  it('switches theme and language, also when the canvas changed the theme', () => {
    const { onTheme, onLocale, emit } = setup();

    click('Dark mode');
    fireEvent.change(screen.getByLabelText('Language'), { target: { value: 'de' } });
    emit('themechange', { theme: 'dark' });

    expect(onTheme.mock.calls).toEqual([['dark'], ['dark']]);
    expect(onLocale).toHaveBeenCalledWith('de');
  });

  it('says that another tab is open, and links to the documentation and repository', () => {
    const { emit } = setup();
    expect(screen.getByText(/stays in this browser/)).toBeTruthy();

    emit('presence', { users: [{ id: 'b' }] });

    expect(screen.getByRole('status').textContent).toMatch(/another tab/);
    expect(screen.getByRole('link', { name: 'Documentation' }).getAttribute('href')).toBe(DOCS_URL);
    expect(screen.getByRole('link', { name: 'Repository' }).getAttribute('href')).toBe(
      REPOSITORY_URL,
    );
  });

  it('closes a panel with Escape and gives the focus back', () => {
    setup();
    click('Export');

    fireEvent.keyDown(screen.getByRole('button', { name: 'PNG' }), { key: 'Escape' });

    expect(screen.queryByRole('button', { name: 'PNG' })).toBeNull();
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Export' }));
  });

  it('has a name for every control', async () => {
    const { view } = setup();
    for (const panel of ['Timer', 'Voting', 'Export', 'Samples']) {
      click(panel);
      const result = await axe.run(view.container, {
        rules: { 'color-contrast': { enabled: false }, region: { enabled: false } },
      });
      expect(result.violations).toEqual([]);
    }
  });

  it('keeps the focus in the panel when an action replaces its button', () => {
    const { emit } = setup();
    click('Voting');
    screen.getByRole('button', { name: 'Start voting' }).focus();

    emit('voting', { session: { status: 'open', myVotes: 0, votesPerPerson: 3 } });

    expect(document.activeElement).toBe(screen.getByRole('group', { name: 'Voting' }));
  });

  it('formats the time left', () => {
    expect(formatTime(0)).toBe('0:00');
    expect(formatTime(61_200)).toBe('1:02');
  });
});
