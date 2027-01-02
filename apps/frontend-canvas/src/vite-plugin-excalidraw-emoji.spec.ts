import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { assertEmojiDrawing, replaceEmojiDrawing } from '../vite-plugin-excalidraw-emoji';

// The files of the installed library: what the build really changes.
const dist = join(process.cwd(), 'node_modules/@excalidraw/excalidraw/dist');
const chunks = (build: string) =>
  readdirSync(join(dist, build))
    .filter((file) => /^chunk-.*\.js$/.test(file))
    .map((file) => readFileSync(join(dist, build, file), 'utf8'));

describe('the emoji plugin', () => {
  it.each(['dev', 'prod'])('changes one chunk of the %s build, in all six places', (build) => {
    const changed = chunks(build)
      .map(replaceEmojiDrawing)
      .filter((code) => code !== null);

    expect(changed).toHaveLength(1);
    const body = changed[0].slice(changed[0].indexOf('from "'));
    expect(body.match(/elysion[A-Z]\w+(?=\()/g)?.sort()).toEqual([
      'elysionClearEmojiLayer',
      'elysionDrawElementImage',
      'elysionFrameClipPath',
      'elysionKeepEmojiInSvg',
      'elysionSkipsExportFilter',
      'elysionStartElement',
    ]);
    expect(() => assertEmojiDrawing(join(dist, build, 'index.js'))).not.toThrow();
  });

  it('fails with its name when the library has other code', () => {
    const folder = mkdtempSync(join(tmpdir(), 'excalidraw-'));
    try {
      // One of the places is gone, the others are still there.
      const code = chunks('prod').find((chunk) => replaceEmojiDrawing(chunk) !== null)!;
      writeFileSync(join(folder, 'chunk-A.js'), code.replace('.setTransform(1,0,0,1,0,0)', ''));
      expect(() => assertEmojiDrawing(join(folder, 'index.js'))).toThrow(
        'vite-plugin-excalidraw-emoji.ts',
      );
    } finally {
      rmSync(folder, { recursive: true });
    }
  });
});
