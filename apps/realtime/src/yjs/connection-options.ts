export interface ConnectionOptions {
  /** How often every open connection is pinged; `0` switches the pings and the ending of silent connections off. */
  readonly pingIntervalMs: number;
}

export const CONNECTION_OPTIONS = Symbol('CONNECTION_OPTIONS');

export const DEFAULT_PING_INTERVAL_MS = 30_000;

/** Node runs a timer with a longer delay every millisecond instead. */
const MAX_TIMER_MS = 2 ** 31 - 1;

/** The default, with `WS_PING_INTERVAL_MS` (milliseconds, `0` is off) overriding it. */
export function connectionOptionsFromEnv(): ConnectionOptions {
  const raw = process.env.WS_PING_INTERVAL_MS?.trim();
  const value = raw ? Number(raw) : Number.NaN;
  return {
    pingIntervalMs:
      Number.isFinite(value) && value >= 0
        ? Math.min(value, MAX_TIMER_MS)
        : DEFAULT_PING_INTERVAL_MS,
  };
}
