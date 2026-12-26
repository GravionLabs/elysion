import { describe, expect, it } from 'vitest';
import {
  type Diagnostics,
  type Lag,
  type SaveRequests,
  addLagSample,
  addSaveRequestGrowth,
  failureReason,
  parseSaveFailures,
  parseSaveRequests,
  renderDiagnostics,
} from './diagnostics.js';

const line = (message: string, timestamp = '2026-01-01T10:00:00.000Z') =>
  JSON.stringify({ timestamp, level: 'error', service: 'elysion-realtime', message });

describe('parseSaveFailures', () => {
  it('reads time, board and reason of the three failed-save messages', () => {
    const log = [
      line(
        'Saving board b1 failed (attempt 2), retrying in 1000 ms: TimeoutError: The operation was aborted due to timeout',
      ),
      line(
        'Saving board b2 failed 5 times and nobody is connected, dropping its unsaved state: Error: Document store answered 503, expected 204',
        '2026-01-01T10:00:01.000Z',
      ),
      line(
        'Saving board b3 was refused (404), giving up: Document store answered 404, expected 204',
      ),
    ].join('\n');

    expect(parseSaveFailures(log, 'r1')).toEqual([
      { at: '2026-01-01T10:00:00.000Z', replica: 'r1', boardId: 'b1', reason: 'timeout' },
      { at: '2026-01-01T10:00:01.000Z', replica: 'r1', boardId: 'b2', reason: 'status 503 (5xx)' },
      { at: '2026-01-01T10:00:00.000Z', replica: 'r1', boardId: 'b3', reason: 'status 404 (4xx)' },
    ]);
  });

  it('passes over other lines, also ones that are no JSON', () => {
    const log = [
      '',
      'plain text',
      'null',
      '42',
      line('Reporting comment changes of board b1 failed: Error: x'),
    ].join('\n');

    expect(parseSaveFailures(log, 'r1')).toEqual([]);
  });

  it('keeps the error itself as the reason when it is neither a timeout nor a status', () => {
    expect(failureReason('TypeError: fetch failed')).toBe('TypeError: fetch failed');
  });
});

describe('addLagSample', () => {
  const metrics = (seconds: string) =>
    `# HELP nodejs_eventloop_lag_max_seconds x\nnodejs_eventloop_lag_max_seconds ${seconds}\n`;

  it('keeps the largest lag of a replica with the time of its sample', () => {
    const lag = new Map<string, Lag>();
    addLagSample(lag, 'r1', metrics('0.02'), 't1');
    addLagSample(lag, 'r1', metrics('1.5'), 't2');
    addLagSample(lag, 'r1', metrics('0.01'), 't3');
    addLagSample(lag, 'r2', metrics('Nan'), 't1');
    addLagSample(lag, 'r3', '', 't1');

    expect([...lag]).toEqual([['r1', { ms: 1500, at: 't2' }]]);
  });
});

const backend = (count: number, slow: number, code = '204') => {
  const labels = `code="${code}",method="PUT",controller="",action="",endpoint="/internal/boards/{boardId}/document"`;
  return [
    `http_request_duration_seconds_sum{${labels}} ${(count - slow) * 0.01 + slow * 3}`,
    `http_request_duration_seconds_count{${labels}} ${count}`,
    `http_request_duration_seconds_bucket{${labels},le="0.016"} ${count - slow}`,
    `http_request_duration_seconds_bucket{${labels},le="4.096"} ${count}`,
    `http_request_duration_seconds_bucket{${labels},le="+Inf"} ${count}`,
    `http_request_duration_seconds_count{${labels.replace('PUT', 'GET')}} 99`,
    `http_request_duration_seconds_count{code="200",method="PUT",endpoint="/boards/{id}"} 99`,
  ].join('\n');
};

describe('business backend save requests', () => {
  it('reads only the PUT of the document, by status', () => {
    const parsed = parseSaveRequests(backend(10, 1));

    expect([...parsed.keys()]).toEqual(['204']);
    expect(parsed.get('204')?.count).toBe(10);
    expect(parsed.get('204')?.buckets.get(0.016)).toBe(9);
    expect(parsed.get('204')?.buckets.get(Number.POSITIVE_INFINITY)).toBe(10);
  });

  it('adds what the histograms grew by, from 0 after a restart', () => {
    const total = new Map<string, SaveRequests>();
    addSaveRequestGrowth(
      total,
      parseSaveRequests(backend(10, 1)),
      parseSaveRequests(backend(30, 2)),
    );
    expect(total.get('204')?.count).toBe(20);
    expect(total.get('204')?.buckets.get(0.016)).toBe(19);

    addSaveRequestGrowth(
      total,
      parseSaveRequests(backend(10, 1)),
      parseSaveRequests(backend(3, 0)),
    );
    expect(total.get('204')?.count).toBe(23);
    expect(total.get('204')?.buckets.get(0.016)).toBe(22);
  });
});

describe('renderDiagnostics', () => {
  const empty: Diagnostics = {
    failures: [],
    unreadLogs: [],
    countedFailures: 0,
    replicas: ['r1'],
    lag: new Map(),
    slow: [],
    slowMs: 1000,
    saveRequests: null,
  };

  it('says what is not there', () => {
    const report = renderDiagnostics(empty);

    expect(report).toContain('No failed save in the log lines.');
    expect(report).toContain('| r1 | n/a | n/a |');
    expect(report).toContain('0 sample(s) above 1000 ms.');
    expect(report).toContain('could not be read');
    expect(renderDiagnostics({ ...empty, saveRequests: new Map() })).toContain('show no `PUT');
  });

  it('lists failures, lag, slow samples and save durations', () => {
    const at = Date.parse('2026-01-01T10:00:09.500Z');
    const report = renderDiagnostics({
      ...empty,
      failures: [{ at: 'T2', replica: 'r1', boardId: 'b1', reason: 'timeout' }],
      unreadLogs: ['r2'],
      countedFailures: 2,
      lag: new Map([['r1', { ms: 250, at: 'T1' }]]),
      slow: [{ at, ms: 9500, boardId: 'b1' }],
      saveRequests: parseSaveRequests(backend(10, 1)),
    });

    expect(report).toContain('| T2 | r1 | b1 | timeout |');
    expect(report).toContain('The log of r2 could not be read.');
    expect(report).toContain('The counters say 2, the log lines 1');
    expect(report).toContain('| r1 | 250 ms | T1 |');
    expect(report).toContain(
      '| 2026-01-01T10:00:00.000Z | 2026-01-01T10:00:09.500Z | 9500 ms | b1 |',
    );
    expect(report).toContain('| 204 | 10 | 309 ms | ≤ 4096 ms | ≤ 4096 ms |');
  });

  it('lists the slowest samples in the order of time and says how many there were', () => {
    const slow = Array.from({ length: 150 }, (_, i) => ({
      at: 1_000_000 + i * 10_000,
      ms: 1001 + i,
      boardId: 'b',
    }));
    const report = renderDiagnostics({ ...empty, slow });

    expect(report).toContain('150 sample(s) above 1000 ms; the 100 slowest:');
    expect(report).not.toContain('| 1050 ms |');
    expect(report.indexOf('| 1051 ms |')).toBeLessThan(report.indexOf('| 1150 ms |'));
  });
});
