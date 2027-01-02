import { readFileSync, readdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { normalizePath, type Plugin } from 'vite';

/**
 * Emoji keep their colors in the dark theme (#1370): Excalidraw's filter of the whole canvas inverts them too. The library's
 * drawing code is changed to call `src/emoji-colors.ts`, which says how it works, in six places that are all in one chunk.
 *
 * A library whose code no longer has one of them fails the build instead of silently showing inverted emoji.
 */
const ENTRY = /@excalidraw\/excalidraw\/dist\/(?:dev|prod)\/index\.js$/;
const CHUNK = /@excalidraw\/excalidraw\/dist\/(?:dev|prod)\/chunk-[^/]+\.js$/;
const COLORS_MODULE = normalizePath(
  join(dirname(fileURLToPath(import.meta.url)), 'src/emoji-colors.ts'),
);

// `id` stands for a name, which the production build shortens.
const pattern = (source: string) =>
  new RegExp(source.replaceAll('id', '[\\w$]+').replaceAll(' ', '\\s*'), 'g');

const CHANGES: readonly (readonly [RegExp, string])[] = [
  // bootstrapCanvas: `context.setTransform(1, 0, 0, 1, 0, 0)`, before a canvas is drawn
  [pattern('(id)(?=\\.setTransform\\( 1, 0, 0, 1, 0, 0 \\))'), 'elysionClearEmojiLayer($1)'],
  // drawElementFromCanvas: `context.drawImage(elementWithCanvas.canvas, (x1 + appState.scrollX) * ...`
  [
    pattern('(id)\\.drawImage\\( (id)\\.canvas,(?= \\(id \\+ (id)\\.scrollX\\))'),
    'elysionDrawElementImage($1,$2.element,$3,$2.canvas,',
  ],
  // _renderStaticScene: `context.save(); if (frameId && appState.frameRendering.enabled && ...`, before each element is drawn
  [
    pattern('(id)(?=\\.save\\( \\)(?:; if \\(|,) id && id\\.frameRendering\\.enabled &&)'),
    'elysionStartElement($1)',
  ],
  // frameClip: `context.roundRect(0, 0, frame.width, frame.height, FRAME_STYLE.radius / appState.zoom.value)`, then `clip()`
  [
    pattern(
      '(id)\\.roundRect\\( 0, 0, (id)\\.width, \\2\\.height, (id\\.radius / id\\.zoom\\.value) \\)(?=[^]{0,120}?\\.clip\\(\\))',
    ),
    'elysionFrameClipPath($1,$2,$3)',
  ],
  // shouldResetImageFilter: `(element, renderConfig, appState) => appState.theme === THEME.DARK && ...`
  [
    pattern('\\((id), (id), (id)\\) => (?:\\{ return )?(?=\\3\\.theme === id\\.DARK &&)'),
    '$&elysionSkipsExportFilter($1,$2,$3)||',
  ],
  // exportToSvg: the end, `reuseImages: opts?.reuseImages ?? true }); return svgRoot`
  [
    pattern('(reuseImages: id\\?\\.reuseImages \\?\\? (?:true|!0) \\} \\)[;,] (?:return )?)(id)'),
    '$1elysionKeepEmojiInSvg($2)',
  ],
];

const IMPORT = `import {
  clearEmojiLayer as elysionClearEmojiLayer,
  drawElementImage as elysionDrawElementImage,
  frameClipPath as elysionFrameClipPath,
  keepEmojiInSvg as elysionKeepEmojiInSvg,
  skipsExportFilter as elysionSkipsExportFilter,
  startElement as elysionStartElement,
} from ${JSON.stringify(COLORS_MODULE)};
`;

/** The changed code, or `null` when one of the places is not there exactly once. */
export function replaceEmojiDrawing(code: string): string | null {
  let changed = code;
  for (const [place, replacement] of CHANGES) {
    if ([...changed.matchAll(place)].length !== 1) return null;
    changed = changed.replace(place, replacement);
  }
  return IMPORT + changed;
}

/** Fails when no chunk next to the library's entry file has the code to change. */
export function assertEmojiDrawing(entry: string): void {
  const folder = dirname(entry);
  const found = readdirSync(folder).some(
    (file) =>
      /^chunk-.*\.js$/.test(file) &&
      replaceEmojiDrawing(readFileSync(join(folder, file), 'utf8')) !== null,
  );
  if (found) return;
  throw new Error(
    `${entry}: no chunk of the library has the code that draws texts as it was, so emoji would be inverted in the dark ` +
      'theme again. Update vite-plugin-excalidraw-emoji.ts for the new library version.',
  );
}

function transform(code: string, id: string) {
  const path = id.split('?')[0];
  // The names of the chunks change with every version: that one of them is changed is checked once, at the entry file.
  if (ENTRY.test(path)) assertEmojiDrawing(path);
  if (!CHUNK.test(path)) return null;
  const replaced = replaceEmojiDrawing(code);
  return replaced === null ? null : { code: replaced, map: null };
}

/** For the bundler of a build and of the dev server's own module graph. */
export function excalidrawEmojiColors(): Plugin {
  const name = 'excalidraw-emoji-colors';
  return {
    name,
    enforce: 'pre',
    transform,
    config() {
      // The dev server pre-bundles dependencies without the Vite plugins: do the same there.
      return { optimizeDeps: { rolldownOptions: { plugins: [{ name, transform }] } } };
    },
  };
}
