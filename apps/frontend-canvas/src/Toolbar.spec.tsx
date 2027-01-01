import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { CanvasApp } from './CanvasApp';
import { I18nProvider } from './i18n';
import { Toolbar } from './Toolbar';
import { STICKY_COLORS, paperColor } from './sticky-note';
import { seenColor } from './sticky-dark';
import { excalidrawReady } from './test-utils';
import { addThread, setResolved } from './comments/comments';
import { startTestYjsServer } from './yjs/test-yjs-server';

describe('Toolbar', () => {
  it('is an accessible toolbar with a labelled, titled button per tool', () => {
    render(<Toolbar activeTool="selection" onSelect={() => {}} />);

    expect(screen.getByRole('toolbar', { name: 'Canvas tools' })).toBeTruthy();
    const rectangle = screen.getByRole('button', { name: 'Rectangle' });
    expect(rectangle.getAttribute('title')).toBe('Rectangle (R)');
  });

  it('calls the arrow tool "Connector", with the shortcut A', () => {
    const onSelect = vi.fn();
    render(<Toolbar activeTool="selection" onSelect={onSelect} />);

    const connector = screen.getByRole('button', { name: 'Connector' });
    expect(connector.getAttribute('title')).toBe('Connector (A)');
    expect(screen.queryByRole('button', { name: 'Arrow' })).toBeNull();
    fireEvent.click(connector);
    expect(onSelect).toHaveBeenCalledWith('arrow'); // the Excalidraw tool id is unchanged
  });

  it('marks only the active tool as pressed', () => {
    render(<Toolbar activeTool="ellipse" onSelect={() => {}} />);

    expect(screen.getByRole('button', { name: 'Ellipse' }).getAttribute('aria-pressed')).toBe(
      'true',
    );
    expect(screen.getByRole('button', { name: 'Rectangle' }).getAttribute('aria-pressed')).toBe(
      'false',
    );
  });

  it('reports the clicked tool', () => {
    const onSelect = vi.fn();
    render(<Toolbar activeTool="selection" onSelect={onSelect} />);

    fireEvent.click(screen.getByRole('button', { name: 'Diamond' }));
    expect(onSelect).toHaveBeenCalledWith('diamond');
  });
});

describe('Toolbar image tool', () => {
  // Excalidraw's `files` are not shared or stored yet, so an image would be seen by its author only and be gone
  // after a reload: the tool is hidden until the host switches `imagesEnabled` on.
  it('hides the image tool by default and keeps the neighbouring tools', () => {
    render(<Toolbar activeTool="selection" onSelect={() => {}} />);

    expect(screen.queryByRole('button', { name: 'Insert image' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Text' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Eraser' })).toBeTruthy();
  });

  it('offers the image tool when images are enabled', () => {
    const onSelect = vi.fn();
    render(<Toolbar activeTool="selection" onSelect={onSelect} imagesEnabled />);

    const image = screen.getByRole('button', { name: 'Insert image' });
    expect(image.getAttribute('title')).toBe('Insert image (9)');
    fireEvent.click(image);
    expect(onSelect).toHaveBeenCalledWith('image');
  });
});

describe('Toolbar frame tool', () => {
  it('offers the frame tool with its key, with an icon, and reports it', () => {
    const onSelect = vi.fn();
    render(<Toolbar activeTool="selection" onSelect={onSelect} />);

    const frame = screen.getByRole('button', { name: 'Frame' });
    expect(frame.getAttribute('title')).toBe('Frame (F)');
    expect(frame.querySelector('svg')).toBeTruthy();
    fireEvent.click(frame);
    expect(onSelect).toHaveBeenCalledWith('frame');
  });

  it('is named in German too', () => {
    render(
      <I18nProvider locale="de">
        <Toolbar activeTool="frame" onSelect={() => {}} />
      </I18nProvider>,
    );

    const frame = screen.getByRole('button', { name: 'Rahmen' });
    expect(frame.getAttribute('title')).toBe('Rahmen (F)');
    expect(frame.getAttribute('aria-pressed')).toBe('true');
  });
});

describe('Toolbar undo, redo and zoom', () => {
  it('shows neither group unless it is given the handlers', () => {
    render(<Toolbar activeTool="selection" onSelect={() => {}} />);

    expect(screen.queryByRole('button', { name: 'Undo' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Zoom in' })).toBeNull();
  });

  it('reports undo and redo, with the shortcuts in the titles', () => {
    const onHistory = vi.fn();
    render(<Toolbar activeTool="selection" onSelect={() => {}} onHistory={onHistory} />);

    fireEvent.click(screen.getByRole('button', { name: 'Undo' }));
    fireEvent.click(screen.getByRole('button', { name: 'Redo' }));

    expect(onHistory.mock.calls).toEqual([['undo'], ['redo']]);
    expect(screen.getByRole('button', { name: 'Undo' }).getAttribute('title')).toBe(
      'Undo (Ctrl+Z)',
    );
  });

  it('reports every zoom action and shows the zoom level on the reset button', () => {
    const onZoom = vi.fn();
    render(
      <Toolbar activeTool="selection" onSelect={() => {}} onZoom={onZoom} zoomPercent={125} />,
    );

    fireEvent.click(screen.getByRole('button', { name: 'Zoom out' }));
    fireEvent.click(screen.getByRole('button', { name: 'Zoom in' }));
    fireEvent.click(screen.getByRole('button', { name: /Reset zoom to 100%/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Zoom to fit' }));

    expect(onZoom.mock.calls).toEqual([['out'], ['in'], ['reset'], ['fit']]);
    expect(screen.getByRole('button', { name: /Reset zoom to 100%/ }).textContent).toBe('125%');
  });
});

describe('Toolbar help button', () => {
  it('sits after the fit button, at the end of the zoom group, and calls onHelp', () => {
    const onHelp = vi.fn();
    render(
      <Toolbar
        activeTool="selection"
        onSelect={() => {}}
        onZoom={() => {}}
        zoomPercent={100}
        onHelp={onHelp}
      />,
    );

    const help = screen.getByRole('button', { name: 'Help' });
    expect(help.getAttribute('title')).toBe('Help (?)');
    expect(help.previousElementSibling?.getAttribute('aria-label')).toBe('Zoom to fit');
    fireEvent.click(help);
    expect(onHelp).toHaveBeenCalledTimes(1);
  });

  it('is shown to a viewer too', () => {
    render(
      <Toolbar
        activeTool="selection"
        onSelect={() => {}}
        onZoom={() => {}}
        zoomPercent={100}
        onHelp={() => {}}
        readOnly
      />,
    );

    expect(screen.getByRole('button', { name: 'Help' })).toBeTruthy();
  });

  it('is not shown without a handler', () => {
    render(
      <Toolbar activeTool="selection" onSelect={() => {}} onZoom={() => {}} zoomPercent={100} />,
    );

    expect(screen.queryByRole('button', { name: 'Help' })).toBeNull();
  });
});

describe('Toolbar while the board is locked', () => {
  const reason = 'The voting “Pick” is open.';
  const handlers = () => ({
    onSelect: vi.fn(),
    onAddSticky: vi.fn(),
    onHistory: vi.fn(),
    onZoom: vi.fn(),
    onHelp: vi.fn(),
    onComments: vi.fn(),
  });

  it('shows the tools, the note, undo and redo as disabled with the reason, and they do nothing', () => {
    const on = handlers();
    render(<Toolbar activeTool="selection" lockedReason={reason} {...on} />);

    for (const [name, title] of [
      ['Rectangle', 'Rectangle (R)'],
      ['Eraser', 'Eraser (E)'],
      ['Sticky note', 'Sticky note (N)'],
      ['Undo', 'Undo (Ctrl+Z)'],
      ['Redo', 'Redo (Ctrl+Shift+Z)'],
    ]) {
      const button = screen.getByRole('button', { name });
      expect(button.getAttribute('aria-disabled')).toBe('true');
      expect(button.getAttribute('title')).toBe(`${title}: ${reason}`);
      fireEvent.click(button);
    }
    fireEvent.click(screen.getByTestId('elysion-sticky-color'));

    expect(screen.queryByRole('menu')).toBeNull();
    expect(on.onSelect).not.toHaveBeenCalled();
    expect(on.onAddSticky).not.toHaveBeenCalled();
    expect(on.onHistory).not.toHaveBeenCalled();
  });

  it('keeps zoom, help and comments usable', () => {
    const on = handlers();
    render(<Toolbar activeTool="selection" lockedReason={reason} {...on} />);

    fireEvent.click(screen.getByRole('button', { name: 'Zoom in' }));
    fireEvent.click(screen.getByRole('button', { name: 'Help' }));
    fireEvent.click(screen.getByTestId('elysion-tool-comments'));

    expect(on.onZoom).toHaveBeenCalledWith('in');
    expect(on.onHelp).toHaveBeenCalled();
    expect(on.onComments).toHaveBeenCalled();
  });

  it('closes the open color menu of the notes', () => {
    const on = handlers();
    const { rerender } = render(<Toolbar activeTool="selection" {...on} />);
    fireEvent.click(screen.getByTestId('elysion-sticky-color'));
    expect(screen.getByRole('menu')).toBeTruthy();

    rerender(<Toolbar activeTool="selection" lockedReason={reason} {...on} />);

    expect(screen.queryByRole('menu')).toBeNull();
  });
});

describe('Toolbar inside CanvasApp', () => {
  it('switches the Excalidraw tool on click and stays in sync with keyboard shortcuts', async () => {
    const { container } = render(<CanvasApp boardId="test-board" />);
    const pressed = (name: string) =>
      screen.getByRole('button', { name }).getAttribute('aria-pressed');

    await waitFor(() => expect(screen.getByRole('button', { name: 'Selection' })).toBeTruthy());
    await waitFor(() => expect(pressed('Selection')).toBe('true'));

    // The toolbar shows 'Selection' before Excalidraw is there, and a click that early is lost.
    await excalidrawReady(container);
    fireEvent.click(screen.getByRole('button', { name: 'Rectangle' }));
    await waitFor(() => expect(pressed('Rectangle')).toBe('true'));
    expect(pressed('Selection')).toBe('false');

    // Excalidraw's own shortcut changes the tool; the toolbar must follow.
    // Without `handleKeyboardGlobally` Excalidraw listens on its own container.
    const excalidraw = container.querySelector('.excalidraw') as HTMLElement;
    fireEvent.click(screen.getByRole('button', { name: 'Frame' }));
    await waitFor(() => expect(pressed('Frame')).toBe('true'));
    fireEvent.keyDown(excalidraw, { key: 'e', code: 'KeyE' });
    await waitFor(() => expect(pressed('Eraser')).toBe('true'));
    expect(pressed('Rectangle')).toBe('false');
  });
});

describe('the image tool inside CanvasApp', () => {
  const pressKey9 = async (container: HTMLElement) => {
    await excalidrawReady(container);
    const excalidraw = container.querySelector('.excalidraw') as HTMLElement;
    fireEvent.keyDown(excalidraw, { key: '9', code: 'Digit9' });
  };

  it("ignores Excalidraw's own shortcut for the image tool while images are off", async () => {
    const { container } = render(<CanvasApp boardId="test-board" />);
    const pressed = (name: string) =>
      screen.getByRole('button', { name }).getAttribute('aria-pressed');
    await waitFor(() => expect(pressed('Selection')).toBe('true'));

    await pressKey9(container);

    // The tool is refused (Excalidraw shows its own "Images are disabled" message on an insert), so the
    // selection tool stays the active one.
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(pressed('Selection')).toBe('true');
    expect(screen.queryByRole('button', { name: 'Insert image' })).toBeNull();
  });

  it('follows the shortcut to the image tool once images are enabled', async () => {
    const { container } = render(<CanvasApp boardId="test-board" imagesEnabled />);
    const pressed = (name: string) =>
      screen.getByRole('button', { name }).getAttribute('aria-pressed');
    await waitFor(() => expect(pressed('Selection')).toBe('true'));

    await pressKey9(container);

    await waitFor(() => expect(pressed('Insert image')).toBe('true'));
    expect(pressed('Selection')).toBe('false');
  });
});

describe('Toolbar for a viewer (readOnly)', () => {
  const renderViewer = () =>
    render(
      <Toolbar
        activeTool="selection"
        onSelect={() => {}}
        onAddSticky={() => {}}
        onHistory={() => {}}
        onZoom={() => {}}
        zoomPercent={100}
        readOnly
      />,
    );

  it('has no drawing tools, no sticky notes and no undo or redo', () => {
    renderViewer();

    for (const name of ['Rectangle', 'Text', 'Sticky note', 'Undo', 'Redo', 'Frame', 'Eraser']) {
      expect(screen.queryByRole('button', { name: new RegExp(name, 'i') })).toBeNull();
    }
  });

  it('keeps the zoom, so a viewer can still look around', () => {
    renderViewer();

    expect(screen.getByRole('button', { name: 'Zoom in' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Zoom out' })).toBeTruthy();
    expect(screen.getByRole('button', { name: /Reset zoom/ })).toBeTruthy();
  });
});

describe('the sticky note colors in the toolbar', () => {
  const renderEditor = (theme: 'light' | 'dark') =>
    render(
      <Toolbar
        activeTool="selection"
        onSelect={() => {}}
        onAddSticky={() => {}}
        onHistory={() => {}}
        onZoom={() => {}}
        zoomPercent={100}
        theme={theme}
      />,
    );
  const fills = () =>
    screen
      .getAllByRole('menuitemradio')
      .map((swatch) => swatch.querySelector('svg path')?.getAttribute('fill'));

  it('shows the paper of every color in the light theme', () => {
    renderEditor('light');
    fireEvent.click(screen.getByTestId('elysion-sticky-color'));

    expect(fills()).toEqual(STICKY_COLORS.map((color) => paperColor(color)));
  });

  it('shows them as the dark theme draws them, so the menu and the note on the canvas look the same', () => {
    renderEditor('dark');
    fireEvent.click(screen.getByTestId('elysion-sticky-color'));

    expect(fills()).toEqual(STICKY_COLORS.map((color) => seenColor(paperColor(color), 'dark')));
    expect(fills()[0]).toBe('#5f4e09'); // yellow: a deep yellow of the dark palette on the dark canvas, not the pale paper
    expect(fills()).not.toEqual(STICKY_COLORS.map((color) => paperColor(color)));
  });

  it('shows the current color on the button in the theme too', () => {
    renderEditor('dark');

    const icon = screen.getByTestId('elysion-tool-sticky').querySelector('svg path');
    expect(icon?.getAttribute('fill')).toBe(seenColor(paperColor(STICKY_COLORS[0]), 'dark'));
  });
});

describe('the number of open threads on the Comments button', () => {
  const renderButton = (openThreads?: number, locale: 'en' | 'de' = 'en', readOnly = false) =>
    render(
      <I18nProvider locale={locale}>
        <Toolbar
          activeTool="selection"
          onSelect={() => {}}
          onComments={() => {}}
          openThreads={openThreads}
          readOnly={readOnly}
        />
      </I18nProvider>,
    );
  const button = () => screen.getByTestId('elysion-tool-comments');

  it.each([
    ['en', 1, 'Comments, 1 open thread'],
    ['en', 12, 'Comments, 12 open threads'],
    ['de', 1, 'Kommentare, 1 offener Thread'],
    ['de', 3, 'Kommentare, 3 offene Threads'],
  ] as const)('shows the number and says it (%s, %i)', (locale, count, name) => {
    renderButton(count, locale);

    expect(button().textContent).toBe(String(count));
    expect(screen.getByRole('button', { name })).toBe(button());
  });

  it('takes the number away when no thread is open any more', () => {
    const toolbar = (openThreads: number) => (
      <Toolbar
        activeTool="selection"
        onSelect={() => {}}
        onComments={() => {}}
        openThreads={openThreads}
      />
    );
    const { rerender } = render(toolbar(1));
    expect(button().textContent).toBe('1');

    rerender(toolbar(0));

    expect(button().textContent).toBe('');
    expect(button().getAttribute('aria-label')).toBe('Comments');
  });

  it('is shown to a viewer too', () => {
    renderButton(2, 'en', true);

    expect(screen.getByRole('button', { name: 'Comments, 2 open threads' })).toBeTruthy();
  });

  it('follows the threads of the document that others start, resolve and reopen', async () => {
    const server = await startTestYjsServer();
    try {
      const board = `count-${crypto.randomUUID()}`;
      const { unmount } = render(<CanvasApp boardId={board} yjsServerUrl={server.url} />);
      const doc = server.docOf(board);
      // The canvas is connected once it has made the map of the comments.
      await waitFor(() => expect(doc.getMap('session').has('comments')).toBe(true));
      const other = { id: 'other', name: 'Ada' };

      const first = addThread(doc, { x: 0, y: 0 }, 'First', other);
      await waitFor(() => expect(button().textContent).toBe('1'));
      const second = addThread(doc, { x: 1, y: 1 }, 'Second', other);
      await waitFor(() => expect(button().textContent).toBe('2'));

      setResolved(doc, first, true, other);
      await waitFor(() => expect(button().textContent).toBe('1'));
      setResolved(doc, second, true, other);
      await waitFor(() => expect(button().textContent).toBe(''));
      setResolved(doc, first, false, other);
      await waitFor(() => expect(button().textContent).toBe('1'));
      unmount();
    } finally {
      await server.close();
    }
  });
});
