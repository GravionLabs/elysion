# apps/load — load test of the realtime service

A Node runner that plays many people on many boards against a **running stack with two realtime replicas** and reports how long an update takes to reach the others, what the services cost, and whether anything was lost. The results and the limits that follow from them are in [docs/performance.md](../../docs/performance.md); its numbers are copied from the reports of the runs by hand.

```sh
pnpm dev:load                        # the stack with two realtime replicas and no rate limit (docker-compose.load.yml)
pnpm test:load -- --scenario smoke   # a scenario of scenarios/, or the path of your own JSON file
```

- Do not scrape the realtime service's `/metrics` during a run (the observability stack's Prometheus does): reading the event-loop lag resets it.
- It runs against the stack `elysion` on `http://localhost`; `APP`, `KEYCLOAK` and `COMPOSE_PROJECT` name another one.
- Never run it against a stack with data that matters: it makes and deletes boards of `dev1` named `load <scenario> <n>`.
