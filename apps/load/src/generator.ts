import { monitorEventLoopDelay } from 'node:perf_hooks';
import { type GeneratorLag, addGeneratorLag } from './diagnostics.js';

/** Longer than the resolution of the delay histogram (10 ms), so that its overdue timer has run before the reading. */
const SETTLE_MS = 20;

/**
 * Watches the event loop of this process, the load generator: when it stalls, its readings look like a slow service.
 * The histogram is never reset (`reset` also forgets its last tick, so a stall that is going on is never recorded):
 * its largest only grows, and `addGeneratorLag` keeps the interval in which it did.
 */
export function watchGeneratorLag() {
  const delay = monitorEventLoopDelay();
  let largest: GeneratorLag | null = null;
  let readAt = new Date().toISOString();
  delay.enable();
  return {
    /** Takes a reading; the largest lag so far. */
    async read(): Promise<GeneratorLag | null> {
      // After a stall the caller's timer can run before the histogram's, which then has not seen the stall yet.
      await new Promise((resolve) => setTimeout(resolve, SETTLE_MS));
      const at = new Date().toISOString();
      largest = addGeneratorLag(largest, delay.max / 1e6, readAt, at);
      readAt = at;
      return largest;
    },
    stop(): void {
      delay.disable();
    },
  };
}
