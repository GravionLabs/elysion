// Traces (#891): the first import of main.ts, so that the HTTP instrumentation is in place before Nest and Express load
// `node:http`. Off unless OTEL_EXPORTER_OTLP_TRACES_ENDPOINT (or OTEL_EXPORTER_OTLP_ENDPOINT) is set, in the environment
// or in apps/realtime/.env (docs/specs/realtime.md "Logging").
import { startTracing } from '@elysion/node-logging/tracing';

try {
  startTracing({
    service: 'elysion-realtime',
    dotenvPath: '.env',
    // Health checks and metrics run every few seconds: no span, as they get no info line.
    ignorePaths: ['/health', '/health/ready', '/metrics'],
  });
} catch (error) {
  // A setting that is no URL: a readable message instead of a stack trace, as for the rest of the configuration.
  console.error(error instanceof Error ? error.message : String(error));
  process.exit(1);
}
