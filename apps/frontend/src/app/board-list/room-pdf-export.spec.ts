import { TestBed } from '@angular/core/testing';
import { of } from 'rxjs';
import { PDFDocument, PDFPage } from 'pdf-lib';
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { BoardApi } from '../board/board-api';
import { BOARD_WEB_SOCKET } from '../board/board-web-socket';
import { CanvasElementLoader } from '../board/canvas-element-loader';
import { FilesApi } from '../board/files-api';
import { ServerClock } from '../board/server-clock';
import { TemplateApi } from '../board/template-api';
import { PartLoading } from '../parts/part-loading';
import { DEFAULT_EXPORT_SETTINGS } from '../topbar/export-settings';
import { RoomPdfExporter, type RoomExportBoard, type RoomExportProgress } from './room-pdf-export';

/** What a board does in the stand-in for `<elysion-canvas>`: whether it syncs, and the PDF it exports (pages), `null` for an empty board. */
const behaviour = new Map<
  string,
  { sync: boolean; pages: number | null; exportDelayMs?: number }
>();
const opened: string[] = [];
const exportOptions: unknown[] = [];
const drawnScenes: string[] = [];
/** The `webSocketImpl` each canvas had when it was attached, which is when it connects. */
const sockets: unknown[] = [];
const OWN_SOCKET = { name: 'own' };

async function pdfOf(pages: number): Promise<Blob> {
  const document = await PDFDocument.create();
  for (let i = 0; i < pages; i++) document.addPage([300, 200]);
  return new Blob([(await document.save()) as BlobPart], { type: 'application/pdf' });
}

class StubCanvas extends HTMLElement {
  tokenProvider?: () => Promise<string | null>;
  fileStore?: unknown;
  clockOffsetMs?: number;
  webSocketImpl?: unknown;
  connectedCallback() {
    sockets.push(this.webSocketImpl);
    opened.push(this.getAttribute('board-id') ?? '');
    if (behaviour.get(this.getAttribute('board-id') ?? '')?.sync) {
      queueMicrotask(() => this.dispatchEvent(new CustomEvent('synced')));
    }
  }
  whenSettled() {
    return Promise.resolve();
  }
  async exportBoard(_format?: string, options?: unknown): Promise<Blob | null> {
    exportOptions.push(options);
    const entry = behaviour.get(this.getAttribute('board-id') ?? '');
    if (entry?.exportDelayMs)
      await new Promise((resolve) => setTimeout(resolve, entry.exportDelayMs));
    return entry?.pages == null ? null : pdfOf(entry.pages);
  }
  async exportScenePdf(scene: string): Promise<Blob | null> {
    drawnScenes.push(scene);
    return pdfOf(1);
  }
}

describe('RoomPdfExporter', () => {
  let exporter: RoomPdfExporter;
  const texts = {
    board: (index: number, total: number) => `Board ${index} of ${total}`,
    unreadable: 'could not be loaded',
    empty: 'is empty',
  };
  const fast = { syncMs: 50, imagesMs: 50 };

  beforeAll(() => {
    if (!customElements.get('elysion-canvas')) customElements.define('elysion-canvas', StubCanvas);
  });

  beforeEach(() => {
    behaviour.clear();
    opened.length = 0;
    exportOptions.length = 0;
    drawnScenes.length = 0;
    sockets.length = 0;
    TestBed.configureTestingModule({
      providers: [
        { provide: BoardApi, useValue: { realtimeToken: vi.fn() } },
        { provide: BOARD_WEB_SOCKET, useValue: OWN_SOCKET },
        { provide: FilesApi, useValue: { storeFor: () => ({ put: vi.fn(), get: vi.fn() }) } },
        { provide: TemplateApi, useValue: { get: (id: string) => of({ scene: `scene ${id}` }) } },
        { provide: CanvasElementLoader, useValue: { load: async () => undefined } },
      ],
    });
    exporter = TestBed.inject(RoomPdfExporter);
  });

  const run = (
    boards: RoomExportBoard[],
    extra: Partial<Parameters<RoomPdfExporter['export']>[2]> = {},
  ) =>
    exporter.export(boards, DEFAULT_EXPORT_SETTINGS, {
      signal: new AbortController().signal,
      onProgress: () => undefined,
      texts,
      timings: fast,
      ...extra,
    });

  it('gives every canvas the provided WebSocket class before it connects', async () => {
    behaviour.set('a', { sync: true, pages: 1 });

    await run([{ id: 'a', name: 'Retro' }]);

    expect(sockets).toEqual([OWN_SOCKET]);
  });

  it('fails and reports the part when the canvas script cannot be loaded (#1241)', async () => {
    vi.spyOn(TestBed.inject(CanvasElementLoader), 'load').mockRejectedValueOnce(new Error('gone'));

    await expect(run([{ id: 'a', name: 'Retro' }])).rejects.toThrow('gone');
    expect(TestBed.inject(PartLoading).failed()).toBe(true);
  });

  it('fails and reports the part when the canvas cannot load one for the export (#1241)', async () => {
    behaviour.set('a', { sync: true, pages: 1 });
    vi.spyOn(StubCanvas.prototype, 'exportBoard').mockImplementationOnce(async function (
      this: StubCanvas,
    ) {
      this.dispatchEvent(new CustomEvent('partfailed'));
      throw new Error('gone');
    });

    await expect(run([{ id: 'a', name: 'Retro' }])).rejects.toThrow();
    expect(TestBed.inject(PartLoading).failed()).toBe(true);
  });

  it('reports no part for a board that fails for another reason', async () => {
    behaviour.set('a', { sync: false, pages: 1 });

    const { skipped } = await run([{ id: 'a', name: 'Retro' }]);

    expect(skipped).toEqual(['Retro']);
    expect(TestBed.inject(PartLoading).failed()).toBe(false);
  });

  it('makes a title page per board and then the pages of the board, in the order of the boards', async () => {
    behaviour.set('a', { sync: true, pages: 2 });
    behaviour.set('b', { sync: true, pages: 3 });

    const { pdf, skipped } = await run([
      { id: 'a', name: 'Retro' },
      { id: 'b', name: 'Plan' },
    ]);

    expect(skipped).toEqual([]);
    const document = await PDFDocument.load(await pdf!.arrayBuffer());
    expect(document.getPageCount()).toBe(1 + 2 + 1 + 3);
    expect(opened).toEqual(['a', 'b']); // one after the other
  });

  it('draws the template of a board that still waits for it, and only when the board is empty', async () => {
    behaviour.set('waiting', { sync: true, pages: null });
    behaviour.set('drawn', { sync: true, pages: 2 });
    behaviour.set('blank', { sync: true, pages: null });

    const { pdf } = await run([
      { id: 'waiting', name: 'Retro', starterTemplateId: 'retro' },
      { id: 'drawn', name: 'Plan', starterTemplateId: 'kanban' },
      { id: 'blank', name: 'Notes', starterTemplateId: null },
    ]);

    expect(drawnScenes).toEqual(['scene retro']);
    const document = await PDFDocument.load(await pdf!.arrayBuffer());
    // Title and template page, title and two pages, title only.
    expect(document.getPageCount()).toBe(2 + 3 + 1);
  });

  it('does not append the comments of each board, even when the export menu asks for them (#733)', async () => {
    behaviour.set('a', { sync: true, pages: 1 });
    const { pdf } = await exporter.export(
      [{ id: 'a', name: 'Retro' }],
      { ...DEFAULT_EXPORT_SETTINGS, comments: true },
      { signal: new AbortController().signal, onProgress: () => undefined, texts, timings: fast },
    );

    expect(pdf).not.toBeNull();
    expect(exportOptions).toEqual([expect.objectContaining({ comments: false })]);
  });

  it('gives the hidden canvas the difference of the clocks, for the agenda page', async () => {
    behaviour.set('a', { sync: true, pages: 1 });
    vi.mocked(TestBed.inject(BoardApi).realtimeToken).mockReturnValue(
      of({ token: 't', expiresAt: 'x' }),
    );
    TestBed.inject(ServerClock).measure(31_000, 1000, 1000);
    let offset: number | undefined;
    vi.spyOn(StubCanvas.prototype, 'whenSettled').mockImplementationOnce(async function (
      this: StubCanvas,
    ) {
      await this.tokenProvider!();
      offset = this.clockOffsetMs;
    });

    await run([{ id: 'a', name: 'Retro' }]);

    expect(offset).toBe(30_000);
  });

  it('gives an empty board a title page and nothing behind it', async () => {
    behaviour.set('a', { sync: true, pages: null });

    const { pdf, skipped } = await run([{ id: 'a', name: 'Blank' }]);

    expect((await PDFDocument.load(await pdf!.arrayBuffer())).getPageCount()).toBe(1);
    expect(skipped).toEqual([]);
  });

  it('skips a board that does not load, with a title page, and goes on with the next', async () => {
    behaviour.set('broken', { sync: false, pages: 2 });
    behaviour.set('fine', { sync: true, pages: 1 });

    const { pdf, skipped } = await run([
      { id: 'broken', name: 'Broken' },
      { id: 'fine', name: 'Fine' },
    ]);

    expect(skipped).toEqual(['Broken']);
    expect((await PDFDocument.load(await pdf!.arrayBuffer())).getPageCount()).toBe(1 + 1 + 1);
  });

  it('reports the progress before each board and when it is done', async () => {
    behaviour.set('a', { sync: true, pages: 1 });
    behaviour.set('b', { sync: true, pages: 1 });
    const seen: RoomExportProgress[] = [];

    await run(
      [
        { id: 'a', name: 'A' },
        { id: 'b', name: 'B' },
      ],
      { onProgress: (progress) => seen.push(progress) },
    );

    expect(seen).toEqual([
      { done: 0, total: 2, current: 'A' },
      { done: 1, total: 2, current: 'B' },
      { done: 2, total: 2, current: '' },
    ]);
  });

  it('can be canceled: no PDF, and no board after that is opened', async () => {
    behaviour.set('a', { sync: true, pages: 1, exportDelayMs: 30 });
    behaviour.set('b', { sync: true, pages: 1 });
    const abort = new AbortController();

    const pending = run(
      [
        { id: 'a', name: 'A' },
        { id: 'b', name: 'B' },
      ],
      { signal: abort.signal },
    );
    setTimeout(() => abort.abort(), 5);

    expect((await pending).pdf).toBeNull();
    expect(opened).toEqual(['a']);
  });

  it('removes the hidden canvas again, whatever happened', async () => {
    behaviour.set('a', { sync: false, pages: 1 });

    await run([{ id: 'a', name: 'A' }]);

    expect(document.querySelectorAll('elysion-canvas')).toHaveLength(0);
  });

  it('writes a board name that Helvetica cannot show without throwing', async () => {
    behaviour.set('a', { sync: true, pages: 1 });

    const { pdf } = await run([{ id: 'a', name: 'Plan 計画 🚀' }]);

    expect((await PDFDocument.load(await pdf!.arrayBuffer())).getPageCount()).toBe(2);
  });

  it('leaves the emoji of a board name out of the title page (#1371)', async () => {
    behaviour.set('a', { sync: true, pages: 1 });
    const drawn = vi.spyOn(PDFPage.prototype, 'drawText');

    await run([{ id: 'a', name: 'Plan 🚀 ❤️ 🇩🇪' }]);

    expect(drawn.mock.calls[0]?.[0]).toBe('Plan   ');
    drawn.mockRestore();
  });
});
