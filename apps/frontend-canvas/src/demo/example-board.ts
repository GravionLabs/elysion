/** The board a visitor finds on the first visit, as the text of an `.excalidraw` file. */
import { convertToExcalidrawElements, getCommonBounds } from '@excalidraw/excalidraw';
import type { ExcalidrawElement } from '@excalidraw/excalidraw/element/types';
import { cloneForInsertion } from '../board-io';
import { createConnector } from '../connector';
import type { Locale } from '../i18n';
import { borderColor, createStickyNote, STICKY_COLORS } from '../sticky-note';

const TEXTS = {
  en: {
    intro:
      'Welcome to the Elysion whiteboard demo.\nMove things, draw, start a timer or a vote above.\nOpen a second tab to see it live.',
    notes: ['Collect ideas', 'Vote on them', 'Plan the next step'],
    start: 'Start',
    decide: 'Good?',
    done: 'Done',
  },
  de: {
    intro:
      'Willkommen in der Demo des Elysion-Whiteboards.\nVerschiebe, zeichne, starte oben Timer oder Abstimmung.\nEin zweiter Tab zeigt alles live.',
    notes: ['Ideen sammeln', 'Darüber abstimmen', 'Nächsten Schritt planen'],
    start: 'Start',
    decide: 'Gut?',
    done: 'Fertig',
  },
} satisfies Record<Locale, unknown>;

const NOTE_COLORS = [STICKY_COLORS[0], STICKY_COLORS[5], STICKY_COLORS[7]];

/**
 * The same ids in every call: two tabs that seed at the same time put the same elements on the board, which merge,
 * instead of a second copy of the example.
 */
export function exampleElements(locale: Locale): readonly ExcalidrawElement[] {
  const texts = TEXTS[locale];
  const notes = texts.notes.flatMap((text, i) =>
    createStickyNote(NOTE_COLORS[i] ?? STICKY_COLORS[0], { x: 100 + i * 260, y: 220 }, text),
  );
  const shape = (
    type: 'rectangle' | 'ellipse' | 'diamond',
    x: number,
    text: string,
    color: (typeof STICKY_COLORS)[number],
  ) =>
    ({
      type,
      x,
      y: 170,
      width: 160,
      height: 100,
      strokeColor: borderColor(color),
      strokeWidth: 1,
      roughness: 0,
      label: { text, fontSize: 20, fontFamily: 2 },
    }) as const;
  const others = convertToExcalidrawElements([
    { type: 'text', x: 0, y: 0, text: texts.intro, fontSize: 20, fontFamily: 2 },
    shape('ellipse', 820, texts.start, STICKY_COLORS[6]),
    shape('diamond', 1060, texts.decide, STICKY_COLORS[1]),
    shape('rectangle', 1300, texts.done, STICKY_COLORS[4]),
  ]);

  let elements: readonly ExcalidrawElement[] = [...others, ...notes];
  const shapes = ['ellipse', 'diamond', 'rectangle'].map((type) =>
    others.find((element) => element.type === type),
  );
  for (let i = 0; i + 1 < shapes.length; i++) {
    const source = shapes[i];
    const target = shapes[i + 1];
    if (!source || !target) continue;
    const { arrow, updated } = createConnector(elements, source.id, target.id);
    const changed = new Map(updated.map((element) => [element.id, element]));
    elements = [...elements.map((element) => changed.get(element.id) ?? element), arrow];
  }
  const [minX, minY, maxX, maxY] = getCommonBounds(elements);
  let next = 0;
  // Where they already are: only the ids change.
  return cloneForInsertion(
    elements,
    { x: (minX + maxX) / 2, y: (minY + maxY) / 2 },
    () => `example-${next++}`,
  );
}

export function exampleScene(locale: Locale): Blob {
  return new Blob(
    [
      JSON.stringify({
        type: 'excalidraw',
        version: 2,
        elements: exampleElements(locale),
        appState: {},
        files: {},
      }),
    ],
    { type: 'application/json' },
  );
}
