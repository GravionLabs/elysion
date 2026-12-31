# The gateway (Traefik)

Elysion's gateway is Traefik, not a service of its own: `infra/traefik/traefik.yml` (static), `infra/traefik/dynamic/middlewares.yml` (the middlewares routers refer to as `<name>@file`) and the `traefik.*` labels in `docker-compose.yml`. See [the gateway spec](../specs/gateway.md) and [ADR 0001](../adr/0001-gateway-and-bff.md).

## Routing

- A new route is public unless it says otherwise: decide for each one whether it gets `bff-auth@file`, and write it into the routing table in the spec. Never apply forwardAuth to `/yjs` (a browser WebSocket cannot send the header).
- A new routed service needs `traefik.enable=true`, a router rule and `loadbalancer.server.port` labels.
- Traefik routes over `elysion_elysion`, the network of the compose project `elysion`: keep that `name` in `docker-compose.yml`.
- Verify routing changes with `pnpm dev:stack` and `curl` against `http://localhost/...` (a second stack: its offset port) — the Traefik dashboard (`:8080/dashboard/`) shows registered routers if something isn't matching.

## Logs and metrics

Access logs **must not contain query strings, paths with secrets or request headers**: the `/yjs` URL carries the WS token, and invitation links carry a secret in the path (#734). Keep `RequestPath` dropped in `traefik.yml` (`accessLog.fields`). See "Logs and metrics" in the spec.

Static config changes need `docker compose restart traefik` (the dynamic file is watched, `traefik.yml` is not).
