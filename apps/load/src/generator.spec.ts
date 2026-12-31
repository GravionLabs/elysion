import { stat } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { GeneratorLag } from './diagnostics.js';
import { watchGeneratorLag } from './generator.js';

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

describe('watchGeneratorLag', () => {
  it('keeps a stall that a reading falls into, with the interval it happened in', async () => {
    const watch = watchGeneratorLag();
    // Many timers, as the clients of a run have: the reading's timer then often runs before the histogram's.
    const clients = Array.from({ length: 200 }, (_, i) => {
      let timer = setTimeout(function tick() {
        timer = setTimeout(tick, 500);
      }, i * 2.5);
      return () => clearTimeout(timer);
    });
    const readings: Promise<GeneratorLag | null>[] = [];
    const sampler = setInterval(() => readings.push(watch.read()), 300);
    await sleep(450);

    const stalledAt = await new Promise<number>((resolve) => {
      stat('.', () => {
        const from = Date.now();
        while (Date.now() - from < 950);
        resolve(from);
      });
    });
    await sleep(700);
    clearInterval(sampler);
    clients.forEach((stop) => stop());
    await Promise.all(readings);
    const lag = await watch.read();
    watch.stop();

    expect(lag?.ms).toBeGreaterThan(800);
    expect(Date.parse(lag?.since ?? '')).toBeLessThanOrEqual(stalledAt);
    expect(Date.parse(lag?.at ?? '')).toBeGreaterThanOrEqual(stalledAt + 950);
  });
});
