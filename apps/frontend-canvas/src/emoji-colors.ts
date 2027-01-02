import { isOnlyEmoji } from './emoji-text';

/**
 * Emoji in their own colors in the dark theme (#1370). `vite-plugin-excalidraw-emoji.ts` makes the library call these functions.
 *
 * The dark theme filters the whole canvas (`invert(93%) hue-rotate(180deg)`). A counter filter, as the library has for images,
 * cannot bring an emoji back: a channel would have to be above 1, and the yellow `#facc15` comes out as the salmon `#e5b78f`. So
 * on the screen the emoji are drawn on a canvas of their own *below* the library's, which has no filter, and their shape is cut
 * out of the library's canvas. What lies above an emoji is drawn over the hole later and covers it as always.
 *
 * Exports have one picture: there the filter is left out for the emoji.
 */
interface SceneElement {
  type: string;
  text?: string;
}

interface FrameClip {
  width: number;
  height: number;
  radius: number;
  transform: DOMMatrix;
}

interface Layer {
  context: CanvasRenderingContext2D;
  /** The frame that the library's canvas is clipped to for the element being drawn: this canvas needs the same clip. */
  clip: FrameClip | null;
}

const layers = new WeakMap<HTMLCanvasElement, Layer>();

const isEmoji = (element: SceneElement): boolean =>
  element.type === 'text' && isOnlyEmoji(element.text ?? '');

/** The canvas for the emoji below the board's canvas, made for the first emoji; `null` for any other canvas. */
function layerBelow(canvas: HTMLCanvasElement): Layer | null {
  if (!canvas.classList.contains('static') || !canvas.parentElement) return null;
  let layer = layers.get(canvas);
  if (!layer) {
    const context = document.createElement('canvas').getContext('2d');
    if (!context) return null;
    context.canvas.className = 'excalidraw__canvas elysion-emoji-layer';
    context.canvas.setAttribute('aria-hidden', 'true');
    context.canvas.style.filter = 'none';
    layer = { context, clip: null };
    layers.set(canvas, layer);
    fit(layer, canvas);
  }
  if (layer.context.canvas.nextSibling !== canvas) canvas.before(layer.context.canvas);
  return layer;
}

function fit({ context: { canvas: own } }: Layer, canvas: HTMLCanvasElement): void {
  if (own.width !== canvas.width) own.width = canvas.width;
  if (own.height !== canvas.height) own.height = canvas.height;
  own.style.width = canvas.style.width;
  own.style.height = canvas.style.height;
}

/** Called before the library draws a canvas anew: the emoji of the last drawing go. */
export function clearEmojiLayer(context: CanvasRenderingContext2D): CanvasRenderingContext2D {
  const layer = layers.get(context.canvas);
  if (layer) {
    fit(layer, context.canvas);
    layer.clip = null;
    layer.context.clearRect(0, 0, context.canvas.width, context.canvas.height);
  }
  return context;
}

/**
 * Called before the library draws an element: the clip of the one before is gone. Whether this one gets a clip is the library's
 * decision, not that of its `frameId`: an element that is dragged out of its frame has none.
 */
export function startElement(context: CanvasRenderingContext2D): CanvasRenderingContext2D {
  const layer = layers.get(context.canvas);
  if (layer) layer.clip = null;
  return context;
}

/** The path of a frame that the library is about to clip to, which is kept for the element it draws next. */
export function frameClipPath(
  context: CanvasRenderingContext2D,
  frame: { width: number; height: number },
  radius: number,
): void {
  context.roundRect(0, 0, frame.width, frame.height, radius);
  if (!context.canvas.closest('.theme--dark')) return;
  const layer = layerBelow(context.canvas);
  if (!layer) return;
  const { width, height } = frame;
  layer.clip = { width, height, radius, transform: context.getTransform() };
}

/** Instead of the library's `context.drawImage` of an element's picture. */
export function drawElementImage(
  context: CanvasRenderingContext2D,
  element: SceneElement,
  appState: { theme: string },
  image: HTMLCanvasElement,
  ...place: [x: number, y: number, width: number, height: number]
): void {
  const layer = appState.theme === 'dark' && isEmoji(element) ? layerBelow(context.canvas) : null;
  if (!layer) {
    context.drawImage(image, ...place);
    return;
  }
  const below = layer.context;
  below.save();
  const { clip } = layer;
  if (clip) {
    below.setTransform(clip.transform);
    below.beginPath();
    below.roundRect(0, 0, clip.width, clip.height, clip.radius);
    below.clip();
  }
  below.setTransform(context.getTransform());
  below.globalAlpha = context.globalAlpha;
  below.imageSmoothingEnabled = context.imageSmoothingEnabled;
  below.drawImage(image, ...place);
  below.restore();

  context.save();
  context.globalCompositeOperation = 'destination-out';
  context.drawImage(image, ...place);
  context.restore();
}

/** Whether an element is drawn without the filter that a dark PNG export has (the library asks this for images). */
export function skipsExportFilter(
  element: SceneElement,
  renderConfig: { isExporting?: boolean },
  appState: { theme: string },
): boolean {
  return !!renderConfig.isExporting && appState.theme === 'dark' && isEmoji(element);
}

const SVG = 'http://www.w3.org/2000/svg';
const FILTER_ID = 'elysion-dark-theme';
// invert(93%), then hue-rotate(180deg), as matrices: not every browser knows the filter functions inside an SVG.
const MATRICES = [
  '-0.86 0 0 0 0.93  0 -0.86 0 0 0.93  0 0 -0.86 0 0.93  0 0 0 1 0',
  '-0.574 1.43 0.144 0 0  0.426 0.43 0.144 0 0  0.426 1.43 -0.856 0 0  0 0 0 1 0',
];

/**
 * A dark SVG export has the filter on its root, which nothing inside can escape. With emoji in it the filter moves to groups
 * around everything else, in the same order; without emoji the SVG stays as the library made it.
 */
export function keepEmojiInSvg(svg: SVGSVGElement): SVGSVGElement {
  if (!svg.hasAttribute('filter')) return svg;
  const drawn = [...svg.children].filter((node) => !['defs', 'metadata'].includes(node.localName));
  const emoji = new Set(
    drawn.filter((node) =>
      isOnlyEmoji([...node.querySelectorAll('text')].map((line) => line.textContent).join('\n')),
    ),
  );
  if (emoji.size === 0) return svg;

  const make = (name: string, attributes: Record<string, string>) => {
    const node = svg.ownerDocument.createElementNS(SVG, name);
    for (const [key, value] of Object.entries(attributes)) node.setAttribute(key, value);
    return node;
  };
  const [x, y, width, height] = (svg.getAttribute('viewBox') ?? '').split(' ');
  const filter = make('filter', {
    id: FILTER_ID,
    filterUnits: 'userSpaceOnUse',
    'color-interpolation-filters': 'sRGB',
    x,
    y,
    width,
    height,
  });
  filter.append(...MATRICES.map((values) => make('feColorMatrix', { type: 'matrix', values })));
  (svg.querySelector('defs') ?? svg).append(filter);
  svg.removeAttribute('filter');

  let group: Element | null = null;
  for (const node of drawn) {
    if (emoji.has(node)) {
      group = null;
      continue;
    }
    if (!group) {
      group = make('g', { filter: `url(#${FILTER_ID})` });
      node.before(group);
    }
    group.append(node);
  }
  return svg;
}
