import {
  CaptureUpdateAction,
  exportToBlob,
  exportToCanvas,
  exportToSvg,
  getCommonBounds,
  loadFromBlob,
  serializeAsJSON,
} from '@excalidraw/excalidraw';
import type {
  ExcalidrawElement,
  ExcalidrawFrameLikeElement,
  NonDeletedExcalidrawElement,
} from '@excalidraw/excalidraw/element/types';
import type { AppState, BinaryFiles, ExcalidrawImperativeAPI } from '@excalidraw/excalidraw/types';
import { CanvasError } from './canvas-error';
import { VIEW_BACKGROUND_COLOR } from './element-style';
import { framesInOrder, type ExportOptions } from './export-options';
import { recolor, sceneToStored, storedToScene } from './sticky-dark';
import { svgsToPdf, type PdfAppendix, type PdfTextPage } from './pdf';
import { AGENDA_FILE_KEY } from './facilitation/agenda';
import { layoutNotes, parseStickyCsv } from './csv-import';

export type ExportFormat = 'png' | 'svg' | 'excalidraw' | 'pdf';
export type { ExportOptions } from './export-options';

/** The size of a board's preview picture (the image on its card, #729). */
export const THUMBNAIL_WIDTH = 480;
export const THUMBNAIL_HEIGHT = 300;

/**
 * Where content of a given size goes in a box of the thumbnail's size: as large as fits, its proportions kept, centered.
 * Content that is smaller than the box is not enlarged beyond twice its size (a single small note is not a poster).
 */
export function fitInto(
  content: { width: number; height: number },
  box: { width: number; height: number } = { width: THUMBNAIL_WIDTH, height: THUMBNAIL_HEIGHT },
): { x: number; y: number; width: number; height: number } {
  const scale = Math.min(box.width / content.width, box.height / content.height, 2);
  const width = content.width * scale;
  const height = content.height * scale;
  return { x: (box.width - width) / 2, y: (box.height - height) / 2, width, height };
}

/**
 * The whole board as a picture of {@link THUMBNAIL_WIDTH} by {@link THUMBNAIL_HEIGHT} pixels, always in the light theme on the
 * board's color (whatever the screen shows), or `null` for an empty board. The grid is not in it: the canvas does not draw it.
 */
export async function exportThumbnail(api: ExcalidrawImperativeAPI): Promise<Blob | null> {
  return thumbnailOf(api.getSceneElements(), api.getAppState(), api.getFiles());
}

/**
 * The preview picture of a template: the text of an `.excalidraw` file drawn like a board's thumbnail (#953). `null` for a scene
 * without live elements or a text that is not one. The scene's elements are in their stored colors, which is what `thumbnailOf` wants.
 */
export async function thumbnailOfScene(scene: string): Promise<Blob | null> {
  const parsed = parseScene(scene);
  return parsed ? thumbnailOf(parsed.elements, {}, parsed.files) : null;
}

/**
 * A scene (a template's) as the PDF its board would be, without a board: nothing is written anywhere. `null` for a scene
 * without live elements or a text that is not one.
 */
export async function pdfOfScene(scene: string, options: ExportOptions = {}): Promise<Blob | null> {
  const parsed = parseScene(scene);
  if (!parsed) return null;
  // All that `exportBoard` reads from a canvas.
  const api = {
    getAppState: () => ({ selectedElementIds: {} }),
    getSceneElements: () => parsed.elements,
    getFiles: () => parsed.files,
  } as unknown as ExcalidrawImperativeAPI;
  return exportBoard(api, 'pdf', options);
}

/** The live elements and the files of the text of an `.excalidraw` file, or `null` for a text that is not one. */
function parseScene(
  scene: string,
): { elements: NonDeletedExcalidrawElement[]; files: BinaryFiles } | null {
  let parsed: { elements?: unknown; files?: unknown };
  try {
    parsed = JSON.parse(scene) as { elements?: unknown; files?: unknown };
  } catch {
    return null;
  }
  if (!Array.isArray(parsed.elements)) return null;
  const elements = (parsed.elements as ExcalidrawElement[]).filter(
    (element) => !element.isDeleted,
  ) as NonDeletedExcalidrawElement[];
  return { elements, files: (parsed.files ?? {}) as BinaryFiles };
}

/**
 * The thumbnail of some elements (the scene, or a stored version of the board, #846): the same picture whatever the source.
 * `elements` are in their stored colors; deleted ones are not drawn.
 */
export async function thumbnailOf(
  elements: readonly NonDeletedExcalidrawElement[],
  appState: Partial<AppState>,
  files: BinaryFiles,
): Promise<Blob | null> {
  if (elements.length === 0) return null;
  const rendered = await exportToCanvas({
    elements: colorsForExport(elements, false),
    appState: {
      ...appState,
      viewBackgroundColor: VIEW_BACKGROUND_COLOR,
      exportBackground: false,
      exportWithDarkMode: false,
      exportScale: 1,
    },
    files,
    maxWidthOrHeight: THUMBNAIL_WIDTH * 2, // sharp enough to be scaled down
    exportPadding: 12,
  });
  const canvas = document.createElement('canvas');
  canvas.width = THUMBNAIL_WIDTH;
  canvas.height = THUMBNAIL_HEIGHT;
  const context = canvas.getContext('2d');
  if (!context) return null;
  context.fillStyle = VIEW_BACKGROUND_COLOR;
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.imageSmoothingQuality = 'high';
  const place = fitInto({ width: rendered.width, height: rendered.height });
  context.drawImage(rendered, place.x, place.y, place.width, place.height);
  return new Promise((resolve) => canvas.toBlob(resolve, 'image/png'));
}

/**
 * The elements as an export needs them (#737). The scene of a dark screen carries the sticky notes in the dark colors; a file, a
 * thumbnail and a light export want the stored ones, and only a dark export (the filter is applied to it) wants the dark ones, also
 * from a light screen.
 */
export function colorsForExport<T extends { backgroundColor?: string; strokeColor?: string }>(
  elements: readonly T[],
  dark: boolean,
): T[] {
  return recolor(elements, dark ? (color) => storedToScene(sceneToStored(color)) : sceneToStored);
}

/** The elements to export: everything, or the selected ones plus the text inside selected shapes. */
export function elementsToExport(
  elements: readonly NonDeletedExcalidrawElement[],
  selectedIds: Readonly<Record<string, boolean>> | null,
): readonly NonDeletedExcalidrawElement[] {
  if (!selectedIds) return elements;
  return elements.filter(
    (element) =>
      selectedIds[element.id] ||
      (element.type === 'text' && !!element.containerId && selectedIds[element.containerId]),
  );
}

const nonce = () => Math.floor(Math.random() * 2 ** 31);

/**
 * The scene after an import replaces the board: elements that are in the file take its version (made
 * newer than the current one, so the change wins), everything else that is live is tombstoned with
 * `isDeleted`, and new elements are added. Not simply the file's elements: the Yjs binding never
 * removes entries from the shared map, so an element that just vanished from the scene would be merged
 * back from it and stay on every other peer's board.
 */
export function replaceScene(
  existing: readonly ExcalidrawElement[],
  imported: readonly ExcalidrawElement[],
): ExcalidrawElement[] {
  const incoming = new Map(imported.map((element) => [element.id, element]));
  const next: ExcalidrawElement[] = [];
  for (const element of existing) {
    const replacement = incoming.get(element.id);
    if (replacement) {
      incoming.delete(element.id);
      next.push({
        ...replacement,
        version: Math.max(replacement.version, element.version + 1),
        versionNonce: nonce(),
        updated: Date.now(),
      });
    } else if (element.isDeleted) {
      next.push(element);
    } else {
      next.push({
        ...element,
        isDeleted: true,
        version: element.version + 1,
        versionNonce: nonce(),
        updated: Date.now(),
      });
    }
  }
  return [...next, ...incoming.values()];
}

/** The frames to make pages of: the frames of the board, or only those that are selected when the selection holds any. */
function framesToExport(
  elements: readonly NonDeletedExcalidrawElement[],
  selectedIds: Readonly<Record<string, boolean>> | null,
): ExcalidrawFrameLikeElement[] {
  const frames = elements.filter(
    (element): element is ExcalidrawFrameLikeElement =>
      element.type === 'frame' || element.type === 'magicframe',
  );
  const chosen = selectedIds ? frames.filter((frame) => selectedIds[frame.id]) : frames;
  return framesInOrder(chosen);
}

/** The board as a file in the chosen format, or `null` when there is nothing to export. */
export async function exportBoard(
  api: ExcalidrawImperativeAPI,
  format: ExportFormat,
  options: ExportOptions = {},
  /** Text pages for the end of a PDF (the comments, #733); only used when `options.comments` is on. */
  appendix?: PdfAppendix | null,
  /**
   * The agenda (#849): `page` is the first page of a PDF when `options.agenda` is on; `plan` goes into an `.excalidraw` file of
   * the whole board (a template carries it), under {@link AGENDA_FILE_KEY}.
   */
  agenda: { page?: PdfTextPage | null; plan?: readonly unknown[] } = {},
): Promise<Blob | null> {
  const { selectionOnly = false, background = true, theme = 'current', scale = 1 } = options;
  const appState = api.getAppState();
  const scene = api.getSceneElements();
  const selected = selectionOnly ? appState.selectedElementIds : null;
  const files = api.getFiles();
  // What you see, on its background: the current theme and view background are kept.
  const exportState = {
    ...appState,
    // The canvas itself is transparent (the board's color and grid are CSS), so the export brings the board's color.
    viewBackgroundColor: VIEW_BACKGROUND_COLOR,
    exportBackground: background,
    exportScale: scale,
    ...(theme === 'current' ? {} : { exportWithDarkMode: theme === 'dark' }),
  };
  // The notes in the colors of the export's theme, not of the screen's (a file always has the stored ones).
  const darkExport = format !== 'excalidraw' && exportState.exportWithDarkMode;
  const elements = colorsForExport(elementsToExport(scene, selected), darkExport);
  if (elements.length === 0) return null;
  const sceneForExport = colorsForExport(scene, darkExport);

  switch (format) {
    case 'png':
      return exportToBlob({ elements, appState: exportState, files, mimeType: 'image/png' });
    case 'svg': {
      const svg = await exportToSvg({ elements, appState: exportState, files });
      return new Blob([new XMLSerializer().serializeToString(svg)], { type: 'image/svg+xml' });
    }
    case 'pdf': {
      // The PDF sets all text in Helvetica, so no font goes into the SVG. Embedding them also subsets them, which needs
      // `eval`: the CSP of the app forbids it and the browser reports a violation.
      const svgOf = (source: Parameters<typeof exportToSvg>[0]) =>
        exportToSvg({ ...source, skipInliningFonts: true });
      const layout = { format: options.pageFormat, orientation: options.orientation };
      // A board with frames is a document: one page per frame, in the order of their names or their places, each with its
      // name as a title. A selection that holds frames makes pages of those; anything else is one page, as before.
      const frames = options.pdfPages === 'whole' ? [] : framesToExport(sceneForExport, selected);
      if (frames.length === 0) {
        return svgsToPdf(
          [{ svg: await svgOf({ elements, appState: exportState, files }) }],
          layout,
          options.comments ? appendix : null,
          options.agenda ? agenda.page : null,
        );
      }
      const pages = [];
      for (const [index, frame] of frames.entries()) {
        pages.push({
          title: frame.name?.trim() || `${index + 1}`,
          svg: await svgOf({
            elements: sceneForExport,
            appState: exportState,
            files,
            exportingFrame: frame,
          }),
        });
      }
      return svgsToPdf(
        pages,
        layout,
        options.comments ? appendix : null,
        options.agenda ? agenda.page : null,
      );
    }
    case 'excalidraw': {
      let json = serializeAsJSON(
        elements,
        { ...appState, viewBackgroundColor: VIEW_BACKGROUND_COLOR },
        files,
        'local',
      );
      // The board's agenda travels with the whole board (a template), not with a selection.
      if (!selectionOnly && agenda.plan && agenda.plan.length > 0) {
        json = JSON.stringify(
          { ...(JSON.parse(json) as object), [AGENDA_FILE_KEY]: agenda.plan },
          null,
          2,
        );
      }
      return new Blob([json], { type: 'application/json' });
    }
  }
}

/** Replaces the board with the contents of an .excalidraw file; returns how many elements it has. */
export async function importFile(api: ExcalidrawImperativeAPI, file: Blob): Promise<number> {
  let data;
  try {
    data = await loadFromBlob(file, null, null);
  } catch {
    throw new CanvasError((t) => t.errorNotExcalidraw);
  }

  const imported = data.elements.filter((element) => !element.isDeleted);
  api.addFiles(Object.values(data.files ?? {}));
  api.updateScene({
    elements: replaceScene(api.getSceneElementsIncludingDeleted(), imported),
    captureUpdate: CaptureUpdateAction.IMMEDIATELY,
  });
  if (imported.length > 0) {
    api.scrollToContent(imported, { fitToViewport: true, animate: false });
  }
  return imported.length;
}

const freshId = () => crypto.randomUUID();

/**
 * Copies of `elements` that can be added to a board next to what is already there: every element gets a new id,
 * and everything that points at an id (a text's container, a shape's bound texts and arrows, an arrow's ends,
 * groups, frames) points at the new one, so the copies are consistent among themselves and share nothing with
 * the original or with a second insertion of the same scene. They are moved so that their bounding box is
 * centered on `center`. `newId` names the elements (and groups) in their order; a predictable one gives the same
 * scene the same ids every time.
 */
export function cloneForInsertion(
  elements: readonly ExcalidrawElement[],
  center: { x: number; y: number },
  newId: () => string = freshId,
): ExcalidrawElement[] {
  const ids = new Map(elements.map((element) => [element.id, newId()]));
  const groups = new Map<string, string>();
  const mapId = (id: string | null | undefined) => (id ? (ids.get(id) ?? null) : null);
  const mapGroup = (id: string) => {
    const mapped = groups.get(id) ?? newId();
    groups.set(id, mapped);
    return mapped;
  };

  const [minX, minY, maxX, maxY] = getCommonBounds(elements);
  const dx = center.x - (minX + maxX) / 2;
  const dy = center.y - (minY + maxY) / 2;

  return elements.map((element) => {
    const copy: Record<string, unknown> = {
      ...element,
      id: ids.get(element.id),
      x: element.x + dx,
      y: element.y + dy,
      seed: nonce(),
      version: 1,
      versionNonce: nonce(),
      updated: Date.now(),
      index: null, // placed on top by the scene, not at the index of the file it came from
      groupIds: element.groupIds.map(mapGroup),
      frameId: mapId(element.frameId),
      boundElements: element.boundElements
        ? element.boundElements.flatMap((bound) => {
            const id = mapId(bound.id);
            return id ? [{ ...bound, id }] : [];
          })
        : null,
    };
    if ('containerId' in element) copy['containerId'] = mapId(element.containerId);
    for (const end of ['startBinding', 'endBinding'] as const) {
      const binding = (element as unknown as Record<string, { elementId: string } | null>)[end];
      if (binding) {
        const elementId = mapId(binding.elementId);
        copy[end] = elementId ? { ...binding, elementId } : null;
      }
    }
    return copy as unknown as ExcalidrawElement;
  });
}

/** The space between the content of the board and what is added beside it. */
export const BESIDE_GAP = 200;

export interface InsertOptions {
  /**
   * To the right of everything on the board, top edges aligned, instead of around the middle of the view; the view moves
   * there. On an empty board there is nothing to be beside, so it goes around the middle as without the option.
   */
  beside?: boolean;
}

/** Where the middle of `added` goes so that it starts {@link BESIDE_GAP} to the right of `existing`, at its top. */
function centerBeside(
  existing: readonly ExcalidrawElement[],
  added: readonly ExcalidrawElement[],
): { x: number; y: number } {
  const [, top, right] = getCommonBounds(existing);
  const [minX, minY, maxX, maxY] = getCommonBounds(added);
  return { x: right + BESIDE_GAP + (maxX - minX) / 2, y: top + (maxY - minY) / 2 };
}

/**
 * Adds the contents of an .excalidraw file to the board, around the middle of what the user sees (or beside the content,
 * see {@link InsertOptions}), and selects them; what is on the board stays. One undo step. Resolves with the number of
 * elements added.
 */
export async function insertFile(
  api: ExcalidrawImperativeAPI,
  file: Blob,
  options: InsertOptions = {},
): Promise<number> {
  let data;
  try {
    data = await loadFromBlob(file, null, null);
  } catch {
    throw new CanvasError((t) => t.errorNotExcalidraw);
  }
  const scene = data.elements.filter((element) => !element.isDeleted);
  if (scene.length === 0) return 0;

  const { scrollX, scrollY, zoom, width, height } = api.getAppState();
  // Read after the file: the board as it is now, which others may have filled or emptied meanwhile.
  const existing = options.beside ? api.getSceneElements() : [];
  const center =
    existing.length > 0
      ? centerBeside(existing, scene)
      : { x: width / 2 / zoom.value - scrollX, y: height / 2 / zoom.value - scrollY };
  const added = cloneForInsertion(scene, center);

  api.addFiles(Object.values(data.files ?? {}));
  api.updateScene({
    elements: [...api.getSceneElementsIncludingDeleted(), ...added],
    appState: {
      // The shapes, not the texts inside them: those are selected through their container.
      selectedElementIds: Object.fromEntries(
        added
          .filter(
            (element) =>
              !(element.type === 'text' && (element as { containerId?: string }).containerId),
          )
          .map((element) => [element.id, true]),
      ),
    },
    captureUpdate: CaptureUpdateAction.IMMEDIATELY,
  });
  if (existing.length > 0) {
    api.scrollToContent(added, { fitToViewport: true, animate: false });
  }
  return added.length;
}

/**
 * Puts one sticky note per row of a Miro / Mural / plain CSV on the board (#958), in a grid around the middle of the view,
 * selected, in one undo step. Rejects with a `CsvImportError` for an unknown header, an empty file or more than 500 notes.
 */
export async function importCsvNotes(api: ExcalidrawImperativeAPI, file: Blob): Promise<number> {
  const { notes } = parseStickyCsv(await file.text());
  const { scrollX, scrollY, zoom, width, height } = api.getAppState();
  const added = layoutNotes(notes, {
    x: width / 2 / zoom.value - scrollX,
    y: height / 2 / zoom.value - scrollY,
  });
  api.updateScene({
    elements: [...api.getSceneElementsIncludingDeleted(), ...added],
    appState: {
      selectedElementIds: Object.fromEntries(
        added.filter((element) => element.type !== 'text').map((element) => [element.id, true]),
      ),
    },
    captureUpdate: CaptureUpdateAction.IMMEDIATELY,
  });
  return notes.length;
}

/**
 * The scene after "clear canvas": every live element is marked deleted with a newer version, none is dropped. The
 * Yjs binding never removes entries from the shared map, so an element that just vanished from the scene would be
 * merged back from it and stay on every other peer's board (see `replaceScene`).
 */
export function clearScene(existing: readonly ExcalidrawElement[]): ExcalidrawElement[] {
  return existing.map((element) =>
    element.isDeleted
      ? element
      : {
          ...element,
          isDeleted: true,
          version: element.version + 1,
          versionNonce: nonce(),
          updated: Date.now(),
        },
  );
}
