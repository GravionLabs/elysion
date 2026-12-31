# apps/load — load test of the realtime service

A Node runner (`ws`, `yjs`, `y-protocols`, TypeScript 6) that plays many people on many boards against a **running stack with two
realtime replicas** and reports how long an update takes to reach the others, what the services cost, and whether anything was lost.
The load run is not part of `pnpm test` (the unit tests of the report's parsing are, `pnpm --filter @elysion/load test`); the results and the limits that follow from them are in [docs/performance.md](../../docs/performance.md).

```sh
pnpm dev:load                                   # the stack with two realtime replicas and no rate limit (docker-compose.load.yml)
pnpm test:load -- --scenario smoke              # 20 clients, 1 minute; also: one-board, many-boards, boards-200, reconnect-storm, replica-kill
pnpm test:load -- --scenario path/to/my.json    # your own
```

- A scenario is a JSON file in `scenarios/`; `src/scenario.ts` has the fields.
- A run fails (exit 1) when `maxP95Ms` is exceeded, a write is lost or a limit on connections hit a client. The report goes to `reports/` (git-ignored); the numbers of `docs/performance.md` are copied from the runs by hand.
- Do not scrape the realtime service's `/metrics` during a run (the observability stack's Prometheus does): reading the event-loop lag resets it.
- It needs `docker` on the PATH and runs it in `COMPOSE_DIR` (default: the current directory, so run it from the repository root, or set it).
  `APP` (default `http://localhost`), `KEYCLOAK` (default `http://localhost:8081`) and `COMPOSE_PROJECT` (default `elysion`) say which stack.
- The weekly run is `.github/workflows/load.yml` (the smoke scenario; also on demand with any scenario).
- Never run it against a stack with data that matters: it makes and deletes boards of `dev1` named `load <scenario> <n>`.
