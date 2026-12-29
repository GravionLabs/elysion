import { describe, expect, it, vi } from 'vitest';
import { PartLoadError, loadPart } from './load-part';
import { svgsToPdf } from './pdf';
import { openPdf } from './pdf-import/pdf-source';

// What the browser does with the chunk of an old build: the import itself fails.
vi.mock('pdfjs-dist', () => {
  throw new Error('gone');
});
vi.mock('jspdf', () => {
  throw new Error('gone');
});

describe('loadPart', () => {
  it('passes the module on', async () => {
    const module = { answer: 42 };

    await expect(loadPart(() => Promise.resolve(module))).resolves.toBe(module);
  });

  it('rejects with a PartLoadError that keeps the cause', async () => {
    const cause = new TypeError('whatever the browser says');

    const failed = loadPart(() => Promise.reject(cause));

    await expect(failed).rejects.toBeInstanceOf(PartLoadError);
    await expect(failed).rejects.toMatchObject({ cause });
  });

  it('is what opening a PDF rejects with when pdf.js cannot be loaded, not "invalid"', async () => {
    await expect(openPdf(new Blob(['%PDF-']))).rejects.toBeInstanceOf(PartLoadError);
  });

  it('is what a PDF export rejects with when jsPDF cannot be loaded', async () => {
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');

    await expect(svgsToPdf([{ svg }])).rejects.toBeInstanceOf(PartLoadError);
  });
});
