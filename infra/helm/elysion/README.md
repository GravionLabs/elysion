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

## Values you have to set

| Value                                    | Meaning                                                                                                                                                                                           |
| ---------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `oidc.issuerUrl`                         | The Keycloak realm URL **as it appears in the tokens** (what the browser logs in at). Required.                                                                                                   |
| `oidc.jwksUri`                           | Where the services fetch the realm's keys, when that differs from the issuer (cluster-internal URL).                                                                                              |
| `objectStore.endpoint`                   | The S3 API that keeps the files (images) of boards. Required; bucket and limits have defaults.                                                                                                    |
| `images.*`                               | Repository, tag and pull policy of the four images (built from the repository's Dockerfiles).                                                                                                     |
| `edge.host`                              | Host name the routes answer for (empty: any).                                                                                                                                                     |
| `edge.entryPoints`, `edge.tlsSecretName` | The entry point of the routes (`[websecure]` in production) and the `kubernetes.io/tls` Secret that terminates TLS there (made by cert-manager or your PKI; the chart never does ACME, ADR 0028). |
| `edge.redirectToHttps`                   | A second route on `web` that redirects to HTTPS permanently; needs `entryPoints` without `web` and a `tlsSecretName`. Off by default.                                                             |
| `security.hstsMaxAge`                    | `Strict-Transport-Security` in seconds (frontend and API); start with `604800` (one week) and raise it to `31536000`: a browser keeps it.                                                         |
| `edge.corsAllowedOrigins`                | Origins that get CORS headers on `/api` and `/yjs`.                                                                                                                                               |
| `secrets.existingSecret`                 | Name of the Secret below (default `elysion-secrets`).                                                                                                                                             |

| `replicas.*` | Replicas per component. With more than one, a PodDisruptionBudget (`minAvailable: 1`) and a spread over nodes are rendered. |
| `migrateJob.enabled` | Migrate with a Helm hook job (`--migrate`) before install and upgrade; the replicas then do not migrate at start. Use it above one backend replica. |
| `autoscaling.realtime.*` | An HPA for the realtime service on CPU (`cpuTarget`) and, with the Prometheus adapter, connections per pod (`connectionsTarget`). |
| `networkPolicy.*` | Ingress NetworkPolicies per component (`traefikNamespace`, `monitoringNamespace`). |
| `monitoring.serviceMonitor.*` | A Prometheus Operator `ServiceMonitor` for the BFF, the realtime service and the business backend. |
| `monitoring.prometheusRule.*` | The alert rules as a `PrometheusRule` ([Monitoring](#monitoring)). |
| `monitoring.grafanaDashboard.*` | The dashboard as a ConfigMap for Grafana's sidecar ([Monitoring](#monitoring)). |

Everything else (resources, rate limit, entry points, TLS secret) has a default in `values.yaml`. [`values-production.example.yaml`](values-production.example.yaml)
puts the settings of a real cluster together (two replicas, the job, the autoscaler, the policies, a TLS Secret, the redirect and HSTS; every host is a `*.example` placeholder).

## Availability

- **Migrations:** with `migrateJob.enabled` a Helm hook job runs the business backend image with `--migrate` before the new pods are applied; the release waits, and a
  failed migration stops the upgrade with the old pods still serving. The Secret has to exist before the first install (the job reads it), so not `secrets.create`.
- **Spreading:** replicas of a component prefer different nodes (`topologySpreadConstraints`, `ScheduleAnyway`), and each has a PodDisruptionBudget so a drain keeps one.
- **Realtime scaling:** more replicas share the load through Valkey. The autoscaler scales down slowly (one pod per two minutes after ten minutes of lower load), because a
  stopped pod disconnects its clients, who reconnect to another. Scaling on connections needs the Prometheus adapter to expose
  `elysion_realtime_websocket_connections` as a pod metric; CPU alone is the default.
- **Network policies** need a network plugin that enforces them. They limit **ingress** only: Traefik (its namespace) reaches the frontend, the BFF and the realtime
  service; the business backend only the BFF and the realtime service; the monitoring namespace the three services. They work per port, not per path, so
  `/internal` of the business backend (never routed at the edge) is still protected by its secret, not by the policy. Egress is open: the external services are yours.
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
- The services' probes are `/health` (frontend: `/`), each behind a start-up probe (the business backend may take up to 3 minutes: it migrates at start). The business backend applies its migrations itself at start
  (`migrateOnStartup`).
- More than one realtime replica is fine: rooms are kept in step through Valkey, no sticky sessions needed.
- `/metrics` of the BFF and realtime are on the services' ports inside the cluster and are not routed by the edge.
- Try it locally with a `kind` cluster: [infra/kind](../../kind/README.md).

`bash infra/helm/check-no-dev-values.sh` (run in CI) renders the chart with the production example and fails if a development value of the demo stack (`admin/admin`, `dev-only-`, `elysion123`, `elysion-bff-dev-secret`, `localhost`) is in it. The chart also refuses an empty `secrets.existingSecret`.
