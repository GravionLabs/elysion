/** An element of a scene as it comes in: any value can be missing or wrong. */
export type RawElement = Readonly<Record<string, unknown>> & { readonly id: string };

function isRecord(value: unknown): value is Readonly<Record<string, unknown>> {
  return typeof value === 'object' && value !== null;
}

function isLive(value: unknown): value is RawElement {
  return isRecord(value) && typeof value['id'] === 'string' && value['isDeleted'] !== true;
}

/** The elements that are on the board. One without an id is left out: nothing could refer to it. */
export function liveElements(scene: unknown): RawElement[] {
  const elements = isRecord(scene) ? scene['elements'] : undefined;
  return Array.isArray(elements) ? elements.filter(isLive) : [];
}

export function customValue(element: RawElement, key: string): unknown {
  const customData = element['customData'];
  return isRecord(customData) ? customData[key] : undefined;
}

/** The text as it was written. `text` also has the line breaks the canvas added, so it is only the second choice. */
export function writtenText(element: RawElement): string {
  const text = [element['originalText'], element['text']].find(
    (value) => typeof value === 'string',
  );
  return text ?? '';
}
