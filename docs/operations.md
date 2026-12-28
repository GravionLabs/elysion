# Operations: alerts and dashboard

What to watch when Elysion runs, and what to do when an alert fires. The metrics are those of [the gateway spec](specs/gateway.md#logs-and-metrics); the rules are in
[`infra/observability/alerts.yml`](../infra/observability/alerts.yml), with tests in `alerts.test.yml` that CI runs with `promtool`.

## Start it

For development, and as an example for an operator, an overlay adds Prometheus, Alertmanager and Grafana to the stack:

```sh
pnpm dev:observability      # or: docker compose -f docker-compose.yml -f docker-compose.observability.yml up -d
```

Grafana is at `http://localhost:3030` (the dashboard **Elysion** is provisioned; there is no login, the port is bound to the loopback interface), Prometheus at
`http://localhost:9090` (Status → Rules shows the alerts), Alertmanager at `http://localhost:9093`. Ports: `GRAFANA_PORT`, `PROMETHEUS_PORT`, `ALERTMANAGER_PORT`.
`pnpm dev:stack:down` removes it with the rest; `pnpm dev:stack` alone would remove its containers as orphans.

**Alerts go nowhere yet:** the receiver in [`alertmanager.yml`](../infra/observability/alertmanager.yml) is a placeholder. Put a webhook of your chat or an
incident tool there.

**With your own Prometheus:** scrape the jobs of [`prometheus.yml`](../infra/observability/prometheus.yml) (`traefik:8082`, `bff:3000`, `realtime:3000`,
`business-backend:8080`, all on the compose network, none routed at the edge), load `alerts.yml`, and import `dashboard.json` into Grafana (it asks for the
data source). The dashboard needs the job names above. In Kubernetes the chart does this: [In Kubernetes](#in-kubernetes).

The **backup** metric comes from a file the backup service writes (`backup.prom` next to the backups). The overlay serves it with `node-exporter`'s textfile
collector alone; with your own Prometheus, point a textfile collector at the backup directory. Without the backup service the metric does not exist and
`BackupTooOld` can never fire: that is not a healthy backup, it is no backup.

The thresholds are starting values. Change them to what your load looks like, and keep `alerts.test.yml` in step (`docker run --rm --entrypoint promtool -v
$PWD/infra/observability:/w -w /w prom/prometheus:v3.5.0 test rules alerts.test.yml`).

## In Kubernetes

With the Prometheus Operator (for example `kube-prometheus-stack`) the [Helm chart](../infra/helm/elysion/README.md#monitoring) renders what scrapes, alerts and shows,
each off by default:

```yaml
monitoring:
  serviceMonitor:
    enabled: true
    labels: { release: kube-prometheus-stack } # what your operator selects by
  prometheusRule:
    enabled: true
    labels: { release: kube-prometheus-stack }
  grafanaDashboard:
    enabled: true # a ConfigMap with the label `grafana_dashboard: "1"` (`label`, `labelValue`)
```

The rules are those of `alerts.yml` and the dashboard is `dashboard.json`; what differs from the compose stack:

- With the rules or the dashboard on, the `ServiceMonitor` names its jobs `bff`, `realtime` and `business-backend` (`jobLabel`) instead of the Services
  (`<release>-bff`). Turning either on therefore changes the `job` label of series you already scrape. A scrape configuration of your own needs these job names.
- `ServiceDown` looks only at the release's namespace. A target that no longer exists (a component scaled to zero) has no `up` series and does not fire it.
- The chart does not scrape Traefik. If your Prometheus does, set `monitoring.prometheusRule.traefikJob` to that job's name: `ServiceDown` then includes it and
  `CertificateExpiresSoon` is rendered. The dashboard's "Services up" shows Traefik only under the job name `traefik`.
- `BackupTooOld` is left out: the chart runs no backup. Set `monitoring.prometheusRule.backup: true` if your Prometheus scrapes `backup.prom` of yours.
- The other rules do not filter by namespace: with two installations under one Prometheus they sum both. An operator that enforces a namespace label on rules
  (`enforcedNamespaceLabel`) keeps them apart, and then also limits the two Traefik rules to the release's namespace.
- Grafana's sidecar has to watch the release's namespace (`sidecar.dashboards.searchNamespace` in its chart).

## Health and readiness

The BFF, the realtime service and the business backend each answer two anonymous endpoints on their own port; neither is routed at the edge.

- `GET /health` is **liveness**: `200` with `{"status":"ok"}` while the process serves HTTP. It asks for nothing else, so an outage of a dependency restarts no pod.
- `GET /health/ready` is **readiness**: `200` with `{"status":"ok"}`, or `503` with `{"status":"unavailable"}` while the service cannot serve. What is missing
  is in the service's log (`Not ready: …`), not in the answer.

| Service          | Ready when                               | Not asked                                                                                               |
| ---------------- | ---------------------------------------- | ------------------------------------------------------------------------------------------------------- |
| Business backend | Postgres and the object store answer     | Keycloak, the realtime service                                                                          |
| BFF              | the business backend's `/health` answers | Keycloak                                                                                                |
| Realtime         | the business backend's `/health` answers | Valkey: rooms keep working on their own without it, and its outage would take every replica out at once |

A check has 2 seconds and its result is kept for 5 seconds, shared by all probes, so probes add no load. The Helm chart uses `/health/ready` as the readiness
probe and `/health` for start-up and liveness.

A pod that is not ready gets no requests. If all replicas are not ready, the cause is the shared dependency: look for `Not ready` in the logs, not at the pods.

## Connections that are gone

The realtime service pings every WebSocket connection each `WS_PING_INTERVAL_MS` (chart: `realtime.pingIntervalMs`; default 30000 ms) and ends one that leaves two
pings in a row unanswered, at the latest three intervals after its last sign of life ([realtime spec](specs/realtime.md#limits-of-a-connection)). `0` switches the pings
and the ending off; such a connection then stays until TCP gives up. With every ping the canvas gets a heartbeat message; one that hears nothing for two and a half
intervals shows Offline and connects again, and with `0` it does not notice a silent server by itself. The counter `elysion_realtime_connections_closed_total{reason="silent"}` counts the ends. Some
are normal (laptops that sleep, lost networks); the `info` line `WebSocket connection ended: it did not answer the pings` names the `requestId` and `userId`. A rate
that rises for many people at once points at the network or the proxy between them and the service.

## Clients that do not keep up

The realtime service closes a WebSocket connection with code `1013` when more than `WS_MAX_BUFFERED_BYTES` (chart: `realtime.maxBufferedBytes`; default 16777216) wait to be sent to it, so that a client that reads slower than its board changes cannot fill the replica's memory
([realtime spec](specs/realtime.md#limits-of-a-connection)). The canvas connects again by itself. The limit has to be larger than `MAX_DOCUMENT_BYTES` (chart:
`limits.maxDocumentBytes`), or a slow client could never finish opening a large board; `0` switches it off. The counter
`elysion_realtime_connections_closed_total{reason="slow"}` counts the closes, and the `warn` line `WebSocket connection closed: more output waits than the limit`
names the `requestId` and the bytes that waited. The same person closed again and again points at a slow network and a limit that is too low for it.

## Clients that send too much

Each connection of the realtime service may send `WS_PRESENCE_MESSAGES_PER_SECOND` presence messages (cursors, selections; chart: `realtime.presenceMessagesPerSecond`; default 100) and `WS_DOCUMENT_MESSAGES_PER_SECOND` other messages (chart: `realtime.documentMessagesPerSecond`; default 300), with ten seconds' worth at once
([realtime spec](specs/realtime.md#limits-of-a-connection)); `0` switches a budget off. Presence over the budget is dropped, which
`elysion_realtime_presence_messages_dropped_total` counts (one `warn` line per connection: `Presence messages dropped: more than the budget`). A connection over the
other budget is closed with code `1013` and the canvas connects again, which loses no edit; `elysion_realtime_connections_closed_total{reason="rate"}` counts the closes,
with the `warn` line `WebSocket connection closed: more messages than the budget`. The canvas stays far below the defaults: a rate that rises points at another or a
faulty client, or at a budget set too low.

## Logs and traces

The services log JSON lines on stdout with a `requestId` ([ADR 0025](adr/0025-structured-logging-and-log-viewer.md)); `docker compose logs <service>` reads them, and
in development `pnpm dev:logs` starts the log viewer (the Aspire dashboard, [ADR 0034](adr/0034-aspire-dashboard-as-the-dev-log-viewer.md)) and ships the logs of
the three services and Traefik to it.

**Traces** (#891) go the same way: with `pnpm dev:logs` Traefik, the BFF, the realtime service and the business backend also send OpenTelemetry spans to the viewer,
and one request from the browser is one trace through Traefik, the BFF, the business backend and its database commands (`http://localhost:18888/traces`; the
telemetry API: `curl -s http://localhost:18888/api/telemetry/traces`). Every span of a service carries the `requestId` of its log lines (Traefik's own spans do not).
The three services trace only when `OTEL_EXPORTER_OTLP_TRACES_ENDPOINT` (or `OTEL_EXPORTER_OTLP_ENDPOINT`, to which `/v1/traces` is added) is set; `docker-compose.yml`
sets it from the same variable as the logs (`LOGS_OTLP_ENDPOINT`), so without `pnpm dev:logs` nothing is traced, exported or logged about it. To send traces to your
own OTLP/HTTP collector, set the variable on the services (`OTEL_EXPORTER_OTLP_TRACES_HEADERS` for its credentials). A collector that is down costs spans, not
requests. The redaction rules of ADR 0025 apply to spans: no token, header value or URL query (the services drop the URL, path, query, header values and client
address from every span; Traefik's limits are in [the gateway spec](specs/gateway.md#logs-and-metrics)).

In Kubernetes the chart sets these for the three services: `otlp.endpoint` for the collector, `logging.level` and `logging.format` for the lines, and the key
`OTEL_EXPORTER_OTLP_HEADERS` of the Secret for its credentials (the [chart's README](../infra/helm/elysion/README.md#logs-and-traces)).

## Alerts

### ServiceDown

Traefik, the BFF, the realtime service or the business backend could not be scraped for 2 minutes (critical). The label `job` says which.

1. `docker compose ps` (or `kubectl get pods`): is it running, restarting?
2. Its log: `docker compose logs --tail 100 <service>`, or the log viewer ([ADR 0025](adr/0025-structured-logging-and-log-viewer.md)).
3. A dead BFF or Traefik is an outage for everybody; a dead realtime service freezes editing (clients reconnect on their own); a dead business backend stops board
   lists, sharing and saving. After a restart check `RealtimeSaveFailing`: boards that could not be saved meanwhile are saved by the retry.

### BffErrorRateHigh

More than 2 percent of the BFF's requests were answered with 5xx for 5 minutes (critical).

1. Which route? In Prometheus: `sum by (route, status_code) (rate(elysion_bff_http_requests_total{status_code=~"5.."}[5m]))`.
2. 502 is the business backend not answering: look at `ServiceDown` and `DatabaseErrors`. 500 is a bug: find the `requestId` in the BFF's log.

### BffLatencyHigh

The 95th percentile of the BFF's request duration is over 1 second for 5 minutes (warning).

1. The dashboard's "BFF request duration" and "Backend request duration p95": if the backend is slow too, the database is the next place (connections, locks, load).
2. If only one route is slow, that route's request in the log shows where the time went.

### RealtimeSaveFailing

A board's save failed at least once in the last 10 minutes (critical). The content is **not lost**: it is held in memory and saved again with a growing delay, up to
30 seconds. It is lost if the realtime service stops before a save works.

1. The realtime log says why (`Saving board … failed`): the business backend down, a database error, or a document the backend refuses (too large).
2. Do not restart the realtime service while saves fail. Fix the cause (`ServiceDown`, `DatabaseErrors`); the next retry saves.
3. The alert resolves 10 minutes after the last failure.

### RealtimeConnectionsHigh

One realtime instance holds more than 1000 WebSocket connections for 5 minutes (warning). The service has no hard limit of its own; this is a threshold to
tune to what one replica serves well. See the memory and the event loop of the process (`process_*`, `nodejs_*` in the same endpoint). More replicas share the
load: the instances relay updates over Valkey ([realtime spec](specs/realtime.md)), but one board is held by every instance that has a client on it.

### AuthRefusalsHigh

More than half of the requests that Traefik sends to the BFF's check (`/api/auth/verify`) were refused with 401 for 10 minutes (warning). Some are normal (an
expired token before the client refreshes it); a majority is not.

1. A token signed by a key the BFF does not know: Keycloak's keys changed, or the BFF's `OIDC_JWKS_URI` or `OIDC_ISSUER` is wrong (compare with the realm).
2. A client in a loop with an old token, or a script probing the API: the BFF's log names the user and request id of each refusal, never the token.

### BackupTooOld

The last good backup finished more than 36 hours ago (critical).

1. `docker compose --profile backup logs --tail 50 backup`: the last line of each run is `backup ok …` or `backup FAILED: <why>`.
2. Is the container running, is `BACKUP_CRON` right, is the disk full, can it reach Postgres and the object store?
3. Run one by hand: `docker compose --profile backup run --rm backup backup.sh`. See [Back up and restore](self-hosting.md#back-up-and-restore).

### DatabaseErrors

The business backend got more than 3 errors from Postgres in 2 minutes (critical).

1. Is Postgres up and accepting connections (`pg_isready`), and the disk not full? Is the connection limit reached?
2. The backend's log has the exception; `elysion_backend_db_commands_total{outcome="error"}` shows when it began.
3. Everything that needs the database fails with 5xx meanwhile: expect `BffErrorRateHigh` and `RealtimeSaveFailing` with it.

### WebhookOutboxGrowing

More than 100 webhook deliveries wait to be sent, and the number kept growing for 30 minutes (warning). The metric is
`elysion_webhook_outbox_pending` of the business backend (every instance reports the whole outbox); `elysion_webhook_delivery_attempts_total` counts
the attempts by `outcome` (`succeeded`, `retry`, `failed`). See [webhooks.md](webhooks.md).

1. Is the worker running? The backend logs `A pass of the webhook worker failed` when a pass fails (the database, usually: expect
   `DatabaseErrors` with it). `WEBHOOKS_WORKER_ENABLED=false` on every instance stops all sending.
2. Is one receiver slow or down? The log has a line per failed attempt (`Webhook <id> to <host>: <event> failed`), with the host and never the
   path. A dead receiver's deliveries wait between retries (up to an hour apart) and are given up after 24 hours, when its webhook is
   switched off: the outbox then shrinks by itself. In SQL: `SELECT "EndpointId", count(*) FROM "WebhookDeliveries" WHERE "Status" = 'Pending'
   GROUP BY 1 ORDER BY 2 DESC;`.
3. Is it real traffic? Every change of a board with webhooks is an event per webhook (content changes at most once a minute per board). A
   busy instance with many webhooks may need a higher threshold: change it here and in `alerts.test.yml`.
4. To stop a receiver at once, switch its webhook off in the board's Share dialog or the administration (or delete it): what waits for it is
   given up at once, so the gauge drops on the worker's next pass. Switching it on again does not send those deliveries again.

### CertificateExpiresSoon

A certificate Traefik serves expires in less than 14 days (warning). Traefik reports it only when it serves TLS (the demo does not), so the alert exists for
a deployment that terminates TLS in Traefik. Renew the certificate (or fix the renewal that should have happened), then check that Traefik reloaded it:
`traefik_tls_certs_not_after`.
