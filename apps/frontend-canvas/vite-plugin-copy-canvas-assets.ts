import { cpSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import type { Plugin } from 'vite';

// What the canvas loads at run time from the folder of its bundle, copied into the output of a build (the element
// bundle and the demo).

// Excalidraw's fonts, next to the bundle: its default is a CDN (vite-plugin-excalidraw-local-assets.ts). The Xiaolai folder (CJK) is most
// of the 14 MB; the browser loads a font file only when a text needs it.
export function copyExcalidrawFonts(outDir: string): Plugin {
  return {
    name: 'copy-excalidraw-fonts',
    apply: 'build',
    writeBundle() {
      const fonts = fileURLToPath(
        new URL('node_modules/@excalidraw/excalidraw/dist/prod/fonts', import.meta.url),
      );
      cpSync(fonts, `${outDir}/fonts`, { recursive: true });
    },
  };
}

// What pdf.js loads at run time (#725), next to the bundle: its character maps and standard fonts for the PDFs that need them, the
// decoders for JBIG2 and JPEG 2000 images and the color profiles. The worker itself is an asset of the build (an `?url` import).
export function copyPdfjsResources(outDir: string): Plugin {
  return {
    name: 'copy-pdfjs-resources',
    apply: 'build',
    writeBundle() {
      const root = fileURLToPath(new URL('node_modules/pdfjs-dist', import.meta.url));
      for (const folder of ['cmaps', 'standard_fonts', 'wasm', 'iccs']) {
        cpSync(`${root}/${folder}`, `${outDir}/pdfjs/${folder}`, { recursive: true });
      }
      // A module worker; named .js so that every web server sends a JavaScript type for it.
      cpSync(`${root}/build/pdf.worker.min.mjs`, `${outDir}/pdfjs/pdf.worker.js`);
    },
  };
}
