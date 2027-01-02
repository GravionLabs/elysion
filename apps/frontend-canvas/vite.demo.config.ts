import { fileURLToPath } from 'node:url';
import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import { copyExcalidrawFonts, copyPdfjsResources } from './vite-plugin-copy-canvas-assets';
import { excalidrawLocalAssets } from './vite-plugin-excalidraw-local-assets';
import { excalidrawClientColor } from './vite-plugin-excalidraw-client-color';
import { excalidrawEmojiColors } from './vite-plugin-excalidraw-emoji';
import { excalidrawNoGridLines } from './vite-plugin-excalidraw-no-grid';

const outDir = fileURLToPath(new URL('dist-demo', import.meta.url));

// The page is `demo.html` here (`index.html` is the dev page) and `index.html` in the build, which a web server serves for the folder.
function demoPageAsIndex(): Plugin {
  return {
    name: 'demo-page-as-index',
    enforce: 'post',
    generateBundle(_options, bundle) {
      const page = bundle['demo.html'];
      if (page) page.fileName = 'index.html';
    },
  };
}

// The static demo (`build:demo`, #1333): `<elysion-canvas>` on the board server inside the browser. Every address is
// relative, so the folder works from any sub-path. The chunks lie in its root (`assetsDir`) because the fonts and what
// pdf.js needs are looked for next to the chunk that loads them.
export default defineConfig({
  base: './',
  plugins: [
    react(),
    excalidrawNoGridLines(),
    excalidrawClientColor(),
    excalidrawEmojiColors(),
    excalidrawLocalAssets(),
    demoPageAsIndex(),
    copyExcalidrawFonts(outDir),
    copyPdfjsResources(outDir),
  ],
  server: { open: '/demo.html' },
  build: {
    outDir,
    emptyOutDir: true,
    assetsDir: '',
    rollupOptions: { input: fileURLToPath(new URL('demo.html', import.meta.url)) },
  },
});
