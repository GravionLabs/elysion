import { REQUEST_ID_HEADER, currentRequestId } from '@elysion/node-logging';
import { Logger } from '@nestjs/common';

/** How long one check may take before the business backend counts as unreachable. */
export const CHECK_TIMEOUT_MS = 2_000;
/** How long a result is kept, so that probes add no load however often they ask. */
export const CHECK_CACHE_MS = 5_000;

export interface ReadinessOptions {
  timeoutMs?: number;
  cacheMs?: number;
}

/**
 * Whether this replica can serve: it needs the business backend, which holds the boards (#1092). Valkey is left out on
 * purpose: its outage would take every replica out at once, while rooms keep working without it.
 * The call goes to the backend's static `/health`: it asks whether the backend can be reached, not what the backend
 * itself needs (its own readiness covers that).
 */
export class BackendReadiness {
  private readonly logger = new Logger(BackendReadiness.name);
  private readonly url: string;
  private readonly timeoutMs: number;
  private readonly cacheMs: number;
  private ready = true;
  private expiresAt = 0;
  private pending: Promise<boolean> | undefined;

  constructor(baseUrl: string, options: ReadinessOptions = {}) {
    this.url = `${baseUrl.replace(/\/+$/, '')}/health`;
    this.timeoutMs = options.timeoutMs ?? CHECK_TIMEOUT_MS;
    this.cacheMs = options.cacheMs ?? CHECK_CACHE_MS;
  }

  /** The kept result, or that of one call that everybody who asks meanwhile shares. */
  check(): Promise<boolean> {
    if (Date.now() < this.expiresAt) return Promise.resolve(this.ready);
    this.pending ??= this.ask().finally(() => {
      this.pending = undefined;
    });
    return this.pending;
  }

  private async ask(): Promise<boolean> {
    let ready = false;
    try {
      const requestId = currentRequestId();
      const response = await fetch(this.url, {
        headers: requestId === undefined ? {} : { [REQUEST_ID_HEADER]: requestId },
        signal: AbortSignal.timeout(this.timeoutMs),
      });
      ready = response.ok;
      await response.body?.cancel();
    } catch {
      // Refused, unresolved or too slow: not ready, whatever the reason.
    }
    // One line per change, not one per probe.
    if (ready !== this.ready) {
      if (ready) this.logger.log('The business backend can be reached again');
      else this.logger.warn('Not ready: the business backend cannot be reached');
    }
    this.ready = ready;
    this.expiresAt = Date.now() + this.cacheMs;
    return ready;
  }
}
