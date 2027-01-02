# Elysion

![The Elysion icon](apps/frontend/public/icon.svg)

[![CI](https://github.com/GravionLabs/elysion/actions/workflows/ci.yml/badge.svg)](https://github.com/GravionLabs/elysion/actions/workflows/ci.yml)

An open-source alternative to [Mural](https://mural.co): a collaborative whiteboard you can self-host. Several people draw on the same board at the same time and see each other's cursors; boards are kept, shared with roles, grouped in rooms and started from templates; and a facilitator can run a timer and a dot voting. Its versions are **below 1.0**: it works end to end, and production is Kubernetes through the Helm chart (see [What is missing](#what-is-missing)).

## What it does

- **Boards:** a board overview with rooms (shared spaces for a team), create, rename, duplicate and delete; sharing with the roles owner, editor and viewer (per board and per room); built-in templates and your own, applied when a board is created or added to one; PDF, PNG, SVG and `.excalidraw` export and an `.excalidraw` import.
- **The canvas** ([Excalidraw](https://excalidraw.com) in the ariadne look, light and dark): shapes, text, drawing, sticky notes with a remembered color and one-click creation, **connectors** with connection points, a grid with snapping, a minimap, undo and redo, and the cursors, names and avatars of everybody on the board.
- **Realtime:** every change is merged by Yjs CRDTs over WebSockets (several realtime instances stay in step through Valkey); boards are persisted and survive a restart.
- **Facilitation:** a **shared timer** with a countdown for everybody, and **dot voting** (votes per person, your own dots while it runs, a ranked result in a movable dialog when it ends, by the facilitator or when everybody has voted). The votes are kept on the server and are secret while the voting runs; viewers vote too, and a voting can be started as "named" to show who voted for what.
- **Identity:** login through Keycloak; the BFF, the realtime service and the business backend each check the token, and a viewer's changes are refused by the server, not only hidden in the interface.
- **Public API:** a versioned REST API for scripts and integrations at `/public/v1` with personal access tokens and scopes: boards, rooms, members, versions and the elements of a board as Excalidraw JSON, described by an OpenAPI 3.1 document ([docs/api.md](docs/api.md)). A local MCP server lets an AI agent read boards and prepare a retro from the last one ([docs/mcp.md](docs/mcp.md)).
- **Operations:** Traefik at the edge with CORS and rate limits, metrics and structured logs, a Helm chart ([ADR 0018](docs/adr/0018-kubernetes-packaging.md)).

## Try it

**[Live demo](https://gravionlabs.github.io/elysion/demo/):** the whole app in your browser, with nothing to install and no account: boards and rooms, templates, drawing with images, dot voting and the timer, versions and sharing with made-up people, in English and German. Its data stays in this browser. Administration, the audit log, webhooks, access tokens and working with other people are left out. For those you need the stack below.

With Docker, in one command and with nothing else installed (the images are built from this checkout):

```sh
pnpm demo        # = `docker compose up -d --build`, then open http://localhost and log in as dev, dev1 or dev2 (the password is the username)
pnpm demo:down   # = `docker compose down`
```

The [Demo](#demo) section has the details. How to use it is in the [user guide](docs/user-guide.md). The published images and the Kubernetes setup are in [self-hosting](docs/self-hosting.md); every merge to `main` is a release with images on GHCR ([ADR 0021](docs/adr/0021-versioning-and-releases.md)). The documentation is also a website (`apps/site`, [ADR 0022](docs/adr/0022-documentation-site.md)) at <https://gravionlabs.github.io/elysion/>, with the live demo, once GitHub Pages is switched on. To work on Elysion see [Getting started](#getting-started).

## What is missing

Known gaps, so nobody finds them by surprise (the [roadmap](docs/roadmap.md) says what comes next):

- **Not checked yet:** tablets and other touch devices ([#959](https://github.com/GravionLabs/elysion/issues/959)), the Helm chart on a managed cluster ([#967](https://github.com/GravionLabs/elysion/issues/967)) and a pass with a screen reader ([#970](https://github.com/GravionLabs/elysion/issues/970); the automatic accessibility checks run in CI).
- **Load:** tested with 1,000 connections on 200 boards and two realtime replicas. No change was lost, but 2 of 6,816 saves failed and one update took 9.5 s ([#1004](https://github.com/GravionLabs/elysion/issues/1004), [performance](docs/performance.md)).

- **The compose stack is a demo:** it runs Keycloak in development mode, wired to `localhost`, with development secrets. Production is the Helm chart with TLS, two host names, a production Keycloak that you run and a realm file from the release ([self-hosting](docs/self-hosting.md#run-it-in-kubernetes)); it has been run on a local kind cluster only.
- **Security:** [docs/security.md](docs/security.md) has the threat model, the review of the token flows, the internal API and the edge, and the known findings; to report a vulnerability use GitHub's private reporting, see [SECURITY.md](SECURITY.md).
- **Images are PNG, JPEG, GIF or WebP** up to 4 MiB, 200 per board (an SVG is turned into a PNG: an SVG can carry script, so the object store refuses it). They are kept in the object store (RustFS in the stack).
- **Backup is a service you start** (`docker compose --profile backup up -d backup`, [self-hosting](docs/self-hosting.md#back-up-and-restore)): nightly dumps of the databases and a copy of the images, on the same host unless you point it elsewhere, and an alert (`BackupTooOld`, [operations](docs/operations.md#backuptooold)) when the last good one is older than 36 hours, if you run the alerting of `docker-compose.observability.yml`.
- Versions can be listed, saved, read and restored through the public API, but not renamed, deleted or opened as a new board ([docs/api.md](docs/api.md)).
- **Browser tests cover the main paths, not every corner:** `apps/e2e` (Playwright, two browsers on one board, against the container stack in CI) covers sharing, the timer, the dot voting, a viewer's limits, images, rooms, templates, import and export, the drawing tools with connectors and undo, and losing and regaining the connection; the tests run in Chromium, Firefox and WebKit. The visual regression test compares screenshots of the main screens in Chromium only, not the drawing on the canvas.

## Architecture

```
Frontend (Angular + React/Excalidraw)
        |
    Gateway (Traefik)  — edge authentication, CORS, rate limits, routing
    /              \
  BFF (NestJS)   Realtime (NestJS + Yjs)  — WebSocket CRDT sync, presence
    |
  Business Backend (.NET 10)  — domain logic, persistence, authorization
    |
  PostgreSQL / Valkey (realtime) / Keycloak (identity)
```

Decisions are recorded as ADRs in [docs/adr/](docs/adr); per-service contracts live in [docs/specs/](docs/specs).

## Getting started

You need Node.js (see `.nvmrc`), [pnpm](https://pnpm.io) (pinned via `packageManager`; Node 25 and later ship without corepack, so `npm install --global corepack` once, then `corepack enable`), the [.NET 10 SDK](https://dotnet.microsoft.com) and Docker with Compose. Elysion uses pnpm only.

```sh
pnpm install      # JS/TS workspace dependencies (frontend, frontend-canvas, bff, realtime)
pnpm kind:up      # the same services on a local kind cluster with the Helm chart (infra/kind/README.md)
pnpm dev:infra    # only the infrastructure, for apps on the host: Traefik, Postgres, Keycloak (http://localhost:8081, realm `elysion`, dev user `dev` / `dev`, ADR 0014), Valkey (localhost:6380) and RustFS
pnpm dev:stack    # the whole stack in containers behind Traefik: http://localhost/
pnpm dev:logs     # the same, plus a log viewer for all four components: http://localhost:18888 (the Aspire dashboard)
```

`pnpm dev:stack` builds and starts the whole stack as containers behind Traefik, the same stack as `docker compose up -d --build` with the host ports of `docker-compose.dev.yml` on top (Postgres on 5432, Valkey on 6380, the Traefik dashboard on 8080); nothing else has to be running. Traefik serves everything on port 80: `/` is the Angular app, `/api` the BFF, `/yjs` the realtime WebSocket; the business backend is only reachable from the BFF. `pnpm dev:stack:down` stops and removes the containers (the data volumes stay). The app asks you to log in (Keycloak, dev user `dev` / `dev`, and `guest` / `guest` to share a board with, see above); boards from before users existed (no owner) are not listed, see docs/specs/business-backend.md. Use `pnpm dev:infra` instead when you run the apps on the host.

### Demo

`docker compose up -d` (or `pnpm demo`, which also builds the images from the checkout) starts **the whole of Elysion with one command** and nothing else installed or running except Docker (`docker-compose.yml`, [ADR 0023](docs/adr/0023-own-valkey-one-compose-file.md)): the four apps, Traefik, Postgres, Keycloak and **Valkey**, the image and settings of `local-infra`'s but Elysion's own (a volume of its own, no host port). Without `--build` it runs the published images (`ELYSION_VERSION`, `next` by default; [self-hosting](docs/self-hosting.md)); with it, the images are built from the checkout, which takes a few minutes the first time. Then open http://localhost and log in as **`dev`**, **`dev1`** or **`dev2`** (the password is the username), for example to share a board or a room between two browsers. Keycloak's admin console is at http://localhost:8081 (`admin` / `admin`, for managing the realm only). `docker compose down` stops it and keeps the data; `docker compose down -v` forgets everything. Settings are in `.env` (copy `.env.example`). It is wired to `localhost` (dev-mode Keycloak, development secrets: not a production setup). `dev1` and `dev2` are in the realm file, but an existing Keycloak database keeps the realm it imported first: they appear there after `DROP DATABASE keycloak` and a restart of Keycloak.

To check that the stack works: `curl -fsS http://localhost/api/boards` answers with a JSON list, `http://localhost/` opens the app, and a board created with `curl -X POST -H 'content-type: application/json' -d '{"name":"Check"}' http://localhost/api/boards` opens at the `path` it returns, with the name in the top bar and the status "Connected". Open that URL in two windows and draw in one to see the other follow.

Run an individual service (the BFF and the realtime service need their `.env` first: `pnpm setup:env`, once; `pnpm dev:infra` runs it too. It copies each `.env.example` with fresh random secrets and keeps the backend's `INTERNAL_API_SECRET` in sync through .NET user secrets):

```sh
pnpm --filter @elysion/frontend start
pnpm --filter @elysion/bff start
pnpm --filter @elysion/realtime start

cd apps/business-backend && dotnet run --project src/Elysion.BusinessBackend.Api
```

Other commands (each runs across the whole workspace):

```sh
pnpm build           # build every app, including the .NET solution
pnpm test            # unit tests: Vitest, NUnit, and the repo scripts' node tests
pnpm lint            # oxlint (type-aware), ESLint for the Angular templates, and the `dotnet format` check for the backend's C#
pnpm format:dotnet  # formats the backend's C# with `dotnet format` (oxfmt does the rest: `pnpm format`)
pnpm format:check    # oxfmt (pnpm format fixes)
pnpm check:changed   # format check, then lint, tests and build of what your change reaches
```

The browser tests (`apps/e2e`) need the running stack: `pnpm demo`, then `pnpm test:browser` (see its `AGENTS.md`). To check what a change reaches, run `pnpm check:changed`; to check everything, run `pnpm format:check && pnpm lint && pnpm test && pnpm build` (CI runs the same checks, the .NET tests in a job of their own). CI (`.github/workflows/ci.yml`) runs that command chain together with checks of the Helm chart, the shell scripts and the alert rules; the .NET tests with a coverage report, when a change can affect them; the BFF and realtime end-to-end tests against a Valkey service container, plus their coverage; a vulnerability scan of each of the four images; and a dependency audit. The job `CI` sums them up. A pull request into `main` runs every job; one into `release/next` runs only the jobs its files need: one that changes only documents or configuration gets the format check, the repository tests and the dependency audit. The container stack and the browser tests run in `.github/workflows/container.yml`: for a pull request that changes the images or the stack besides the source of the apps, and for the release pull request. After the merge into `main`, all browser tests run in all three browsers before anything is published. Coverage reports are uploaded as workflow artifacts; there is no threshold yet. The .NET parts need the .NET 10 SDK; the realtime end-to-end tests need a Valkey: `pnpm dev:infra` starts the stack's on `localhost:6380`, so run them with `REDIS_URL=redis://:dev-only-valkey-password@localhost:6380 pnpm --filter @elysion/realtime test:e2e` (CI uses a service container on 6379).

Each app has a `Dockerfile`; build from the repo root so the workspace files are in context:

```sh
docker build -f apps/bff/Dockerfile -t elysion-bff .
```

## Run and debug in VS Code

`.vscode/launch.json` has a configuration per service and a compound that starts everything with F5:

| Configuration         | What it starts                                                               | Port | Debugger |
| --------------------- | ---------------------------------------------------------------------------- | ---- | -------- |
| `frontend (Chrome)`   | `ng serve` (builds the canvas bundle first), opens Chrome                    | 4200 | Chrome   |
| `bff`                 | `nest start --debug --watch`                                                 | 3000 | 9229     |
| `realtime`            | `nest start --debug=9230 --watch` with `PORT=3001`                           | 3001 | 9230     |
| `business-backend`    | the .NET API (`dotnet build` first), `Development` environment               | 5174 | coreclr  |
| `Elysion: full stack` | runs `pnpm dev:infra`, then business-backend, bff, realtime and the frontend | -    | all      |

The BFF reaches the business backend at `BUSINESS_BACKEND_URL` (default `http://localhost:5174`, the port in the table). Run `pnpm install` once, and have Docker running. `ng serve` proxies `/api` to the BFF (3000) and `/yjs` to realtime (3001) through `apps/frontend/proxy.conf.mjs`, read when it starts, so the Angular app and a second tab on the same board URL work without extra parameters. The frontend configuration starts `canvas: watch element` first, which rebuilds the `<elysion-canvas>` bundle on every change and refreshes `apps/frontend/public/canvas`, so a reload of the Angular app shows the current canvas. Without it that folder is only a copy made at start and goes stale; outside VS Code run `pnpm --filter @elysion/frontend-canvas build:element:watch` next to `pnpm --filter @elysion/frontend start`. The C# configuration needs the [C# Dev Kit](https://marketplace.visualstudio.com/items?itemName=ms-dotnettools.csdevkit) (recommended in `.vscode/extensions.json`).

### Valkey, ports and the other machine-wide services

Valkey is **Elysion's own**: `docker-compose.yml` defines it with the image and the settings of `local-infra`'s Valkey, so the stack needs nothing from the machine ([ADR 0023](docs/adr/0023-own-valkey-one-compose-file.md), which replaces the sharing of ADR 0006). RabbitMQ, Portainer and other projects' services stay in [`local-infra`](../local-infra), and Elysion does not need them.

- Containers reach Valkey at `valkey:6379`. Apps on the host use `REDIS_URL=redis://:dev-only-valkey-password@localhost:6380`: `pnpm dev:infra` publishes it on **6380** (`VALKEY_PORT`), not 6379, so it cannot clash with a Valkey of `local-infra` on the machine. The realtime service's default is `redis://localhost:6379` (what CI's service container has); `apps/realtime/.env.example` and the VS Code configuration set 6380.
- Everything Elysion stores in Valkey is still prefixed with `elysion:` (for example `elysion:presence:<board>`).
- RustFS (the object store, where the images of boards are kept) is in `docker-compose.yml` without a host port; `docker-compose.dev.yml` publishes it on 9100 (S3) and 9101 (console), because Portainer from `local-infra` may own 9000. If a port is taken on your machine, copy `.env.example` to `.env` and change it.

## Project layout

```
docker-compose.yml     the whole stack in one file, Valkey included (ADR 0023); docker-compose.dev.yml adds host ports;
                       .env.example lists the settings
apps/
  frontend/          the Angular shell: routing, auth, panels around the canvas
  frontend-canvas/   the React/Excalidraw canvas, built as a custom element (<elysion-canvas>)
                     and embedded into the frontend — see docs/specs/frontend.md
  bff/               NestJS Backend-for-Frontend: the API the frontend talks to
  realtime/          NestJS WebSocket gateway: Yjs document sync and presence
  business-backend/  .NET 10 Web API: domain logic, persistence, exports
packages/
  shared-types/      cross-app TS types, compiled to plain JS/d.ts
  board-fields/      reads a board (an Excalidraw scene) as areas, fields, contents and actions
  mcp-server/        a local MCP server over stdio that reads and fills boards through the public API (ADR 0042)
  node-logging/      the JSON log line and request id of the Node services (pino-http options)
  design-tokens/     the colors, radii and shadows shared by the shell and the canvas
infra/
  traefik/           Traefik static config and dynamic middlewares (edge authentication)
  helm/              the Helm chart (ADR 0018)
  kind/              a local Kubernetes cluster with the chart
  keycloak/          the realm (users, clients)
docs/
  adr/               architecture decision records
  specs/             per-service specs
```

The repository is a pnpm workspace (`apps/*`, `packages/*`); the root scripts run across all of it. The .NET backend is not part of the workspace and builds with `dotnet`.

## Agent skills

The agent skills come from [GravionLabs/skills](https://github.com/GravionLabs/skills) and are installed on each machine; this repository commits none of them (`.agents/skills/` and `.claude/skills/` are git-ignored). What they read about this repository is in `.agents/config.json`.

## Pre-commit hook

`pnpm install` installs a git pre-commit hook (`simple-git-hooks`, configured in the root `package.json`) that runs [lint-staged](lint-staged.config.mjs) on the staged files only: oxfmt rewrites them, oxlint with the project's own `.oxlintrc.json` checks staged TypeScript files and ESLint the staged Angular templates, and any finding blocks the commit. It takes a second or two. C# files are not checked in the hook, because `dotnet format` loads the whole solution; `pnpm lint` and CI cover them.

In an emergency, skip the hook with `git commit --no-verify`; CI runs the same checks, so the problem will show up there.

## Project tracking

Work is tracked on the [project board](https://github.com/users/GravionLabs/projects/17) as Epic → Feature → PBI → Task (Bug → Task), with [GitHub's native sub-issues](https://github.com/GravionLabs/elysion/issues) for parent/child links — see the issue templates in [.github/ISSUE_TEMPLATE/](.github/ISSUE_TEMPLATE). What has been built and what comes next is in [docs/roadmap.md](docs/roadmap.md). Issues are written in US English and have one `area:*` label besides their level; the checks of a pull request are in [.github/workflows/pr-checks.yml](.github/workflows/pr-checks.yml).

## Contributing

- Branches are named `feature/<issue>-<slug>`, and commits and PRs reference the issue.
- The rules for a change (checks, ADRs, verifying that it runs) are in [AGENTS.md](AGENTS.md) and in each app's `AGENTS.md`.

## License

Licensed under either of [Apache License, Version 2.0](LICENSE-APACHE) or [MIT license](LICENSE-MIT) at your option.

Unless you explicitly state otherwise, any contribution intentionally submitted for inclusion in this project, as defined in the Apache-2.0 license, is dual licensed as above, without any additional terms or conditions.
