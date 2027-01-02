import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { sampleAddress, SAMPLES } from './samples';

// The tests run in the package's folder.
const folder = join(
  process.cwd(),
  '../business-backend/src/Elysion.BusinessBackend.Api/Templates/workshops',
);

interface Scene {
  elements: { type: string; isDeleted?: boolean }[];
  elysionAgenda: { durationMin: number }[];
}

describe.each(['en', 'de'] as const)('the samples in %s', (locale) => {
  it('are all the templates of the folder', () => {
    expect(readdirSync(`${folder}/${locale}`).sort()).toEqual(
      SAMPLES.map(({ file }) => `${file}.excalidraw`).sort(),
    );
  });

  it.each(SAMPLES)('$file has a file with the minutes and areas of the list', (sample) => {
    expect(sampleAddress(sample.file, locale)).toContain(sample.file);
    const scene = JSON.parse(
      readFileSync(`${folder}/${locale}/${sample.file}.excalidraw`, 'utf8'),
    ) as Scene;

    expect(scene.elysionAgenda.reduce((sum, item) => sum + item.durationMin, 0)).toBe(
      sample.minutes,
    );
    expect(
      scene.elements.filter((element) => element.type === 'frame' && !element.isDeleted),
    ).toHaveLength(sample.areas);
  });
});

describe('sampleAddress', () => {
  const addresses = {
    '../x/workshops/en/a.excalidraw': 'en-a',
    '../x/workshops/de/a.excalidraw': 'de-a',
  };

  it('gives the address of the language, and nothing for a file that is not there', () => {
    expect(sampleAddress('a', 'de', addresses)).toBe('de-a');
    expect(sampleAddress('a', 'en', addresses)).toBe('en-a');
    expect(sampleAddress('b', 'en', addresses)).toBeUndefined();
  });
});
