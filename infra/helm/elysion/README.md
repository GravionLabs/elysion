# Elysion Helm chart

Deploys the four application services (frontend, BFF, realtime, business backend) and, for Traefik, the edge resources
(`Middleware` for forwardAuth, CORS and the rate limit, and one `IngressRoute` with the routes of the dev stack:
`/api`, `/yjs`, `/`). Decision and reasoning: [ADR 0018](../../../docs/adr/0018-kubernetes-packaging.md).

**Not in the chart:** Postgres, Valkey, the object store and Keycloak. They are external services; the chart only
needs their addresses, and the passwords are in a Secret you provide. The Traefik controller (with its CRDs) has to
be installed in the cluster.

```sh
helm upgrade --install elysion infra/helm/elysion -n elysion \
  -f infra/helm/elysion/values-kind.yaml       # or your own values file
helm lint infra/helm/elysion -f infra/helm/elysion/values-kind.yaml
```

[`values.schema.json`](values.schema.json) describes every value with its type: `helm install`, `upgrade`, `template` and `lint` fail on a
name the chart does not know (a typo) and on a value of the wrong type (`replicas.bff: two`, a quoted `'true'` for a switch). Free are only the
keys of `secrets.values`, `monitoring.serviceMonitor.labels` and `monitoring.prometheusRule.labels`, and under `resources.*` the names of huge pages (`hugepages-2Mi`) and extended
resources (`vendor.example/gpu`). A new value goes into `values.yaml` and into the schema.

## Values you have to set

| Value                    | Meaning                                                                                         |
| ------------------------ | ----------------------------------------------------------------------------------------------- |
| `oidc.issuerUrl`         | The Keycloak realm URL **as it appears in the tokens** (what the browser logs in at). Required. |
| `objectStore.endpoint`   | The S3 API that keeps the files (images) of boards. Required.                                   |
| `secrets.existingSecret` | Name of the Secret below (default `elysion-secrets`); it has to exist.                          |

## All values

The defaults are in [`values.yaml`](values.yaml). [`values-production.example.yaml`](values-production.example.yaml) puts the settings of a real cluster together (two replicas, the job, the autoscaler, the policies, tracing, a TLS Secret, the redirect and HSTS; every host is a `*.example` placeholder).

### Images, replicas and pods

| Value                                                       | Meaning                                                                                                                                                                                                     |
| ----------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `images.<component>.*`                                      | `repository`, `tag` and `pullPolicy` of the four images (`frontend`, `bff`, `realtime`, `businessBackend`; built from the repository's Dockerfiles).                                                        |
| `imagePullSecrets`                                          | Pull secrets of a private registry (`[{ name: ... }]`), for every pod and the migration job.                                                                                                                |
| `replicas.<component>`                                      | Replicas per component. With more than one, a PodDisruptionBudget (`minAvailable: 1`) and a spread over nodes are rendered.                                                                                 |
| `resources.<component>`                                     | Requests and limits of each component.                                                                                                                                                                      |
| `shutdown.preStopSeconds`                                   | Seconds a stopping pod keeps serving before SIGTERM (5; 0: no sleep).                                                                                                                                       |
| `extraEnv.<component>`                                      | More environment variables, in the form of a container's `env`. An entry with the name of one the chart sets replaces it. The migration job gets the `businessBackend` ones.                                |
| `podAnnotations`, `nodeSelector`, `tolerations`, `affinity` | For every pod, the migration job too.                                                                                                                                                                       |
| `components.<component>.*`                                  | The same four for one component (`businessBackend` includes the migration job). `podAnnotations` are added to the ones for all pods and win on a shared key; the other three replace them, also when empty. |

### Sign-in

| Value                                                   | Meaning                                                                                                                          |
| ------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------- |
| `oidc.issuerUrl`                                        | The Keycloak realm URL as it appears in the tokens. Required.                                                                    |
| `oidc.audience`, `oidc.clientId`                        | Audience of the API's tokens and the frontend's client (`elysion-bff`, `elysion-frontend`).                                      |
| `oidc.idpHint`                                          | Alias of the realm's identity provider: the login goes straight to it.                                                           |
| `oidc.jwksUri`                                          | Where the services fetch the realm's keys, when that differs from the issuer (cluster-internal URL).                             |
| `signUp.enabled`                                        | Sign-up from an invitation link (ADR 0035), off by default.                                                                      |
| `signUp.keycloakUrl`, `signUp.realm`, `signUp.clientId` | Where the BFF reaches Keycloak (without `/realms`; required with `signUp.enabled`), the realm and the BFF's confidential client. |

### Logs and traces

| Value            | Meaning                                                                                                                                                                                    |
| ---------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `logging.level`  | `LOG_LEVEL` of the BFF, the realtime service and the business backend: `trace` to `fatal` (empty: `info`).                                                                                 |
| `logging.format` | `LOG_FORMAT`: `json` or `text` (empty: `json` in a container).                                                                                                                             |
| `otlp.endpoint`  | Base URL of an OpenTelemetry collector that takes OTLP over HTTP (protobuf), without `/v1/...`. Empty: nothing is traced or sent. Credentials: `OTEL_EXPORTER_OTLP_HEADERS` in the Secret. |
| `otlp.logs`      | Send the log lines to `<endpoint>/v1/logs` too (on); the traces always go to `<endpoint>/v1/traces`.                                                                                       |

### Data and limits

| Value                                                                                        | Meaning                                                                                                                                             |
| -------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------- |
| `objectStore.endpoint`, `objectStore.bucket`                                                 | The S3 API and bucket (`elysion-files`) for the files of boards; the endpoint is required.                                                          |
| `objectStore.maxFileBytes`, `objectStore.maxFilesPerBoard`                                   | The most a file and a board may hold.                                                                                                               |
| `migrateOnStartup`                                                                           | The business backend applies its migrations at start (on).                                                                                          |
| `migrateJob.enabled`                                                                         | Migrate with a Helm hook job (`--migrate`) before install and upgrade; the replicas then do not migrate at start. Use it above one backend replica. |
| `quotas.maxTemplates`, `quotas.maxTemplateCharacters`, `quotas.maxBoards`, `quotas.maxRooms` | What one person may keep; `maxRooms` (default 100) limits the rooms a person owns.                                                                  |
| `onboarding.sampleBoard`                                                                     | A new person gets the sample board (on).                                                                                                            |
| `audit.retentionDays`                                                                        | How long the audit log is kept (365).                                                                                                               |
| `graph.enabled`                                                                              | Read group members from Microsoft Graph (ADR 0027), off by default.                                                                                 |
| `graph.tenantId`, `graph.clientId`, `graph.syncInterval`                                     | The app registration (required with `graph.enabled`; its secret is in the Secret) and the minutes between syncs.                                    |
| `limits.maxUpdateBytes`, `limits.maxDocumentBytes`, `limits.compactThresholdBytes`           | Limits of a board's document in the realtime service (ADR 0026).                                                                                    |
| `realtime.roomEvictAfterMs`                                                                  | `ROOM_EVICT_AFTER_MS`: how long a room stays loaded after its last client left (empty: 30000).                                                      |
| `realtime.membershipRecheckMs`                                                               | `MEMBERSHIP_RECHECK_MS`: how often the roles behind open connections are asked again (empty: 15000; `0`: never).                                    |
| `realtime.pingIntervalMs`                                                                    | `WS_PING_INTERVAL_MS`: how often open connections are pinged, two unanswered end one (empty: 30000; `0`: never).                                    |
| `realtime.maxBufferedBytes`                                                                  | `WS_MAX_BUFFERED_BYTES`: a connection with more output waiting is closed; larger than `limits.maxDocumentBytes` (empty: 16777216; `0`: no limit).   |
| `realtime.presenceMessagesPerSecond`                                                         | `WS_PRESENCE_MESSAGES_PER_SECOND`: presence a connection may send before it is dropped (empty: 100; `0`: no limit).                                 |
| `realtime.documentMessagesPerSecond`                                                         | `WS_DOCUMENT_MESSAGES_PER_SECOND`: other messages before the connection is closed (empty: 300; `0`: no limit).                                      |

### Edge and security

| Value                                    | Meaning                                                                                                                                                                                           |
| ---------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `edge.enabled`                           | Render the Traefik routes and middlewares (on).                                                                                                                                                   |
| `edge.host`                              | Host name the routes answer for (empty: any).                                                                                                                                                     |
| `edge.entryPoints`, `edge.tlsSecretName` | The entry point of the routes (`[websecure]` in production) and the `kubernetes.io/tls` Secret that terminates TLS there (made by cert-manager or your PKI; the chart never does ACME, ADR 0028). |
| `edge.redirectToHttps`                   | A second route on `web` that redirects to HTTPS permanently; needs `entryPoints` without `web` and a `tlsSecretName`. Off by default.                                                             |
| `edge.corsAllowedOrigins`                | Origins that get CORS headers on `/api` and `/yjs`.                                                                                                                                               |
| `edge.rateLimit.*`                       | `average` and `burst` of the edge's rate limit.                                                                                                                                                   |
| `edge.publicApi.*`                       | Limits of the public API (`/public/v1`): `rateLimitPerMinute` per token, `ipRateLimit.average` and `.burst` per address, `maxRequestBodyBytes`.                                                   |
| `edge.signUp.rateLimit.*`                | `average` and `burst` of the sign-up route per address.                                                                                                                                           |
| `security.cspMode`                       | The frontend's Content-Security-Policy: `off`, `report` or `enforce` (default).                                                                                                                   |
| `security.hstsMaxAge`                    | `Strict-Transport-Security` in seconds (frontend and API); start with `604800` (one week) and raise it to `31536000`: a browser keeps it.                                                         |

### Cluster

| Value                                                                                          | Meaning                                                                                                                                                                     |
| ---------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `autoscaling.realtime.*`                                                                       | An HPA for the realtime service (`enabled`, `minReplicas`, `maxReplicas`) on CPU (`cpuTarget`) and, with the Prometheus adapter, connections per pod (`connectionsTarget`). |
| `networkPolicy.enabled`, `networkPolicy.traefikNamespace`, `networkPolicy.monitoringNamespace` | Ingress NetworkPolicies per component. Egress stays open, so the services reach the OTLP endpoint and the other external services.                                          |
| `monitoring.serviceMonitor.*`                                                                  | A Prometheus Operator `ServiceMonitor` (`enabled`, `interval`, `labels`) for the BFF, the realtime service and the business backend.                                        |
| `monitoring.prometheusRule.*`                                                                  | The alert rules as a `PrometheusRule` ([Monitoring](#monitoring)).                                                                                                          |
| `monitoring.grafanaDashboard.*`                                                                | The dashboard as a ConfigMap for Grafana's sidecar ([Monitoring](#monitoring)).                                                                                             |
| `keycloakTheme.enabled`                                                                        | The login theme as a ConfigMap for your Keycloak.                                                                                                                           |
| `secrets.existingSecret`                                                                       | Name of the Secret below.                                                                                                                                                   |
| `secrets.create`, `secrets.values`                                                             | Render the Secret from `values`, for throwaway installs only.                                                                                                               |

## Availability

- **Migrations:** with `migrateJob.enabled` a Helm hook job runs the business backend image with `--migrate` before the new pods are applied; the release waits, and a
  failed migration stops the upgrade with the old pods still serving. The Secret has to exist before the first install (the job reads it), so not `secrets.create`.
- **Spreading:** replicas of a component prefer different nodes (`topologySpreadConstraints`, `ScheduleAnyway`), and each has a PodDisruptionBudget so a drain keeps one.
- **Realtime scaling:** more replicas share the load through Valkey. The autoscaler scales down slowly (one pod per two minutes after ten minutes of lower load), because a
  stopped pod disconnects its clients, who reconnect to another. Scaling on connections needs the Prometheus adapter to expose
  `elysion_realtime_websocket_connections` as a pod metric; CPU alone is the default.
- **Network policies** need a network plugin that enforces them. They limit **ingress** only: Traefik (its namespace) reaches the frontend, the BFF and the realtime
  service; the business backend only the BFF and the realtime service; the monitoring namespace the three services. They work per port, not per path, so
  `/internal` of the business backend (never routed at the edge) is still protected by its secret, not by the policy. Egress is open: the external services are yours, and so the services reach the `otlp.endpoint` without a rule of its own (a default-deny egress policy of your namespace has to allow it, as it has to allow Postgres).
- **Your Traefik's logs and traces:** an invitation link carries its secret in the path (`/invite/<token>`, `/api/invitations/<token>/accept`). The chart
  renders those two routes without tracing (`observability.tracing: false`, Traefik 3.1 or later); configure the access log of your Traefik to drop
  `RequestPath` and the query (`accessLog.fields.names`), as the compose stack's does (`docs/security.md`, #972).

## Monitoring

All three objects are off by default and need the CRDs of the Prometheus Operator (the dashboard needs a Grafana with the dashboard sidecar).

- **`PrometheusRule`** (`monitoring.prometheusRule.enabled`): the rules of [`infra/observability/alerts.yml`](../../observability/alerts.yml). `labels` is what your
  operator selects rules by. `ServiceDown` looks at the three services of the release's namespace. `traefikJob` (the job under which you scrape your Traefik) adds
  Traefik to it and renders `CertificateExpiresSoon`; `backup: true` renders `BackupTooOld`. Both are left out by default, since the chart runs neither.
- **Dashboard** (`monitoring.grafanaDashboard.enabled`): [`dashboard.json`](../../observability/dashboard.json) in the ConfigMap `<release>-dashboard`, with the label
  `label: labelValue` (default `grafana_dashboard: "1"`) by which the sidecar finds it.
- With either on, the `ServiceMonitor` names its jobs `bff`, `realtime` and `business-backend`, which the rules and the dashboard select.

`files/observability/` holds copies of the two files (a chart reads only its own files): after a change in `infra/observability`, copy it there; a test fails when they
differ. [Operations](../../../docs/operations.md#in-kubernetes) says more.

## The Secret

No secret is ever a value of a committed file. Create the Secret yourself (or let your secret operator create it):

```sh
kubectl -n elysion create secret generic elysion-secrets \
  --from-literal=WS_TOKEN_SECRET="$(openssl rand -hex 32)" \
  --from-literal=INTERNAL_API_SECRET="$(openssl rand -hex 32)" \
  --from-literal=POSTGRES_CONNECTION_STRING='Host=...;Port=5432;Database=elysion;Username=...;Password=...' \
  --from-literal=REDIS_URL='redis://:<password>@valkey.example:6379' \
  --from-literal=S3_ACCESS_KEY='...' \
  --from-literal=S3_SECRET_KEY='...'
# only when your OpenTelemetry collector asks for credentials (otlp.endpoint):
#   --from-literal=OTEL_EXPORTER_OTLP_HEADERS='authorization=Bearer%20...'
```

`WS_TOKEN_SECRET` (BFF and realtime) and `INTERNAL_API_SECRET` (realtime and business backend) are different values of
at least 32 characters. **Valkey must have a password** (or an ACL user) in `REDIS_URL`, and only the realtime pods and the Valkey's own tooling should be able to reach it (a NetworkPolicy of the namespace it runs in): the realtime instances trust every message on the relay channels, so whoever can publish there can write into any board. For a throwaway install `secrets.create=true` renders the Secret from `secrets.values`; those
values then sit in the Helm release, so do not use it for anything that matters.

## Backup

The chart does not run Postgres, Keycloak's database or the object store, so their backup is theirs: the database service's own, and your S3
service's versioning or replication. [`../examples/backup-cronjob.yaml`](../examples/backup-cronjob.yaml) is a CronJob that runs the same script as the
compose stack's backup service (`infra/backup/backup.sh`, `pg_dump` of `elysion` and `keycloak`). Restoring is `infra/backup/restore.sh`, see
[self-hosting](../../../docs/self-hosting.md#back-up-and-restore).

## Notes

- **Pods are hardened** (#691): every container runs as a non-root numeric user (frontend 101, Node services 1000, business backend 1654) with a
  read-only root file system (`/tmp` and, for nginx, `/etc/nginx/conf.d` are `emptyDir`), all capabilities dropped, no privilege escalation and the
  `RuntimeDefault` seccomp profile. The images already run as that user, so a cluster that enforces the `restricted` Pod Security level accepts them. The
  frontend listens on 8080 (nginx-unprivileged). The realtime pod has 60 s to stop: it saves the boards with unsaved changes on SIGTERM. Every pod sleeps `shutdown.preStopSeconds` (5) before SIGTERM so that a rolling update stops routing to it first; the grace period is that sleep plus 30 s (60 s for realtime).
- The services' start-up and liveness probes are `/health` (static), their readiness probe is `/health/ready`, which checks what the service needs ([operations](../../../docs/operations.md#health-and-readiness)); the frontend has `/` for all three. Each is behind a start-up probe (the business backend may take up to 3 minutes: it migrates at start). The business backend applies its migrations itself at start
  (`migrateOnStartup`).
- More than one realtime replica is fine: rooms are kept in step through Valkey, no sticky sessions needed.
- `/metrics` of the BFF and realtime are on the services' ports inside the cluster and are not routed by the edge.
- Try it locally with a `kind` cluster: [infra/kind](../../kind/README.md).

`bash infra/helm/check-no-dev-values.sh` (run in CI) renders the chart with the production example and fails if a development value of the demo stack (`admin/admin`, `dev-only-`, `elysion123`, `elysion-bff-dev-secret`, `localhost`) is in it. The chart also refuses an empty `secrets.existingSecret`.
