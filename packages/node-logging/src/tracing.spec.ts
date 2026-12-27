import type * as Http from 'node:http';
import { createRequire } from 'node:module';
import type { AddressInfo } from 'node:net';
import { context, ROOT_CONTEXT, SpanKind, SpanStatusCode, trace } from '@opentelemetry/api';
import { InMemorySpanExporter, type ReadableSpan } from '@opentelemetry/sdk-trace';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { startConnectSpan } from './connect-span.js';
import { createConnectionContext, requestIdMiddleware, runInConnection } from './request-id.js';
import { REDACTED_ATTRIBUTES, startTracing, type Tracing, tracesEndpoint } from './tracing.js';

describe('tracesEndpoint', () => {
  it('is off without an endpoint, takes the traces endpoint as it is and the general one with /v1/traces', () => {
    expect(tracesEndpoint({})).toBeUndefined();
    expect(tracesEndpoint({ OTEL_EXPORTER_OTLP_TRACES_ENDPOINT: '  ' })).toBeUndefined();
    expect(
      tracesEndpoint({ OTEL_EXPORTER_OTLP_TRACES_ENDPOINT: 'http://viewer:18890/v1/traces' }),
    ).toBe('http://viewer:18890/v1/traces');
    expect(tracesEndpoint({ OTEL_EXPORTER_OTLP_ENDPOINT: 'http://viewer:18890/' })).toBe(
      'http://viewer:18890/v1/traces',
    );
    expect(
      tracesEndpoint({ OTEL_EXPORTER_OTLP_ENDPOINT: `http://viewer:18890${'/'.repeat(10_000)}` }),
    ).toBe('http://viewer:18890/v1/traces');
    expect(
      tracesEndpoint({
        OTEL_EXPORTER_OTLP_ENDPOINT: 'http://other:1',
        OTEL_EXPORTER_OTLP_TRACES_ENDPOINT: 'http://viewer:2/v1/traces',
      }),
    ).toBe('http://viewer:2/v1/traces');
  });

  it('refuses what is no http(s) URL', () => {
    expect(() => tracesEndpoint({ OTEL_EXPORTER_OTLP_TRACES_ENDPOINT: 'not a url' })).toThrow(
      /OTEL_EXPORTER_OTLP_TRACES_ENDPOINT must be an http\(s\) URL/,
    );
    expect(() => tracesEndpoint({ OTEL_EXPORTER_OTLP_ENDPOINT: 'ftp://host' })).toThrow(
      /OTEL_EXPORTER_OTLP_ENDPOINT/,
    );
  });

  it('leaves the value out of the message, as it may carry credentials', () => {
    expect(() => tracesEndpoint({ OTEL_EXPORTER_OTLP_ENDPOINT: 'ftp://user:secret@host' })).toThrow(
      expect.objectContaining({ message: expect.not.stringContaining('secret') }),
    );
  });
});

describe('startTracing', () => {
  let tracing: Tracing | undefined;

  afterEach(async () => {
    await tracing?.shutdown();
    tracing = undefined;
    vi.restoreAllMocks();
  });

  it('registers nothing without an endpoint: the API stays the no-op it is', () => {
    tracing = startTracing({ service: 'elysion-bff', env: {} });

    expect(tracing).toBeUndefined();
    const span = trace.getTracer('test').startSpan('nothing');
    expect(span.isRecording()).toBe(false);
    span.end();
  });

  it('logs nothing and fails nothing when the viewer cannot be reached', async () => {
    const errors = vi.spyOn(console, 'error');
    const warnings = vi.spyOn(console, 'warn');
    tracing = startTracing({
      service: 'elysion-bff',
      // Port 1 on the loopback: nothing listens there, the connection is refused.
      env: { OTEL_EXPORTER_OTLP_TRACES_ENDPOINT: 'http://127.0.0.1:1/v1/traces' },
    });
    expect(tracing).toBeDefined();
    const span = trace.getTracer('test').startSpan('lost');
    expect(span.isRecording()).toBe(true);
    span.end();
    // Past the batch delay (1 s): the export has been tried and refused by then.
    await new Promise((resolve) => setTimeout(resolve, 1500));

    expect(errors).not.toHaveBeenCalled();
    expect(warnings).not.toHaveBeenCalled();
    // Not awaited: the last export is retried for seconds and then given up, which is all a shutdown can do.
    void tracing?.shutdown();
    tracing = undefined;
  });

  it('traces a request in and the fetch it makes, with the requestId, the trace context passed on and no URL or header', async () => {
    const exporter = new InMemorySpanExporter();
    tracing = startTracing({
      service: 'elysion-bff',
      env: {},
      exporter,
      ignorePaths: ['/health'],
    });
    // Loaded after the instrumentation is registered, the way the service loads it (its first import starts tracing).
    const http = createRequire(import.meta.url)('node:http') as typeof Http;

    const downstreamHeaders: Http.IncomingHttpHeaders[] = [];
    const downstream = http.createServer((request, response) => {
      downstreamHeaders.push(request.headers);
      response.end('ok');
    });
    const middleware = requestIdMiddleware();
    const upstream = http.createServer((request, response) => {
      middleware(request, response, () => {
        // What Express sets once a route matches.
        Object.assign(request, { baseUrl: '/api', route: { path: '/boards' } });
        const { port } = downstream.address() as AddressInfo;
        fetch(`http://127.0.0.1:${port}/invitations/secret-token/accept?token=abc`)
          .then((reply) => reply.text())
          .then(
            () => response.end('done'),
            () => response.writeHead(500).end(),
          );
      });
    });
    await Promise.all(
      [downstream, upstream].map(
        (server) => new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve)),
      ),
    );
    const { port } = upstream.address() as AddressInfo;
    const downstreamAddress = downstream.address() as AddressInfo;
    try {
      const call = (path: string) =>
        new Promise<void>((resolve, reject) => {
          http
            .get(
              {
                host: '127.0.0.1',
                port,
                path,
                headers: { 'x-request-id': 'req-abcdef12', 'user-agent': 'secret-agent' },
              },
              (response) => {
                response.resume();
                response.on('end', resolve);
              },
            )
            .on('error', reject);
        });
      // Outside any trace, so that the incoming request starts one.
      await context.with(ROOT_CONTEXT, () => call('/api/boards?token=abc'));
      await context.with(ROOT_CONTEXT, () => call('/health'));
      // The way out to an ignored path: a readiness probe's call to another service's `/health`.
      await context.with(ROOT_CONTEXT, async () => {
        await (await fetch(`http://127.0.0.1:${downstreamAddress.port}/health`)).text();
      });
      await tracing?.forceFlush();
    } finally {
      await Promise.all(
        [downstream, upstream].map((server) => new Promise((resolve) => server.close(resolve))),
      );
    }

    const spans = exporter.getFinishedSpans();
    // Of the two fetches to the downstream server only the one that is not to `/health` got a span.
    const { port: downstreamPort } = downstreamAddress;
    expect(
      spans.filter(
        (span) =>
          span.kind === SpanKind.CLIENT && span.attributes['server.port'] === downstreamPort,
      ),
    ).toHaveLength(1);
    const incoming = spans.find(
      (span) => span.kind === SpanKind.SERVER && span.attributes.requestId === 'req-abcdef12',
    );
    const outgoing = spans.find(
      (span) => span.kind === SpanKind.CLIENT && span.attributes['server.address'],
    );
    expect(incoming).toBeDefined();
    expect(outgoing).toBeDefined();
    // The fetch is a child of the incoming request and carries its id; the downstream server got the trace context.
    expect(outgoing?.spanContext().traceId).toBe(incoming?.spanContext().traceId);
    expect(outgoing?.attributes.requestId).toBe('req-abcdef12');
    const traceparent = downstreamHeaders[0]?.traceparent;
    expect(traceparent).toContain(incoming?.spanContext().traceId);
    // The health check got no span of the upstream server: only the first request did.
    const upstreamSpans = spans.filter(
      (span: ReadableSpan) =>
        span.kind === SpanKind.SERVER && span.attributes['server.port'] === port,
    );
    expect(upstreamSpans).toEqual([incoming]);
    // Named by the route pattern, as the log line is.
    expect(incoming?.name).toBe('GET /api/boards');
    expect(incoming?.attributes['http.route']).toBe('/api/boards');
    for (const span of spans) {
      for (const key of REDACTED_ATTRIBUTES) {
        expect(span.attributes).not.toHaveProperty(key);
      }
      expect(JSON.stringify(span.attributes)).not.toMatch(/secret|token=abc/);
      expect(span.name).not.toMatch(/secret|token/);
    }
  });

  it('gives a WebSocket connect a span below the upgrade request trace, with the connection id', async () => {
    const exporter = new InMemorySpanExporter();
    tracing = startTracing({ service: 'elysion-realtime', env: {}, exporter });
    const traceId = '0af7651916cd43dd8448eb211c80319c';
    const request = {
      method: 'GET',
      url: '/yjs?board=b-1&token=secret',
      headers: {
        'x-request-id': 'req-connect1',
        traceparent: `00-${traceId}-b7ad6b7169203331-01`,
      },
    } as unknown as Http.IncomingMessage;
    const connection = createConnectionContext(request);

    const connect = startConnectSpan(request, connection);
    runInConnection(connection, () =>
      connect.run(() => trace.getTracer('test').startSpan('load board').end()),
    );
    connect.end({ admitted: false });
    await tracing?.forceFlush();

    const spans = exporter.getFinishedSpans();
    const span = spans.find((candidate) => candidate.name === 'WebSocket connect /yjs');
    const child = spans.find((candidate) => candidate.name === 'load board');
    expect(span?.spanContext().traceId).toBe(traceId);
    expect(span?.parentSpanContext?.spanId).toBe('b7ad6b7169203331');
    expect(span?.attributes.requestId).toBe('req-connect1');
    expect(span?.status.code).toBe(SpanStatusCode.ERROR);
    expect(child?.parentSpanContext?.spanId).toBe(span?.spanContext().spanId);
    expect(child?.attributes.requestId).toBe('req-connect1');
  });
});
