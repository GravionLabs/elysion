export interface ConnectionOptions {
  /**
   * How often every open connection is pinged and every admitted one gets a heartbeat; `0` switches the pings, the
   * heartbeats and the ending of silent connections off.
   */
  readonly pingIntervalMs: number;
  /** A connection with more output waiting than this is closed instead of being sent more; `0` is no limit. */
  readonly maxBufferedBytes: number;
}

export const CONNECTION_OPTIONS = Symbol('CONNECTION_OPTIONS');

export const DEFAULT_PING_INTERVAL_MS = 30_000;

/** Twice the largest board (`MAX_DOCUMENT_BYTES`): its first load fits, with the edits of the others meanwhile. */
export const DEFAULT_MAX_BUFFERED_BYTES = 16 * 1024 * 1024;

/** Node runs a timer with a longer delay every millisecond instead. */
const MAX_TIMER_MS = 2 ** 31 - 1;

/** The setting `name` when it is a number of 0 or more. */
function numberFromEnv(name: string): number | undefined {
  const raw = process.env[name]?.trim();
  const value = raw ? Number(raw) : Number.NaN;
  return Number.isFinite(value) && value >= 0 ? value : undefined;
}

/**
 * The defaults, with `WS_PING_INTERVAL_MS` (milliseconds, `0` is off) and `WS_MAX_BUFFERED_BYTES` (`0` is no limit)
 * overriding them.
 */
export function connectionOptionsFromEnv(): ConnectionOptions {
  return {
    pingIntervalMs: Math.min(
      numberFromEnv('WS_PING_INTERVAL_MS') ?? DEFAULT_PING_INTERVAL_MS,
      MAX_TIMER_MS,
    ),
    maxBufferedBytes: numberFromEnv('WS_MAX_BUFFERED_BYTES') ?? DEFAULT_MAX_BUFFERED_BYTES,
  };
}
