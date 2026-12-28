/** How many intervals without any message count as silence: one late or lost heartbeat is not enough. */
const SILENT_INTERVALS = 2.5;

/** A timer with a longer delay would fire at once. */
const MAX_TIMER_MS = 2 ** 31 - 1;

/** How long the server may still stay silent; `0` or less: it has been silent for too long. */
export function silenceLeftMs(lastMessageAt: number, intervalMs: number, now: number): number {
  return lastMessageAt + SILENT_INTERVALS * intervalMs - now;
}

/**
 * Notices that the server of one connection went silent (#1204). It does nothing until the server has said how often it
 * sends something ({@link expectEvery}); from then on every message starts the wait over ({@link heard}), and when none
 * came in time `onSilent` is called once. {@link stop} ends the watch with its connection.
 */
export class SilenceWatch {
  readonly #onSilent: () => void;
  #intervalMs = 0;
  #lastMessageAt = 0;
  #timer: ReturnType<typeof setTimeout> | null = null;

  constructor(onSilent: () => void) {
    this.#onSilent = onSilent;
  }

  /** A message arrived, of any type. The timer stays as it is and looks at the time when it fires. */
  heard(): void {
    // Not `Date.now()`: a clock that is set must neither end a connection nor keep a dead one.
    this.#lastMessageAt = performance.now();
  }

  /** A message arrived that says the server sends one every `intervalMs`. */
  expectEvery(intervalMs: number): void {
    this.heard();
    if (this.#timer !== null && intervalMs === this.#intervalMs) return;
    this.stop();
    this.#intervalMs = intervalMs;
    this.#wait();
  }

  stop(): void {
    if (this.#timer !== null) clearTimeout(this.#timer);
    this.#timer = null;
  }

  #wait(): void {
    const leftMs = silenceLeftMs(this.#lastMessageAt, this.#intervalMs, performance.now());
    this.#timer = setTimeout(() => this.#check(), Math.min(Math.ceil(leftMs), MAX_TIMER_MS));
  }

  #check(): void {
    this.#timer = null;
    if (silenceLeftMs(this.#lastMessageAt, this.#intervalMs, performance.now()) > 0) this.#wait();
    else this.#onSilent();
  }
}
