import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import type { ExcalidrawImperativeAPI } from '@excalidraw/excalidraw/types';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import PdfImportDialog from './PdfImportDialog';

vi.mock('./insert-pdf', () => ({ insertPdfPages: vi.fn() }));
vi.mock('./pdf-source', () => ({
  PdfError: class extends Error {},
  openPdf: () =>
    Promise.resolve({
      pageCount: 2,
      render: () => Promise.resolve(null),
      destroy: () => {},
    }),
}));

/** The dialog with the button that "opened" it, both on the page. */
const open = async () => {
  const opener = document.body.appendChild(document.createElement('button'));
  opener.focus();
  const onDone = vi.fn();
  const view = render(
    <PdfImportDialog
      file={new File([], 'plan.pdf')}
      api={{} as ExcalidrawImperativeAPI}
      onDone={onDone}
    />,
  );
  const first = await screen.findByRole('button', { name: 'All pages' });
  return { opener, onDone, view, first, dialog: screen.getByRole('dialog') };
};

/** Presses a key where the focus is; false when the dialog kept the browser from acting on it. */
const press = (key: string, shiftKey = false) =>
  fireEvent.keyDown(document.activeElement ?? document.body, { key, shiftKey });

describe('PdfImportDialog: the keyboard', () => {
  beforeEach(() => vi.spyOn(console, 'warn').mockImplementation(() => {}));

  afterEach(() => {
    cleanup();
    document.body.innerHTML = '';
    vi.restoreAllMocks();
  });

  it('takes the focus when it opens and gives it back when it is gone', async () => {
    const { opener, view, dialog } = await open();

    expect(document.activeElement).toBe(dialog);
    view.unmount();
    expect(document.activeElement).toBe(opener);
  });

  it('keeps Tab and Shift+Tab inside, also when the focus has fallen to the page', async () => {
    const { first, opener } = await open();
    const last = screen.getByRole('button', { name: /^Import/ });

    last.focus();
    expect(press('Tab')).toBe(false);
    expect(document.activeElement).toBe(first);
    press('Tab', true);
    expect(document.activeElement).toBe(last);

    last.blur();
    press('Tab');
    expect(document.activeElement).toBe(first);
    expect(document.activeElement).not.toBe(opener);
  });

  it('closes with Escape, also from the page, and the key goes no further', async () => {
    const { onDone } = await open();
    const behind = vi.fn();
    window.addEventListener('keydown', behind);
    (document.activeElement as HTMLElement).blur();

    press('Escape');

    expect(onDone).toHaveBeenCalledExactlyOnceWith(0);
    expect(behind).not.toHaveBeenCalled();
    window.removeEventListener('keydown', behind);
  });
});
