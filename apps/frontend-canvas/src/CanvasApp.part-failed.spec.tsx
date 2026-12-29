// A file of its own: the mock takes the dialog away from every test of the file.
import { act, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { CanvasApp } from './CanvasApp';
import { excalidrawReady } from './test-utils';

vi.mock('./pdf-import/PdfImportDialog', () => {
  throw new Error('gone');
});

describe('CanvasApp when the PDF dialog cannot be loaded', () => {
  it('keeps the canvas, ends the import and reports the part each time', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {}); // React logs what a boundary caught
    const onControls = vi.fn();
    const onPartFailed = vi.fn();
    const onNotice = vi.fn();
    const { container } = render(
      <CanvasApp
        boardId="test-board"
        imagesEnabled
        onControls={onControls}
        onPartFailed={onPartFailed}
        onNotice={onNotice}
      />,
    );
    await excalidrawReady(container);
    const controls = onControls.mock.calls[0][0];

    // Twice: the first failure must not leave the import "busy".
    for (const times of [1, 2]) {
      let imported: Promise<number> | undefined;
      act(() => {
        imported = controls.importPdf(new Blob(['%PDF-']));
      });

      await expect(imported).resolves.toBe(0);
      expect(onPartFailed).toHaveBeenCalledTimes(times);
    }
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(screen.getByTestId('toolbar-rectangle')).toBeTruthy();
    expect(onNotice).not.toHaveBeenCalled();
  });
});
