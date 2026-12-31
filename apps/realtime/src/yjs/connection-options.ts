export interface ConnectionOptions {
  /**
   * How often every open connection is pinged and every admitted one gets a heartbeat; `0` switches the pings, the
   * heartbeats and the ending of silent connections off.
   */
  readonly pingIntervalMs: number;
  /** A connection with more output waiting than this is closed instead of being sent more; `0` is no limit. */
  readonly maxBufferedBytes: number;
  /** The presence messages a second one connection may send before they are dropped; `0` is no limit. */
  readonly presenceMessagesPerSecond: number;
  /** The other messages a second one connection may send before it is closed; `0` is no limit. */
  readonly documentMessagesPerSecond: number;
  /** A client that speaks an older protocol than this is closed with 4410 and has to be reloaded (`client-protocol.ts`). */
  readonly lowestClientProtocol: number;
}

export const CONNECTION_OPTIONS = Symbol('CONNECTION_OPTIONS');

export const DEFAULT_PING_INTERVAL_MS = 30_000;

/** Twice the largest board (`MAX_DOCUMENT_BYTES`): its first load fits, with the edits of the others meanwhile. */
export const DEFAULT_MAX_BUFFERED_BYTES = 16 * 1024 * 1024;

/** Far above what the canvas sends (at most 20 pointer steps a second with two messages, 10 for the viewport). */
export const DEFAULT_PRESENCE_MESSAGES_PER_SECOND = 100;

/** Above one update per animation frame of a drag on a 240 Hz display. */
export const DEFAULT_DOCUMENT_MESSAGES_PER_SECOND = 300;

/**
 * The lowest protocol number of a client this version works with (ADR 0037, area 4). Not a setting: it follows from the code.
 * When it may go up is in docs/specs/realtime.md, "The protocol number".
 */
export const LOWEST_CLIENT_PROTOCOL = 1;

/** Node runs a timer with a longer delay every millisecond instead. */
const MAX_TIMER_MS = 2 ** 31 - 1;

/** The setting `name` when it is a number of 0 or more. */
function numberFromEnv(name: string): number | undefined {
  const raw = process.env[name]?.trim();
  const value = raw ? Number(raw) : Number.NaN;
  return Number.isFinite(value) && value >= 0 ? value : undefined;
}

/**
 * The defaults, with `WS_PING_INTERVAL_MS` (milliseconds, `0` is off), `WS_MAX_BUFFERED_BYTES`,
 * `WS_PRESENCE_MESSAGES_PER_SECOND` and `WS_DOCUMENT_MESSAGES_PER_SECOND` (`0` is no limit) overriding them.
 */
export function connectionOptionsFromEnv(): ConnectionOptions {
  return {
    pingIntervalMs: Math.min(
      numberFromEnv('WS_PING_INTERVAL_MS') ?? DEFAULT_PING_INTERVAL_MS,
      MAX_TIMER_MS,
    ),
    maxBufferedBytes: numberFromEnv('WS_MAX_BUFFERED_BYTES') ?? DEFAULT_MAX_BUFFERED_BYTES,
    presenceMessagesPerSecond:
      numberFromEnv('WS_PRESENCE_MESSAGES_PER_SECOND') ?? DEFAULT_PRESENCE_MESSAGES_PER_SECOND,
    documentMessagesPerSecond:
      numberFromEnv('WS_DOCUMENT_MESSAGES_PER_SECOND') ?? DEFAULT_DOCUMENT_MESSAGES_PER_SECOND,
    lowestClientProtocol: LOWEST_CLIENT_PROTOCOL,
  };
}
