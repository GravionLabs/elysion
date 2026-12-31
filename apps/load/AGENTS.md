# apps/load

- Run: `pnpm dev:load` (the stack with two realtime replicas and no rate limit), then `pnpm test:load -- --scenario smoke`.
- Never run it against a stack with data that matters: it makes and deletes boards of `dev1`.
- Do not scrape the realtime service's `/metrics` during a run: reading the event-loop lag resets it.
