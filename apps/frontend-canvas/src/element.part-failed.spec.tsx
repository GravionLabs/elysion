// A file of its own: the mock takes jsPDF away from every test of the file.
import { waitFor } from '@testing-library/dom';
import { describe, expect, it, vi } from 'vitest';
import { ELEMENT_TAG_NAME } from './element';
import { excalidrawReady } from './test-utils';

vi.mock('jspdf', () => {
  throw new Error('gone');
});

type Element = HTMLElement & {
  exportBoard(format: string): Promise<Blob | null>;
  importFile(file: Blob): Promise<number>;
};

const scene = JSON.stringify({
  type: 'excalidraw',
  elements: [{ type: 'rectangle', id: 'a', x: 0, y: 0, width: 100, height: 50 }],
});

describe('elysion-canvas when a part of the PDF export cannot be loaded', () => {
  it('rejects the export and says `partfailed`; another format does not', async () => {
    const el = document.createElement(ELEMENT_TAG_NAME) as Element;
    const partfailed = vi.fn();
    el.addEventListener('partfailed', partfailed);
    document.body.appendChild(el);
    await waitFor(() => expect(el.querySelector('.excalidraw')).toBeTruthy());
    await excalidrawReady(el);
    await el.importFile(new Blob([scene]));

    await el.exportBoard('excalidraw');
    expect(partfailed).not.toHaveBeenCalled();

    await expect(el.exportBoard('pdf')).rejects.toThrow('could not be loaded');
    expect(partfailed).toHaveBeenCalledOnce();
    el.remove();
  });
});
