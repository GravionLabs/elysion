/**
 * What the report says about why saves failed and what happened around them (#1089), and about what the limits on
 * connections did (#1205): the parsing of the realtime service's log lines and of the metrics, and the sections made of
 * it, and about whether the load generator itself was slow (#1242). No I/O, `run.ts` reads the containers.
 */

import { type Samples, formatMs } from './stats.js';

export interface SaveFailure {
  /** The time of the log line, ISO 8601. */
  at: string;
  replica: string;
  boardId: string;
  reason: string;
}

/** The messages `YjsRoomRegistry.writeToStore` logs for a failed save: to be retried, given up, or refused for good. */
const FAILED_SAVE = [
  /^Saving board (\S+) failed \(attempt \d+\), retrying in \d+ ms: ([\s\S]*)$/,
  /^Saving board (\S+) failed \d+ times and nobody is connected, dropping its unsaved state: ([\s\S]*)$/,
  /^Saving board (\S+) was refused \(\d+\), giving up: ([\s\S]*)$/,
];

/** `timeout`, the status class of the business backend's answer, or else the error itself. */
export function failureReason(error: string): string {
  if (/TimeoutError|aborted due to timeout/.test(error)) return 'timeout';
  const status = /answered (\d{3})/.exec(error)?.[1];
  if (status) return `status ${status} (${status[0]}xx)`;
  return error.replace(/\s+/g, ' ').trim().slice(0, 200);
}

/** The failed saves in the log of one realtime replica; lines that are no JSON log line are passed over. */
export function parseSaveFailures(log: string, replica: string): SaveFailure[] {
  const failures: SaveFailure[] = [];
  for (const line of log.split('\n')) {
    let entry: { timestamp?: unknown; message?: unknown } | null;
    try {
      entry = JSON.parse(line) as typeof entry;
    } catch {
      continue;
    }
    if (typeof entry?.message !== 'string' || typeof entry.timestamp !== 'string') continue;
    for (const pattern of FAILED_SAVE) {
      const match = pattern.exec(entry.message);
      if (!match) continue;
      failures.push({
        at: entry.timestamp,
        replica,
        boardId: match[1],
        reason: failureReason(match[2]),
      });
      break;
    }
  }
  return failures;
}

/** The largest event-loop lag seen on one replica and when the sample that showed it was taken. */
export interface Lag {
  ms: number;
  at: string;
}

/**
 * Takes one scrape of a replica into `largest`. The gauge is the largest lag since the previous scrape (the client
 * library resets its histogram when it is read), so the largest of all scrapes of a run is the largest of the run.
 */
export function addLagSample(
  largest: Map<string, Lag>,
  replica: string,
  metrics: string,
  at: string,
): void {
  const value = /^nodejs_eventloop_lag_max_seconds(?:\{[^}]*\})? (\S+)$/m.exec(metrics)?.[1];
  const ms = Number(value) * 1000;
  if (!Number.isFinite(ms)) return;
  largest.set(replica, larger(largest.get(replica), { ms, at }));
}

/** The largest lag wins, the earlier one of two equal ones. */
function larger<T extends Lag>(known: T | undefined, next: T): T {
  return !known || next.ms > known.ms ? next : known;
}

/** The largest event-loop lag of the load generator: it happened between the reading at `since` and the one at `at`. */
export interface GeneratorLag extends Lag {
  since: string;
}

/** Takes one reading of the load generator's lag into the largest so far. */
export function addGeneratorLag(
  largest: GeneratorLag | null,
  ms: number,
  since: string,
  at: string,
): GeneratorLag {
  return larger(largest ?? undefined, { ms, since, at });
}

/** The rows of the table "Results" about how long a client waits from the open socket until it has the board. */
export function renderFirstSync(firstSync: Samples): string {
  return [
    `| Time to the first sync p95 | ${formatMs(firstSync.percentile(0.95))} |`,
    `| Time to the first sync max | ${formatMs(firstSync.max)} |`,
  ].join('\n');
}

/** A propagation sample above the threshold: when the update arrived and how long it took. */
export interface SlowSample {
  at: number;
  ms: number;
  boardId: string;
}

/** The durations of the document saves the business backend answered with one status. */
export interface SaveRequests {
  count: number;
  seconds: number;
  /** Cumulative counts by the upper bound of the bucket, in seconds. */
  buckets: Map<number, number>;
}

const SAVE_METRIC = /^http_request_duration_seconds_(bucket|sum|count)\{(.*)\} (\S+)(?: \d+)?\s*$/;
const LABEL = /(\w+)="((?:\\.|[^"\\])*)"/g;

/** The `PUT /internal/boards/{boardId}/document` histograms of the business backend's `/metrics`, by status. */
export function parseSaveRequests(metrics: string): Map<string, SaveRequests> {
  const result = new Map<string, SaveRequests>();
  for (const line of metrics.split('\n')) {
    const match = SAVE_METRIC.exec(line);
    if (!match) continue;
    const [, kind, labelText, value] = match;
    const labels = Object.fromEntries(
      [...labelText.matchAll(LABEL)].map((label) => [label[1], label[2]]),
    );
    if (labels.method !== 'PUT') continue;
    if (!/^\/?internal\/boards\/\{boardId[^}]*\}\/document\/?$/.test(labels.endpoint ?? ''))
      continue;
    const code = labels.code ?? '?';
    const entry = result.get(code) ?? { count: 0, seconds: 0, buckets: new Map() };
    result.set(code, entry);
    const number = Number(value);
    if (kind === 'count') entry.count += number;
    else if (kind === 'sum') entry.seconds += number;
    else {
      const bound = labels.le === '+Inf' ? Number.POSITIVE_INFINITY : Number(labels.le);
      entry.buckets.set(bound, (entry.buckets.get(bound) ?? 0) + number);
    }
  }
  return result;
}

/**
 * Adds to `total` what one backend's histograms grew by between two readings; a backend that was restarted counts from 0
 * again, so its growth is what it has now.
 */
export function addSaveRequestGrowth(
  total: Map<string, SaveRequests>,
  before: Map<string, SaveRequests> | undefined,
  after: Map<string, SaveRequests>,
): void {
  for (const [code, now] of after) {
    const known = before?.get(code);
    const was = known && known.count <= now.count ? known : undefined;
    const sum = total.get(code) ?? { count: 0, seconds: 0, buckets: new Map() };
    total.set(code, sum);
    sum.count += now.count - (was?.count ?? 0);
    sum.seconds += now.seconds - (was?.seconds ?? 0);
    for (const [bound, value] of now.buckets)
      sum.buckets.set(
        bound,
        (sum.buckets.get(bound) ?? 0) + value - (was?.buckets.get(bound) ?? 0),
      );
  }
}

/** The bound of the smallest bucket that holds `fraction` of the requests, as text. */
function bucketBound(requests: SaveRequests, fraction: number): string {
  const bounds = [...requests.buckets.keys()].sort((a, b) => a - b);
  const index = bounds.findIndex(
    (bound) => (requests.buckets.get(bound) ?? 0) >= fraction * requests.count,
  );
  if (index < 0) return 'n/a';
  if (bounds[index] === Number.POSITIVE_INFINITY)
    return index === 0 ? 'n/a' : `> ${bounds[index - 1] * 1000} ms`;
  return `≤ ${bounds[index] * 1000} ms`;
}

/** What the limits on connections of the realtime service did. */
export interface LimitCounts {
  /** Connections closed by a limit, by reason (`silent`, `slow`, `rate`). */
  closed: Map<string, number>;
  presenceDropped: number;
}

const CLOSED_METRIC = /^elysion_realtime_connections_closed_total\{(.*)\} (\S+)/;
const DROPPED_METRIC = /^elysion_realtime_presence_messages_dropped_total(?:\{.*\})? (\S+)/;

/** The limit counters of a realtime replica's `/metrics`; `null` when it has none (an older image). */
export function parseLimits(metrics: string): LimitCounts | null {
  const limits: LimitCounts = { closed: new Map(), presenceDropped: 0 };
  let found = false;
  for (const line of metrics.split('\n')) {
    const closed = CLOSED_METRIC.exec(line);
    const dropped = DROPPED_METRIC.exec(line);
    if (closed) {
      const reason = [...closed[1].matchAll(LABEL)].find((label) => label[1] === 'reason')?.[2];
      if (reason === undefined) continue;
      limits.closed.set(reason, (limits.closed.get(reason) ?? 0) + Number(closed[2]));
    } else if (dropped) limits.presenceDropped += Number(dropped[1]);
    else continue;
    found = true;
  }
  return found ? limits : null;
}

/**
 * Adds to `total` what one replica's limit counters grew by between two readings; a counter that is below its earlier
 * value was restarted from 0, so its growth is what it has now.
 */
export function addLimitGrowth(
  total: LimitCounts,
  before: LimitCounts | null | undefined,
  after: LimitCounts,
): void {
  const grown = (was: number, now: number) => (was <= now ? now - was : now);
  for (const [reason, now] of after.closed)
    total.closed.set(
      reason,
      (total.closed.get(reason) ?? 0) + grown(before?.closed.get(reason) ?? 0, now),
    );
  total.presenceDropped += grown(before?.presenceDropped ?? 0, after.presenceDropped);
}

/** Each reason with its number, the three known ones first, then the dropped presence messages. */
function limitNumbers(limits: LimitCounts): [string, number][] {
  const reasons = new Set(['silent', 'slow', 'rate', ...limits.closed.keys()]);
  return [
    ...[...reasons].map((reason): [string, number] => [
      `connections closed: ${reason}`,
      limits.closed.get(reason) ?? 0,
    ]),
    ['presence messages dropped', limits.presenceDropped],
  ];
}

/** What fails the run: the numbers above 0, named; nothing when the counters are not available. */
export function limitHits(limits: LimitCounts | null): string[] {
  if (limits === null) return [];
  return limitNumbers(limits)
    .filter(([, count]) => count > 0)
    .map(([what, count]) => `${what} (${count})`);
}

export interface Diagnostics {
  failures: SaveFailure[];
  /** Replicas whose log could not be read: their failures are not in the list. */
  unreadLogs: string[];
  /** The failed saves the replicas' counters say there were. */
  countedFailures: number;
  replicas: string[];
  lag: Map<string, Lag>;
  /** `null` when the generator's lag was never read. */
  generatorLag: GeneratorLag | null;
  /** When the run began, and when all clients had been started and the writing phase began. */
  startedAt: number;
  writingAt: number;
  slow: SlowSample[];
  slowMs: number;
  /** `null` when the metrics of the business backend could not be read. */
  saveRequests: Map<string, SaveRequests> | null;
  /** `null` when no replica has the limit counters. */
  limits: LimitCounts | null;
}

/** How many of the slow samples the report lists. */
export const MAX_SLOW_LISTED = 100;

function cell(text: string): string {
  return text.replaceAll('|', '\\|');
}

function table(head: string[], rows: string[][]): string {
  return [head, head.map(() => '---'), ...rows]
    .map((row) => `| ${row.map(cell).join(' | ')} |`)
    .join('\n');
}

function renderFailures(d: Diagnostics): string {
  const notes: string[] = [];
  if (d.unreadLogs.length > 0)
    notes.push(`The log of ${d.unreadLogs.join(', ')} could not be read.`);
  if (d.countedFailures !== d.failures.length)
    notes.push(
      `The counters say ${d.countedFailures}, the log lines ${d.failures.length} (a killed replica loses its counters).`,
    );
  const rows = d.failures
    .toSorted((a, b) => a.at.localeCompare(b.at))
    .map((f) => [f.at, f.replica, f.boardId, f.reason]);
  const list =
    rows.length > 0
      ? table(['Time', 'Replica', 'Board', 'Reason'], rows)
      : 'No failed save in the log lines.';
  return `## Failed saves\n\n${[...notes, list].join('\n\n')}\n`;
}

function renderLag(d: Diagnostics): string {
  const row = (name: string, lag: Lag | null | undefined) => [
    name,
    lag ? formatMs(lag.ms) : 'n/a',
    lag?.at ?? 'n/a',
  ];
  const rows = [
    ...d.replicas.map((replica) => row(replica, d.lag.get(replica))),
    row('load generator', d.generatorLag),
  ];
  return `## Event-loop lag

The largest lag of each realtime replica and of the load generator, which plays all clients in one process; the time is that of the sample, the lag happened in the about 10 s before it.

${table(['Process', 'Largest lag', 'Sampled at'], rows)}
`;
}

/**
 * Whether the generator's largest stall can be what made a sample slow: without the stall's length it would not be above
 * the threshold, and it arrived between the reading before the stall and one stall length after the reading that showed
 * it (the updates that waited are handled when the generator goes on, which can be after that reading).
 */
function withinStall(sample: SlowSample, stall: GeneratorLag, slowMs: number): boolean {
  return (
    sample.ms - stall.ms <= slowMs &&
    sample.at >= Date.parse(stall.since) &&
    sample.at <= Date.parse(stall.at) + stall.ms
  );
}

function renderStallCount(d: Diagnostics): string {
  const stall = d.generatorLag;
  if (!stall) return "The load generator's lag was not read, so none can be put down to it.";
  const within = d.slow.filter((sample) => withinStall(sample, stall, d.slowMs)).length;
  return `${within} of ${d.slow.length} lie within the load generator's largest stall (${formatMs(stall.ms)}, between ${stall.since} and ${stall.at}): they arrived then, or right after, and would not be above ${d.slowMs} ms without it. These may be the generator's slowness, not the service's.`;
}

function renderSlow(d: Diagnostics): string {
  const head = `## Slow propagation samples\n\n${d.slow.length} sample(s) above ${d.slowMs} ms`;
  if (d.slow.length === 0) return `${head}.\n`;
  const listed = d.slow
    .toSorted((a, b) => b.ms - a.ms)
    .slice(0, MAX_SLOW_LISTED)
    .sort((a, b) => a.at - b.at);
  const rows = listed.map((s) => [
    new Date(s.at - s.ms).toISOString(),
    new Date(s.at).toISOString(),
    `${((s.at - d.startedAt) / 1000).toFixed(0)} s`,
    s.at < d.writingAt ? 'ramp' : 'writing',
    `${s.ms.toFixed(0)} ms`,
    s.boardId,
  ]);
  const which = d.slow.length > listed.length ? `; the ${listed.length} slowest` : '';
  const columns = ['Written', 'Arrived', 'Since start', 'Phase', 'Latency', 'Board'];
  return `${head}${which}:\n\n${table(columns, rows)}\n\n${renderStallCount(d)}\n`;
}

function renderSaveRequests(d: Diagnostics): string {
  const head = '## Business backend: document save requests';
  if (d.saveRequests === null)
    return `${head}\n\nThe metrics of the business backend could not be read.\n`;
  const rows = [...d.saveRequests]
    .filter(([, requests]) => requests.count > 0)
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([code, requests]) => [
      code,
      `${requests.count}`,
      `${((requests.seconds / requests.count) * 1000).toFixed(0)} ms`,
      bucketBound(requests, 0.95),
      bucketBound(requests, 1),
    ]);
  if (rows.length === 0)
    return `${head}\n\nIts metrics show no \`PUT /internal/boards/{boardId}/document\` in the run.\n`;
  return `${head}

\`PUT /internal/boards/{boardId}/document\` as the backend measures it (p95 and slowest: the bound of the histogram bucket). A request the realtime service gave up on may be missing or counted later.

${table(['Status', 'Requests', 'Mean', 'p95', 'Slowest'], rows)}
`;
}

function renderLimits(d: Diagnostics): string {
  const head = '## Limits on connections';
  if (d.limits === null)
    return `${head}\n\nNot available: no realtime replica gave the counters of the limits.\n`;
  const rows = limitNumbers(d.limits).map(([what, count]) => [what, `${count}`]);
  return `${head}

What the limits did in the run, over all replicas. A number above 0 fails the run.

${table(['What', 'Count'], rows)}
`;
}

/** The sections of the report about failed saves, what happened around them and the limits on connections. */
export function renderDiagnostics(d: Diagnostics): string {
  return [
    renderFailures(d),
    renderLag(d),
    renderSlow(d),
    renderSaveRequests(d),
    renderLimits(d),
  ].join('\n');
}
