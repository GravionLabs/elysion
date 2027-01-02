import { convertToExcalidrawElements, exportToSvg, serializeAsJSON } from '@excalidraw/excalidraw';
import type * as Excalidraw from '@excalidraw/excalidraw';
import type { ExcalidrawElement } from '@excalidraw/excalidraw/element/types';
import type { ExcalidrawImperativeAPI } from '@excalidraw/excalidraw/types';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  clearScene,
  cloneForInsertion,
  colorsForExport,
  elementsToExport,
  exportBoard,
  exportThumbnail,
  fitInto,
  importCsvNotes,
  importFile,
  pdfOfScene,
  insertFile,
  BESIDE_GAP,
  replaceScene,
} from './board-io';
import { THUMBNAIL_HEIGHT, THUMBNAIL_WIDTH } from './board-io';
import { borderColor, createStickyNote, paperColor, STICKY_COLORS } from './sticky-note';
import { storedToScene } from './sticky-dark';

// The real module, with the SVG export watched.
vi.mock('@excalidraw/excalidraw', async (importOriginal) => {
  const actual = await importOriginal<typeof Excalidraw>();
  return { ...actual, exportToSvg: vi.fn(actual.exportToSvg) };
});

// convertToExcalidrawElements ignores a given `id` and makes up its own, so ids are set afterwards.
function rect(id: string, x = 0, y = 0, size = 10): ExcalidrawElement {
  const [element] = convertToExcalidrawElements([
    { type: 'rectangle', x, y, width: size, height: size },
  ]);
  return { ...element, id };
}

/** A shape with a text bound to it, like a sticky note. */
function labeled(id: string): ExcalidrawElement[] {
  const [shape, text] = convertToExcalidrawElements([
    { type: 'rectangle', x: 0, y: 0, width: 100, height: 60, label: { text: 'Note' } },
  ]);
  return [
    { ...shape, id, boundElements: [{ type: 'text', id: `${id}-text` }] },
    { ...text, id: `${id}-text`, containerId: id },
  ] as unknown as ExcalidrawElement[];
}

function fakeApi(scene: ExcalidrawElement[], selected: Record<string, boolean> = {}) {
  const updateScene = vi.fn();
  const addFiles = vi.fn();
  const scrollToContent = vi.fn();
  const api = {
    getAppState: () => ({
      selectedElementIds: selected,
      scrollX: -100,
      scrollY: -50,
      zoom: { value: 2 },
      width: 1000,
      height: 600,
      viewBackgroundColor: '#ffffff',
      theme: 'light',
    }),
    getSceneElements: () => scene.filter((e) => !e.isDeleted),
    getSceneElementsIncludingDeleted: () => scene,
    getFiles: () => ({}),
    updateScene,
    addFiles,
    scrollToContent,
  } as unknown as ExcalidrawImperativeAPI;
  return { api, updateScene, addFiles, scrollToContent };
}

describe('elementsToExport', () => {
  const all = [...labeled('card'), rect('other'), ...labeled('c2')] as never[];

  it('is everything without a selection filter', () => {
    expect(elementsToExport(all, null)).toHaveLength(all.length);
  });

  it('is the selected elements plus the text bound to a selected shape', () => {
    const ids = elementsToExport(all, { card: true }).map((e) => e.id);

    expect(ids).toEqual(['card', 'card-text']);
  });

  it('does not take along the text of a shape that is not selected', () => {
    const ids = elementsToExport(all, { other: true }).map((e) => e.id);

    expect(ids).toEqual(['other']);
  });
});

describe('replaceScene', () => {
  it('tombstones what is not in the file instead of dropping it', () => {
    const old = rect('old');

    const [gone] = replaceScene([old], []);

    expect(gone).toMatchObject({ id: 'old', isDeleted: true });
    expect(gone.version).toBe(old.version + 1);
    expect(gone.versionNonce).not.toBe(old.versionNonce);
  });

  it('adds the elements that are new', () => {
    const result = replaceScene([rect('old')], [rect('fresh')]);

    expect(result.map((e) => [e.id, e.isDeleted])).toEqual([
      ['old', true],
      ['fresh', false],
    ]);
  });

  it('lets the file win for an id that is in both, with a newer version than the current one', () => {
    const current = { ...rect('same'), version: 7, x: 1 } as ExcalidrawElement;
    const fromFile = { ...rect('same'), version: 2, x: 99 } as ExcalidrawElement;

    const [merged] = replaceScene([current], [fromFile]);

    expect(merged).toMatchObject({ id: 'same', x: 99, isDeleted: false });
    expect(merged.version).toBe(8);
  });

  it('keeps an existing tombstone as it is', () => {
    const dead = { ...rect('dead'), isDeleted: true, version: 3 } as ExcalidrawElement;

    expect(replaceScene([dead], [])).toEqual([dead]);
  });

  it('never repeats an id', () => {
    const result = replaceScene([rect('a'), rect('b')], [rect('b'), rect('c')]);

    const ids = result.map((e) => e.id);
    expect(new Set(ids).size).toBe(ids.length);
  });
});

describe('exportBoard', () => {
  const scene = [rect('a'), rect('b')];

  it('answers null for an empty board', async () => {
    expect(await exportBoard(fakeApi([]).api, 'svg')).toBeNull();
  });

  it('writes an SVG', async () => {
    const blob = (await exportBoard(fakeApi(scene).api, 'svg'))!;

    expect(blob.type).toBe('image/svg+xml');
    expect(await blob.text()).toContain('<svg');
  });

  it('writes a PNG', async () => {
    const blob = (await exportBoard(fakeApi(scene).api, 'png'))!;

    expect(blob.type).toBe('image/png');
  });

  it('writes an .excalidraw file that can be read back', async () => {
    const blob = (await exportBoard(fakeApi(scene).api, 'excalidraw'))!;

    const json = JSON.parse(await blob.text());
    expect(json.type).toBe('excalidraw');
    expect(json.elements.map((e: ExcalidrawElement) => e.id)).toEqual(['a', 'b']);
  });

  describe('with the sticky notes of a dark scene (#737)', () => {
    const paper = paperColor(STICKY_COLORS[0]);
    const darkPaper = storedToScene(paper);
    const darkNote = () =>
      createStickyNote(STICKY_COLORS[0], { x: 0, y: 0 }).map((element) => ({
        ...element,
        backgroundColor: storedToScene(element.backgroundColor),
        strokeColor: storedToScene(element.strokeColor),
      })) as unknown as ExcalidrawElement[];

    it('writes the stored colors into an .excalidraw file, whatever the screen shows', async () => {
      const blob = (await exportBoard(fakeApi(darkNote()).api, 'excalidraw', { theme: 'dark' }))!;

      const json = JSON.parse(await blob.text());
      expect(json.elements[0].backgroundColor).toBe(paper);
      expect(json.elements[0].strokeColor).toBe(borderColor(STICKY_COLORS[0]));
    });

    it('draws a light export with the stored colors', async () => {
      const svg = await (await exportBoard(fakeApi(darkNote()).api, 'svg', {
        theme: 'light',
      }))!.text();

      expect(svg.toLowerCase()).toContain(paper);
      expect(svg.toLowerCase()).not.toContain(darkPaper);
    });

    it('draws a dark export with the colors the filter turns into the dark palette', async () => {
      const svg = await (await exportBoard(fakeApi(darkNote()).api, 'svg', {
        theme: 'dark',
      }))!.text();

      expect(svg.toLowerCase()).toContain(darkPaper);
      expect(svg.toLowerCase()).not.toContain(paper);
    });

    it('also makes a dark export from a light screen, whose scene holds the stored colors', async () => {
      const light = createStickyNote(STICKY_COLORS[0], { x: 0, y: 0 }) as ExcalidrawElement[];
      const svg = await (await exportBoard(fakeApi(light).api, 'svg', { theme: 'dark' }))!.text();

      expect(svg.toLowerCase()).toContain(darkPaper);
    });

    it('hands the preview picture the stored colors (colorsForExport in the light theme)', () => {
      const [rectangle] = colorsForExport(darkNote(), false);
      expect(rectangle.backgroundColor).toBe(paper);
      expect(colorsForExport([rect('x')], true)[0].strokeColor).toBe(rect('x').strokeColor);
    });
  });

  it('carries the agenda in an .excalidraw file of the whole board, not of a selection (#849)', async () => {
    const plan = [{ id: 'i1', title: 'Intro', durationMin: 5, frameId: null }];
    const whole = JSON.parse(
      await (await exportBoard(fakeApi(scene).api, 'excalidraw', {}, null, { plan }))!.text(),
    );
    expect(whole.elysionAgenda).toEqual(plan);
    expect(whole.elements).toHaveLength(2);

    const selection = JSON.parse(
      await (await exportBoard(
        fakeApi(scene, { b: true }).api,
        'excalidraw',
        { selectionOnly: true },
        null,
        { plan },
      ))!.text(),
    );
    expect(selection.elysionAgenda).toBeUndefined();

    const none = JSON.parse(
      await (await exportBoard(fakeApi(scene).api, 'excalidraw', {}, null, { plan: [] }))!.text(),
    );
    expect(none.elysionAgenda).toBeUndefined();
  });

  it('exports only the selection when asked, and nothing when nothing is selected', async () => {
    const { api } = fakeApi(scene, { b: true });
    const only = JSON.parse(
      await (await exportBoard(api, 'excalidraw', { selectionOnly: true }))!.text(),
    );
    expect(only.elements.map((e: ExcalidrawElement) => e.id)).toEqual(['b']);

    expect(
      await exportBoard(fakeApi(scene, {}).api, 'excalidraw', { selectionOnly: true }),
    ).toBeNull();
  });

  describe('as a PDF', () => {
    // svg2pdf.js asks every SVG element for its box, which jsdom does not have.
    beforeEach(() => {
      (SVGElement.prototype as unknown as { getBBox: () => object }).getBBox = () => ({
        x: 0,
        y: 0,
        width: 10,
        height: 10,
      });
    });

    const inspect = async (blob: Blob) => {
      const text = new TextDecoder('latin1').decode(await blob.arrayBuffer());
      const box = text.match(/\/MediaBox \[0 0 ([\d.]+) ([\d.]+)\]/);
      return {
        text,
        pages: (text.match(/\/Type \/Page\b/g) ?? []).length,
        width: Number(box?.[1]),
        height: Number(box?.[2]),
      };
    };

    it('is a real PDF with one page', async () => {
      const blob = (await exportBoard(fakeApi(scene).api, 'pdf'))!;

      expect(blob.type).toBe('application/pdf');
      const pdf = await inspect(blob);
      expect(pdf.text.startsWith('%PDF-')).toBe(true);
      expect(pdf.pages).toBe(1);
      expect(pdf.width).toBeGreaterThan(0);
    });

    it('makes its SVG without fonts, whose subsetting the CSP of the app forbids', async () => {
      vi.mocked(exportToSvg).mockClear();

      await exportBoard(fakeApi(scene).api, 'pdf');

      expect(exportToSvg).toHaveBeenCalledWith(
        expect.objectContaining({ skipInliningFonts: true }),
      );
    });

    it('puts the agenda first only when asked (#849)', async () => {
      const page = { title: 'Agenda', lines: [{ text: '1. Intro' }] };
      const without = await inspect(
        (await exportBoard(fakeApi(scene).api, 'pdf', {}, null, { page }))!,
      );
      expect(without.pages).toBe(1);
      expect(without.text).not.toContain('/Title (Agenda)');

      const withAgenda = await inspect(
        (await exportBoard(fakeApi(scene).api, 'pdf', { agenda: true }, null, { page }))!,
      );
      expect(withAgenda.pages).toBe(2);
      expect(withAgenda.text).toContain('/Title (Agenda)');
    });

    it('is made of a scene without a board', async () => {
      const pdf = await pdfOfScene(serializeAsJSON([rect('a')], {}, {}, 'local'));

      expect(pdf?.type).toBe('application/pdf');
    });

    describe('of a board with frames (#726)', () => {
      function frameWith(id: string, name: string, x: number, y: number): ExcalidrawElement[] {
        const [frame] = convertToExcalidrawElements([
          { type: 'frame', x, y, width: 200, height: 150, name, children: [] },
        ]);
        const inside = { ...rect(`${id}-shape`, x + 20, y + 20, 40), frameId: id };
        return [{ ...frame, id }, inside];
      }

      const framed = [
        ...frameWith('f2', 'Page 2', 400, 0),
        ...frameWith('f1', 'Page 1', 0, 0),
        rect('loose', 900, 900),
      ];

      it('makes the SVG of every frame without fonts', async () => {
        vi.mocked(exportToSvg).mockClear();

        await exportBoard(
          fakeApi([...frameWith('f1', 'One', 0, 0), ...frameWith('f2', 'Two', 400, 0)]).api,
          'pdf',
        );

        const withoutFonts = expect.objectContaining({ skipInliningFonts: true });
        expect(vi.mocked(exportToSvg).mock.calls).toEqual([[withoutFonts], [withoutFonts]]);
      });

      it('is one page per frame, in the order of their names, whatever the order in the scene', async () => {
        const pdf = await inspect((await exportBoard(fakeApi(framed).api, 'pdf'))!);

        expect(pdf.pages).toBe(2);
        expect(pdf.text.indexOf('/Title (Page 1)')).toBeGreaterThan(-1);
        expect(pdf.text.indexOf('/Title (Page 1)')).toBeLessThan(
          pdf.text.indexOf('/Title (Page 2)'),
        );
      });

      it('is the whole board on one page when asked to', async () => {
        const pdf = await inspect(
          (await exportBoard(fakeApi(framed).api, 'pdf', { pdfPages: 'whole' }))!,
        );

        expect(pdf.pages).toBe(1);
      });

      it('makes pages of the selected frames only when the selection holds frames', async () => {
        const pdf = await inspect(
          (await exportBoard(fakeApi(framed, { f2: true }).api, 'pdf', { selectionOnly: true }))!,
        );

        expect(pdf.pages).toBe(1);
        expect(pdf.text).toContain('/Title (Page 2)');
        expect(pdf.text).not.toContain('/Title (Page 1)');
      });

      it('keeps a board without frames on one page', async () => {
        expect((await inspect((await exportBoard(fakeApi(scene).api, 'pdf'))!)).pages).toBe(1);
      });

      it('takes the page format and orientation of the options', async () => {
        const pdf = await inspect(
          (await exportBoard(fakeApi(framed).api, 'pdf', {
            pageFormat: 'a4',
            orientation: 'portrait',
          }))!,
        );

        expect(pdf.width).toBeCloseTo(595.28, 0);
        expect(pdf.height).toBeCloseTo(841.89, 0);
      });
    });

    it('answers null for an empty board and for an empty selection', async () => {
      expect(await exportBoard(fakeApi([]).api, 'pdf')).toBeNull();
      expect(await exportBoard(fakeApi(scene, {}).api, 'pdf', { selectionOnly: true })).toBeNull();
    });

    it('makes the page as large as what is exported: the selection is a smaller page than the board', async () => {
      const far = [rect('near', 0, 0, 100), rect('far', 2000, 1000, 100)];

      const whole = await inspect((await exportBoard(fakeApi(far).api, 'pdf'))!);
      const selection = await inspect(
        (await exportBoard(fakeApi(far, { near: true }).api, 'pdf', { selectionOnly: true }))!,
      );

      expect(selection.width).toBeLessThan(whole.width);
      expect(selection.height).toBeLessThan(whole.height);
      expect(selection.pages).toBe(1);
    });

    it('keeps the text of a labeled shape as text in the built-in font', async () => {
      const blob = (await exportBoard(fakeApi(labeled('card')).api, 'pdf'))!;

      expect((await inspect(blob)).text).toContain('/BaseFont /Helvetica');
    });
  });

  it('leaves deleted elements out', async () => {
    const dead = { ...rect('dead'), isDeleted: true } as ExcalidrawElement;

    const json = JSON.parse(
      await (await exportBoard(fakeApi([rect('a'), dead]).api, 'excalidraw'))!.text(),
    );

    expect(json.elements.map((e: ExcalidrawElement) => e.id)).toEqual(['a']);
  });
});

describe('the thumbnail (#729)', () => {
  it('has the size of the card picture', () => {
    expect([THUMBNAIL_WIDTH, THUMBNAIL_HEIGHT]).toEqual([480, 300]);
  });

  it('fits content as large as the box allows, centered, with its proportions', () => {
    expect(fitInto({ width: 960, height: 300 })).toEqual({ x: 0, y: 75, width: 480, height: 150 });
    expect(fitInto({ width: 300, height: 900 })).toEqual({ x: 190, y: 0, width: 100, height: 300 });
  });

  it('does not enlarge small content by more than twice', () => {
    expect(fitInto({ width: 50, height: 50 })).toEqual({ x: 190, y: 100, width: 100, height: 100 });
  });

  it('is null for an empty board', async () => {
    expect(await exportThumbnail(fakeApi([]).api)).toBeNull();
  });
});

describe('importFile', () => {
  const file = (els: ExcalidrawElement[]) =>
    new Blob([serializeAsJSON(els, {}, {}, 'local')], { type: 'application/json' });

  it('replaces the board and answers how many elements the file has', async () => {
    const { api, updateScene, scrollToContent } = fakeApi([rect('old')]);

    const count = await importFile(api, file([rect('x'), rect('y')]));

    expect(count).toBe(2);
    const scene = updateScene.mock.calls[0][0].elements as ExcalidrawElement[];
    expect(scene.find((e) => e.id === 'old')?.isDeleted).toBe(true);
    expect(scene.filter((e) => !e.isDeleted).map((e) => e.id)).toEqual(['x', 'y']);
    expect(scrollToContent).toHaveBeenCalledOnce();
  });

  it('does not touch the board when the file is not an Excalidraw file', async () => {
    const { api, updateScene } = fakeApi([rect('old')]);

    await expect(importFile(api, new Blob(['{"hello": "world"}']))).rejects.toThrow(
      'This is not an Excalidraw file.',
    );
    await expect(importFile(api, new Blob(['not json at all']))).rejects.toThrow(
      'This is not an Excalidraw file.',
    );
    expect(updateScene).not.toHaveBeenCalled();
  });

  it('clears the board for an empty file without scrolling anywhere', async () => {
    const { api, updateScene, scrollToContent } = fakeApi([rect('old')]);

    expect(await importFile(api, file([]))).toBe(0);

    expect(updateScene.mock.calls[0][0].elements[0].isDeleted).toBe(true);
    expect(scrollToContent).not.toHaveBeenCalled();
  });
});

describe('cloneForInsertion', () => {
  const center = { x: 500, y: 300 };

  it('gives every element a new id and keeps the text bound to its container', () => {
    const note = labeled('n');

    const [shape, text] = cloneForInsertion(note, center) as unknown as [
      { id: string; boundElements: { id: string }[] },
      { id: string; containerId: string },
    ];

    expect(shape.id).not.toBe('n');
    expect(text.id).not.toBe('n-text');
    expect(text.containerId).toBe(shape.id);
    expect(shape.boundElements).toEqual([{ type: 'text', id: text.id }]);
  });

  it('moves the elements so that their bounding box is centered on the given point', () => {
    const [a, b] = cloneForInsertion([rect('a', 0, 0, 100), rect('b', 200, 100, 100)], center);

    // The box spans 0..300 x 0..200: its middle is (150, 100).
    expect([a.x, a.y]).toEqual([350, 200]);
    expect([b.x, b.y]).toEqual([550, 300]);
  });

  it('points arrows and groups at the new ids, and leaves no reference to the old ones', () => {
    const [a, b] = [rect('a'), rect('b', 100)] as unknown as Record<string, unknown>[];
    a['groupIds'] = ['g'];
    b['groupIds'] = ['g'];
    const [base] = convertToExcalidrawElements([
      {
        type: 'arrow',
        x: 0,
        y: 0,
        points: [
          [0, 0],
          [50, 0],
        ],
      },
    ]);
    const arrow = {
      ...base,
      id: 'arrow',
      startBinding: { elementId: 'a', focus: 0, gap: 1 },
      endBinding: { elementId: 'gone', focus: 0, gap: 1 },
    } as unknown as ExcalidrawElement;

    const [ca, cb, carrow] = cloneForInsertion(
      [a, b, arrow] as unknown as ExcalidrawElement[],
      center,
    ) as unknown as Record<string, any>[]; // eslint-disable-line

    expect(carrow['startBinding'].elementId).toBe(ca['id']);
    expect(carrow['endBinding']).toBeNull(); // its target is not part of the scene
    expect(ca['groupIds']).toEqual(cb['groupIds']);
    expect(ca['groupIds'][0]).not.toBe('g');
  });

  it('makes different ids for every insertion of the same scene', () => {
    const scene = labeled('n');

    const first = cloneForInsertion(scene, center).map((e) => e.id);
    const second = cloneForInsertion(scene, center).map((e) => e.id);

    expect(new Set([...first, ...second]).size).toBe(4);
  });
});

describe('insertFile', () => {
  const file = (els: readonly ExcalidrawElement[]) =>
    new Blob([serializeAsJSON(els, {}, {}, 'local')], { type: 'application/json' });
  const center = { x: 1000 / 2 / 2 + 100, y: 600 / 2 / 2 + 50 }; // the view's middle in scene coordinates

  it('keeps what is on the board and adds the new elements with fresh ids around the view center', async () => {
    const existing = rect('old', 0, 0, 10);
    const { api, updateScene } = fakeApi([existing]);

    const count = await insertFile(api, file([rect('x', 0, 0, 40), rect('y', 60, 0, 40)]));

    expect(count).toBe(2);
    const call = updateScene.mock.calls[0][0];
    const scene = call.elements as ExcalidrawElement[];
    expect(scene[0]).toBe(existing);
    const added = scene.slice(1);
    expect(added.map((e) => e.id)).not.toContain('x');
    expect(added.map((e) => e.id)).not.toContain('y');
    // 100 wide, 40 high: centered on the view
    expect(added[0].x).toBe(center.x - 50);
    expect(added[0].y).toBe(center.y - 20);
    expect(Object.keys(call.appState.selectedElementIds).sort()).toEqual(
      added.map((e) => e.id).sort(),
    );
  });

  it('puts it beside the content, tops aligned, without an overlap, and moves the view there', async () => {
    const content = [rect('a', -500, 40, 100), rect('b', 300, -20, 200)]; // right edge 500, top -20
    const deleted = { ...rect('gone', 9000, -9000, 10), isDeleted: true };
    const { api, updateScene, scrollToContent } = fakeApi([...content, deleted]);

    await insertFile(api, file([rect('x', 0, 0, 40), rect('y', 60, 0, 40)]), { beside: true });

    const scene = updateScene.mock.calls[0][0].elements as ExcalidrawElement[];
    expect(scene.slice(0, 3)).toEqual([...content, deleted]); // what was there keeps its place
    const added = scene.slice(3);
    expect(Math.min(...added.map((e) => e.x))).toBe(500 + BESIDE_GAP);
    expect(Math.min(...added.map((e) => e.y))).toBe(-20);
    expect(scrollToContent).toHaveBeenCalledWith(added, { fitToViewport: true, animate: false });
    expect(updateScene).toHaveBeenCalledOnce();
    expect(updateScene.mock.calls[0][0].captureUpdate).toBe('IMMEDIATELY');
  });

  it('puts it around the view center when there is nothing to be beside any more', async () => {
    const { api, updateScene, scrollToContent } = fakeApi([{ ...rect('gone'), isDeleted: true }]);

    await insertFile(api, file([rect('x', 0, 0, 40)]), { beside: true });

    const [, added] = updateScene.mock.calls[0][0].elements as ExcalidrawElement[];
    expect([added.x, added.y]).toEqual([center.x - 20, center.y - 20]);
    expect(scrollToContent).not.toHaveBeenCalled();
  });

  it('is one undo step: a single scene update that is recorded', async () => {
    const { api, updateScene } = fakeApi([]);

    await insertFile(api, file([rect('x')]));

    expect(updateScene).toHaveBeenCalledOnce();
    expect(updateScene.mock.calls[0][0].captureUpdate).toBe('IMMEDIATELY');
  });

  it('works with real sticky notes and selects the cards, not their texts', async () => {
    const note = createStickyNote(STICKY_COLORS[0], { x: 0, y: 0 });
    const { api, updateScene } = fakeApi([...createStickyNote(STICKY_COLORS[1], { x: 0, y: 0 })]);

    expect(await insertFile(api, file(note))).toBe(2);

    const call = updateScene.mock.calls[0][0];
    const added = (call.elements as ExcalidrawElement[]).slice(2);
    const [card, text] = added as unknown as [{ id: string }, { containerId: string }];
    expect(text.containerId).toBe(card.id);
    expect(Object.keys(call.appState.selectedElementIds)).toEqual([card.id]);
  });

  it('does not touch the board when the file is not an Excalidraw file or has no elements', async () => {
    const { api, updateScene } = fakeApi([rect('old')]);

    await expect(insertFile(api, new Blob(['nope']))).rejects.toThrow(
      'This is not an Excalidraw file.',
    );
    expect(await insertFile(api, file([]))).toBe(0);
    expect(updateScene).not.toHaveBeenCalled();
  });
});

describe('clearScene', () => {
  it('marks every live element as deleted with a newer version and drops none', () => {
    const live = rect('a');
    const gone = { ...rect('b'), isDeleted: true } as ExcalidrawElement;

    const cleared = clearScene([live, gone]);

    expect(cleared.map((e) => e.id)).toEqual(['a', 'b']);
    expect(cleared.every((e) => e.isDeleted)).toBe(true);
    expect(cleared[0].version).toBe(live.version + 1);
    expect(cleared[0].versionNonce).not.toBe(live.versionNonce);
    expect(cleared[1]).toBe(gone); // an existing tombstone is kept as it is
  });

  it('is an empty list for an empty scene', () => {
    expect(clearScene([])).toEqual([]);
  });
});

describe('importCsvNotes', () => {
  it('adds one note per row around the view middle in one undo step, keeping the board', async () => {
    const { api, updateScene } = fakeApi([rect('old')]);

    const count = await importCsvNotes(api, new Blob(['Text,Color\nA,red\nB,blue\n']));

    expect(count).toBe(2);
    expect(updateScene).toHaveBeenCalledOnce();
    const call = updateScene.mock.calls[0][0];
    expect(call.captureUpdate).toBe('IMMEDIATELY');
    const scene = call.elements as ExcalidrawElement[];
    expect(scene[0].id).toBe('old');
    expect(scene.filter((e) => e.type === 'rectangle')).toHaveLength(3);
    expect(Object.keys(call.appState.selectedElementIds)).toHaveLength(2);
    // view middle: 1000 / 2 / 2 + 100 = 350, 600 / 2 / 2 + 50 = 200
    const notes = scene.filter((e) => e.type === 'rectangle' && e.id !== 'old');
    const midX = notes.reduce((sum, e) => sum + e.x + e.width / 2, 0) / notes.length;
    expect(midX).toBeCloseTo(350);
  });

  it('rejects a file it does not know and leaves the board alone', async () => {
    const { api, updateScene } = fakeApi([]);
    await expect(importCsvNotes(api, new Blob(['a,b\n1,2']))).rejects.toMatchObject({
      code: 'unknown',
    });
    expect(updateScene).not.toHaveBeenCalled();
  });
});
