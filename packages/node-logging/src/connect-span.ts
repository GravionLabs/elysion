import type { IncomingMessage } from 'node:http';
import {
  context,
  propagation,
  ROOT_CONTEXT,
  SpanKind,
  SpanStatusCode,
  trace,
} from '@opentelemetry/api';
import { sanitizeUrl } from './options.js';
import { type ConnectionContext, REQUEST_ID_ATTRIBUTE } from './request-id.js';

/** The connect span of a WebSocket connection: started at the upgrade, ended once the connection is let in or refused. */
export interface ConnectSpan {
  /** Runs `work` with this span as the current one: what it calls (the token check, loading the board) are its children. */
  run<T>(work: () => T): T;
  /** Ends the span; `admitted: false` marks it as an error. */
  end(outcome: { admitted: boolean }): void;
}

/**
 * Starts the span of a WebSocket connect (`WebSocket connect /yjs`) as a child of the trace context of the upgrade
 * request (Traefik's span), with the connection's request id. The HTTP instrumentation does not see an upgrade: it is
 * an `upgrade` event of the server, not a `request`. Without tracing this is the API's no-op span.
 */
export function startConnectSpan(
  request: IncomingMessage,
  connection: ConnectionContext,
): ConnectSpan {
  const parent = propagation.extract(ROOT_CONTEXT, request.headers);
  const span = trace.getTracer('elysion').startSpan(
    `WebSocket connect ${sanitizeUrl(request.url)}`,
    {
      kind: SpanKind.SERVER,
      attributes: {
        [REQUEST_ID_ATTRIBUTE]: connection.requestId,
        'http.request.method': request.method ?? 'GET',
      },
    },
    parent,
  );
  const active = trace.setSpan(parent, span);
  return {
    run: (work) => context.with(active, work),
    end: ({ admitted }) => {
      if (!admitted) {
        span.setStatus({ code: SpanStatusCode.ERROR, message: 'connection refused' });
      }
      span.end();
    },
  };
}
