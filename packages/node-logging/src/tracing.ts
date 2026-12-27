import { readFileSync } from 'node:fs';
import type { IncomingMessage } from 'node:http';
import { parseEnv } from 'node:util';
import { context, propagation, trace } from '@opentelemetry/api';
import { AsyncLocalStorageContextManager } from '@opentelemetry/context-async-hooks';
import { W3CTraceContextPropagator } from '@opentelemetry/core';
import { OTLPTraceExporter } from '@opentelemetry/exporter-trace-otlp-proto';
import { registerInstrumentations } from '@opentelemetry/instrumentation';
import { HttpInstrumentation } from '@opentelemetry/instrumentation-http';
import { UndiciInstrumentation } from '@opentelemetry/instrumentation-undici';
import { resourceFromAttributes } from '@opentelemetry/resources';
import {
  BatchSpanProcessor,
  type ReadableSpan,
  type Span,
  type SpanExporter,
  type SpanProcessor,
  TracerProvider,
} from '@opentelemetry/sdk-trace';
import { parseHeaders } from './otlp.js';
import { routeOf, sanitizeUrl } from './options.js';
import { currentRequestId, REQUEST_ID_ATTRIBUTE } from './request-id.js';

export { REQUEST_ID_ATTRIBUTE };

/**
 * Attributes the instrumentations set that carry a URL, its query, a header value or the client's address: none of them
 * reaches the viewer (ADR 0025). The WS token travels in the query of /yjs, an invitation's secret in its path
 * (`/api/invitations/<token>/accept`); the route pattern (`http.route`) and the span name say what was called instead.
 */
export const REDACTED_ATTRIBUTES: readonly string[] = [
  'url.full',
  'url.path',
  'url.query',
  'url.original',
  'http.url',
  'http.target',
  'user_agent.original',
  'user_agent.synthetic.type',
  'http.user_agent',
  'client.address',
  'http.client_ip',
];
const REDACTED_PREFIXES = ['http.request.header.', 'http.response.header.'];

function isRedacted(key: string): boolean {
  return REDACTED_ATTRIBUTES.includes(key) || REDACTED_PREFIXES.some((p) => key.startsWith(p));
}

/** `value` without the slashes at its end; a loop, as a regular expression on `/+$` backtracks on many slashes. */
function withoutTrailingSlashes(value: string): string {
  let end = value.length;
  while (end > 0 && value[end - 1] === '/') {
    end--;
  }
  return value.slice(0, end);
}

/**
 * The OTLP/HTTP traces endpoint from the environment: `OTEL_EXPORTER_OTLP_TRACES_ENDPOINT` as it is, or
 * `OTEL_EXPORTER_OTLP_ENDPOINT` with `/v1/traces` (the OpenTelemetry convention). `undefined` when neither is set: then
 * nothing is traced. A value that is no http(s) URL is an error (whose message leaves the value out: it may carry
 * credentials).
 */
export function tracesEndpoint(env: Record<string, string | undefined>): string | undefined {
  const own = env.OTEL_EXPORTER_OTLP_TRACES_ENDPOINT?.trim();
  const base = env.OTEL_EXPORTER_OTLP_ENDPOINT?.trim();
  const [name, value] = own
    ? ['OTEL_EXPORTER_OTLP_TRACES_ENDPOINT', own]
    : base
      ? ['OTEL_EXPORTER_OTLP_ENDPOINT', `${withoutTrailingSlashes(base)}/v1/traces`]
      : [undefined, undefined];
  if (value === undefined) {
    return undefined;
  }
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw new Error(`${name} must be an http(s) URL`);
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    throw new Error(`${name} must be an http(s) URL`);
  }
  return value;
}

/**
 * Every span gets the id of the request it belongs to (the incoming request's is set by {@link settleRequestId} once it
 * is settled), and loses what {@link REDACTED_ATTRIBUTES} names before it ends, so that no exporter ever sees it.
 */
export class ElysionSpanProcessor implements SpanProcessor {
  onStart(span: Span): void {
    const requestId = currentRequestId();
    if (requestId !== undefined) {
      span.setAttribute(REQUEST_ID_ATTRIBUTE, requestId);
    }
  }

  onEnding(span: Span): void {
    redactAttributes(span.attributes);
  }

  onEnd(span: ReadableSpan): void {
    // Already done in onEnding, which the SDK calls first; kept for a span that skipped it.
    redactAttributes(span.attributes);
  }

  forceFlush(): Promise<void> {
    return Promise.resolve();
  }

  shutdown(): Promise<void> {
    return Promise.resolve();
  }
}

function redactAttributes(attributes: Record<string, unknown>): void {
  for (const key of Object.keys(attributes)) {
    if (isRedacted(key)) {
      // oxlint-disable-next-line typescript/no-dynamic-delete -- the attributes of a span are a plain record
      delete attributes[key];
    }
  }
}

export interface TracingOptions {
  /** `elysion-bff` or `elysion-realtime`: the `service.name` of the resource. */
  service: string;
  /** The environment; `process.env` with the values of `dotenvPath` below it when unset. */
  env?: Record<string, string | undefined>;
  /** A `.env` file whose values count where the environment has none (an app run on the host). */
  dotenvPath?: string;
  /** Paths (without query) that get no span, in and out: health checks and metrics run every few seconds. */
  ignorePaths?: readonly string[];
  /** Instead of the OTLP exporter: a test reads the spans here. */
  exporter?: SpanExporter;
}

export interface Tracing {
  /** Exports the spans that have ended so far. */
  forceFlush(): Promise<void>;
  /** Sends what is left and takes the instrumentation and the global provider down again. */
  shutdown(): Promise<void>;
}

function readDotenv(path: string | undefined): Record<string, string> {
  if (path === undefined) {
    return {};
  }
  try {
    return parseEnv(readFileSync(path, 'utf8')) as Record<string, string>;
  } catch {
    return {}; // no file: nothing to add
  }
}

/**
 * Traces for a Node service (#891): spans for HTTP in (`node:http`) and out (`fetch`), W3C trace context taken from and
 * passed on with every request, the request id as an attribute, exported over OTLP/HTTP (protobuf) like the logs.
 * Off unless {@link tracesEndpoint} finds an endpoint: then this returns `undefined`, registers nothing and the
 * OpenTelemetry API stays the no-op it is by default. Call it before anything loads `node:http` (the service's first import).
 * An exporter that cannot reach the viewer drops the spans (a bounded queue) and logs nothing: a request never waits for it.
 */
export function startTracing(options: TracingOptions): Tracing | undefined {
  const env = options.env ?? { ...readDotenv(options.dotenvPath), ...process.env };
  const endpoint = tracesEndpoint(env);
  if (endpoint === undefined && options.exporter === undefined) {
    return undefined;
  }
  const exporter =
    options.exporter ??
    new OTLPTraceExporter({
      url: endpoint,
      headers: parseHeaders(
        env.OTEL_EXPORTER_OTLP_TRACES_HEADERS ?? env.OTEL_EXPORTER_OTLP_HEADERS,
      ),
    });
  const provider = new TracerProvider({
    resource: resourceFromAttributes({ 'service.name': options.service }),
    spanProcessors: [
      new ElysionSpanProcessor(),
      new BatchSpanProcessor({ exporter, scheduledDelayMillis: 1000, maxQueueSize: 2048 }),
    ],
  });
  const contextManager = new AsyncLocalStorageContextManager().enable();
  context.setGlobalContextManager(contextManager);
  propagation.setGlobalPropagator(new W3CTraceContextPropagator());
  trace.setGlobalTracerProvider(provider);

  const ignored = options.ignorePaths ?? [];
  const unregister = registerInstrumentations({
    tracerProvider: provider,
    instrumentations: [
      new HttpInstrumentation({
        ignoreIncomingRequestHook: (request) => ignored.includes(sanitizeUrl(request.url)),
        // The route pattern of an incoming request, as in the log line (`GET /api/boards/:id`), once Express has matched
        // it; an outgoing request (a ClientRequest) has none.
        applyCustomAttributesOnSpan: (span, request) => {
          const route = routeOf(request as IncomingMessage);
          if (route !== 'unmatched') {
            span.setAttribute('http.route', route);
            span.updateName(`${request.method ?? 'GET'} ${route}`);
          }
        },
      }),
      // The same paths on the way out: the readiness probe asks the business backend for `/health` every few seconds.
      new UndiciInstrumentation({
        ignoreRequestHook: (request) => ignored.includes(sanitizeUrl(request.path)),
      }),
    ],
  });

  return {
    forceFlush: () => provider.forceFlush(),
    async shutdown() {
      unregister();
      trace.disable();
      propagation.disable();
      context.disable();
      // A viewer that is down fails the last export: the spans are lost, which is no reason to fail the shutdown.
      await provider.shutdown().catch(() => undefined);
    },
  };
}
