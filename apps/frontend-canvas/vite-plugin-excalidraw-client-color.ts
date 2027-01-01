import type { Plugin } from 'vite';

/**
 * Excalidraw 0.18 ignores `collaborator.color` and computes the color of another person (cursor, name label, selection
 * frame) from their id, so it differs from the avatar in the top bar. `getClientColor` of the library's code is changed to
 * return `color.background` first; without one it computes the color as before. The name on the label is dark grey in the
 * library, which is not readable on all of the avatar colors, so the label picks black or white by the color as it is seen.
 *
 * A library whose code no longer has the function or the label fails the build instead of silently showing two colors.
 */
const EXCALIDRAW_ENTRY = /@excalidraw\/excalidraw\/dist\/(?:dev|prod)\/index\.js$/;

// `var getClientColor = (socketId, collaborator) => {`
const DEV_FUNCTION = /var getClientColor = \(([\w$]+), ([\w$]+)\) => \{/;
// `var Tn=(e,o)=>` followed by the template with `%37*10`, the only place with it
const PROD_FUNCTION =
  /\(([\w$]+),([\w$]+)\)=>(?=`hsl\(\$\{Math\.abs\([\w$]+\(\2\?\.id\|\|\1\)\)%37\*10\}, 100%, 83%\)`)/;
// The rounded box of the name label, then the name on it.
const LABEL_BOX =
  /(\.roundRect\([^()]*,\s*8\)[,;]\s*([\w$]+)\.fillStyle\s*=\s*)([\w$]+)([,;]\s*\2\.fill\(\))/;
const LABEL_TEXT = /([\w$]+)(\.fillStyle\s*=\s*)([\w$]+)([,;]\s*\1\.fillText\()/;

/**
 * Added to the library's code. The dark theme filters the canvas (`invert(93%) hue-rotate(180deg)`), so there the contrast
 * is measured on the filtered colors. Where neither black nor white reaches 4.5:1 on a color (green in the dark theme), the
 * label's box is drawn a few percent darker, which the filter turns lighter; the hue stays. A color that is not `#rrggbb`
 * is Excalidraw's own and keeps its look.
 */
const LABEL_COLORS = `
function elysionLabelColors(context, color) {
  if (!/^#[0-9a-f]{6}$/i.test(color)) return null;
  const dark = !!context.canvas?.closest?.('.theme--dark');
  const luminance = (channels) => {
    let [r, g, b] = channels;
    if (dark) {
      [r, g, b] = channels.map((c) => 0.93 - 0.86 * c);
      [r, g, b] = [-0.574 * r + 1.43 * g + 0.144 * b, 0.426 * r + 0.43 * g + 0.144 * b, 0.426 * r + 1.43 * g - 0.856 * b];
    }
    const [x, y, z] = [r, g, b]
      .map((c) => Math.min(1, Math.max(0, c)))
      .map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
    return 0.2126 * x + 0.7152 * y + 0.0722 * z;
  };
  const contrast = (a, b) => (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
  const channels = [1, 3, 5].map((i) => parseInt(color.slice(i, i + 2), 16) / 255);
  let first = null;
  for (let step = 0; step <= 10; step++) {
    const shaded = channels.map((c) => c * (1 - step / 100));
    const box = luminance(shaded);
    const black = contrast(box, luminance([0, 0, 0]));
    const white = contrast(box, luminance([1, 1, 1]));
    const fill = '#' + shaded.map((c) => Math.round(c * 255).toString(16).padStart(2, '0')).join('');
    const colors = { fill, text: black >= white ? '#000000' : '#ffffff' };
    if (Math.max(black, white) >= 4.5) return colors;
    first ??= colors;
  }
  return first;
}
`;

export function replaceClientColor(code: string): string | null {
  const dev = DEV_FUNCTION.test(code);
  if (!dev && !PROD_FUNCTION.test(code)) return null;
  const box = LABEL_BOX.exec(code);
  if (!box) return null;
  const [, , context, background] = box;
  const head = code.slice(0, box.index);
  const tail = code.slice(box.index);
  if (!LABEL_TEXT.test(tail)) return null;
  const labelled =
    head +
    tail
      .replace(LABEL_BOX, `$1(elysionLabelColors(${context},${background})?.fill??${background})$4`)
      .replace(LABEL_TEXT, `$1$2(elysionLabelColors($1,${background})?.text??$3)$4`);
  const colored = dev
    ? labelled.replace(DEV_FUNCTION, '$& if ($2?.color?.background) return $2.color.background;')
    : labelled.replace(PROD_FUNCTION, '$&$2?.color?.background||');
  return colored + LABEL_COLORS;
}

function transformEntry(code: string, id: string) {
  const path = id.split('?')[0];
  if (!EXCALIDRAW_ENTRY.test(path)) return null;
  const replaced = replaceClientColor(code);
  if (replaced === null) {
    throw new Error(
      `${path}: the function "getClientColor" or the name label of the remote cursors is gone, so other people cannot ` +
        'be drawn in the color of their avatar any more. Update vite-plugin-excalidraw-client-color.ts for the new ' +
        'library version.',
    );
  }
  return { code: replaced, map: null };
}

/** For the bundler of a build and of the dev server's own module graph. */
export function excalidrawClientColor(): Plugin {
  const name = 'excalidraw-client-color';
  return {
    name,
    enforce: 'pre',
    transform: transformEntry,
    config() {
      // The dev server pre-bundles dependencies without the Vite plugins: do the same there. A `transform` and not an
      // `onLoad`, because of several `onLoad`s for one file only one wins (the no-grid plugin has one).
      return {
        optimizeDeps: { rolldownOptions: { plugins: [{ name, transform: transformEntry }] } },
      };
    },
  };
}
