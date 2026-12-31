# The dev stack

- Run `pnpm dev:infra` before working on a backend service locally. `pnpm dev:stack` is the whole stack as containers; `pnpm dev:stack:down` removes them.
- **Logs and traces:** `pnpm dev:logs` is `pnpm dev:stack` plus the log viewer ([ADR 0034](../adr/0034-aspire-dashboard-as-the-dev-log-viewer.md)): `http://localhost:18888/structuredlogs` finds a request across Traefik and the three services with the filter `requestId` equals the id (`/traces` has the traces, `/api/telemetry/logs` the same records as JSON). Nothing is shipped unless the stack was started that way.

## Compose files

There is one stack definition ([ADR 0023](../adr/0023-own-valkey-one-compose-file.md)): a new service goes into `docker-compose.yml` (images and settings for everybody), a host port into `docker-compose.dev.yml`. RabbitMQ and Portainer stay in `../local-infra` and must never be defined in Elysion's compose file; Elysion does not need them.

## Two releases side by side

`bash scripts/side-by-side.sh <version> [--tab] [--force]` (e.g. `0.5.0`, after `pnpm install`) shows that the services of a release and of the checkout work together, as they do during a rolling update ([ADR 0037](../adr/0037-compatibility-promise-of-1-0.md)); its head says what it runs. It **deletes the data** of the compose project `elysion`.

## A second stack for another worktree

Every worktree can run its own stack next to the others. Put `ELYSION_STACK=<name>` (the compose project, so its own containers, network and volumes) and `ELYSION_PORT_OFFSET=<n>` (a multiple of 10 below 1000, added to every host port) into the worktree's git-ignored root `.env`, e.g. `ELYSION_STACK=elysion-b` and `ELYSION_PORT_OFFSET=10`. The `pnpm` scripts of the stack, `setup:env`, `test:browser` and the Angular proxy read them (`scripts/dev-stack-config.mjs` has the ports).

- A plain `docker compose` does not read the two settings: run `eval "$(pnpm --silent dev:env)"` in that shell first, otherwise it acts on the stack `elysion` of the main checkout.
- `pnpm dev:stack:down` removes only this project; with `--volumes` it also drops its data.
- Run the business backend on such a stack with `eval "$(pnpm --silent dev:env)"` and then `dotnet run --no-launch-profile` (without `--urls`): `dev:env` exports its settings, with the `INTERNAL_API_SECRET` of the worktree's `apps/realtime/.env`.
