import { Injectable, signal } from '@angular/core';

/** A token request that took longer than this does not replace a difference measured with a faster one. */
export const SLOW_REQUEST_MS = 2000;

/**
 * How far the clock of this device is from the server's, from the `serverTime` of the answers to the WS token request.
 * The shared timer and the agenda are counted on `Date.now() + offsetMs()`, so that everybody sees the same time left
 * whatever their own clock says (docs/specs/frontend.md, "Clock skew"). 0 until an answer with a time arrived.
 */
@Injectable({ providedIn: 'root' })
export class ServerClock {
  readonly #offsetMs = signal(0);
  readonly offsetMs = this.#offsetMs.asReadonly();
  /** How long the request behind the current difference took. */
  #measuredInMs = Number.POSITIVE_INFINITY;

  /**
   * One answer: the server's time and this device's clock when the request was sent and when the answer came. The
   * server's time is taken to be from the middle between the two. An answer without a time (an older BFF) is ignored.
   */
  measure(serverTime: number | undefined, sentAt: number, receivedAt: number): void {
    if (typeof serverTime !== 'number' || !Number.isFinite(serverTime)) return;
    const tookMs = receivedAt - sentAt;
    if (tookMs > SLOW_REQUEST_MS && tookMs > this.#measuredInMs) return;
    this.#measuredInMs = tookMs;
    this.#offsetMs.set(Math.round(serverTime - (sentAt + receivedAt) / 2));
  }
}
