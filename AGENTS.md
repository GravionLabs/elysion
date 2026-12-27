# Elysion — Agent Instructions

Open-source Mural alternative. Monorepo: Angular + React/Excalidraw frontend, two NestJS services (BFF, realtime/Yjs), a .NET 10 business backend, Traefik gateway, Postgres, Keycloak and Valkey (all in the one `docker-compose.yml` at the root, ADR 0023).

Each `apps/*` subdirectory has its own `AGENTS.md` with service-specific detail — read it before working in that app. This file holds what every change needs.

## UI style guide

Before changing UI, read `docs/STYLEGUIDE.md` and, when its condition applies, the matching file in `docs/styleguide/`. The guide is binding: a deviation needs a reason in the PR description.

## Layout

- `apps/frontend` — Angular, TypeScript 6
- `apps/frontend-canvas` — React/Excalidraw canvas, TypeScript 6; built as a custom element (`<elysion-canvas>`) and embedded into `apps/frontend` — see `docs/specs/frontend.md`
- `apps/gateway` — no code yet; Traefik config lives in `infra/traefik/` and `docker-compose.yml`
- `apps/bff` — NestJS BFF, TypeScript 6
- `apps/realtime` — NestJS WebSocket gateway (Yjs sync, presence), TypeScript 6
- `apps/business-backend` — ASP.NET Core Web API, .NET 10
- `apps/site` — the documentation site (Astro Starlight, reads `docs/`, ADR 0022); `pnpm --filter @elysion/site build` fails on a dead link
- `apps/e2e` — Playwright browser tests of the running stack, two users on one board (`pnpm test:browser`; not part of `pnpm test`, see its `AGENTS.md`)
- `packages/shared-types` — cross-app TS types and constants (the WS token contract), compiled to plain JS/d.ts by its `prepare` script (not consumed as raw `.ts`); rebuild with `pnpm --filter @elysion/shared-types build` after editing it
- `packages/node-logging` — the log line, the request id and the redaction rules the BFF and the realtime service share (ADR 0025), as `pino-http` options; compiled like `shared-types` (`pnpm --filter @elysion/node-logging build` after editing it)
- `docker-compose.yml` (the whole stack, Valkey and RustFS included), `docker-compose.dev.yml` (host ports for Postgres, Valkey and the Traefik dashboard, and RustFS) and `.env.example` at the root; `infra/` — Traefik config, the Keycloak realm, the Helm chart and a kind setup
- `docs/adr/` — architecture decision records; `docs/specs/` — per-service specs. Read these before making an architectural change, and add/update an ADR when you make one.

## Checks

Before a commit, run the tests of what you changed and format and lint of the changed files. Leave the gate and the full run to the checks of the pull request. Run it here only when the change is about these checks themselves or a person asks for it, once and never two at the same time. When a check of the pull request fails, run that test or step here before you push the fix.

**The gate is `pnpm check:changed`** from the root (`[--base=<ref>]`, `gate` in `.agents/config.json`): the format check, `test:repo` and the `checks` of the config, then lint, tests and build of what the change against the base reaches, .NET included only when it is reached; it says what it leaves out and why. A new read across apps, or of a file outside them, goes into `scripts/check-changed-rules.mjs`. CI (for a code change), and by hand `pnpm format:check && pnpm lint && pnpm test && pnpm build`, check everything. `pnpm format` and `pnpm format:dotnet` apply the formatting. C# is formatted by `jb cleanupcode`, not `dotnet format`.

Also verify that a change runs (build, start, hit the endpoint), not only that it compiles: each app's `AGENTS.md` names its check.

## Repo rules

- **pnpm only**, never `npm` or `yarn`.
- Fix a lint finding. When a rule does not fit, turn it off in the narrowest config with a `//` comment giving the reason, or with `// oxlint-disable-next-line <rule> -- <reason>`. Never bypass the pre-commit hook (`--no-verify`) or change it to make a commit pass.
- A new TypeScript project needs a `.oxlintrc.json` that extends the root one, a `lint` script (`oxlint --deny-warnings`) and an entry in `lint-staged.config.mjs`.
- **TypeScript 6, not 7**, in every app: read [ADR 0002](docs/adr/0002-typescript-version-split.md) before trying 7.
- `apps/business-backend` is not a pnpm workspace project; adding it breaks `--frozen-lockfile`.
- A native postinstall script that pnpm refuses goes into `allowBuilds` in `pnpm-workspace.yaml`; never use `--ignore-scripts`.
- Every service logs JSON with a `requestId` ([ADR 0025](docs/adr/0025-structured-logging-and-log-viewer.md)). Never log a token, a header, a URL with its query or a secret.
- Keep every Valkey key and channel prefixed with `elysion:`.
- Pull requests of a PBI or Bug go into `release/next`, not `main` ([ADR 0030](docs/adr/0030-rolling-release-branch.md)).
- Pull request titles and commits are Conventional Commits: they give the version and the release notes. Before 1.0 use no `!` and no `BREAKING CHANGE:`, it would release 1.0.0 (#973).

## Workflow

Run `pnpm dev:infra` before working on a backend service locally; `pnpm dev:stack` is the whole stack as containers. Another worktree's stack has its own ports: read the dev stack file below.

**Documentation:** `docs/` is read on GitHub and on the site (`apps/site`, [ADR 0022](docs/adr/0022-documentation-site.md)): keep links relative, write words in angle brackets (`<name>`) in code or as `&lt;name&gt;`, and do not break a link (`pnpm build` and the `Pages` workflow check it).

**Size:** `pnpm test:repo` fails an `AGENTS.md` over 8 000 characters. Move what only some tasks need to `docs/agents-md-refs/` and name it under "Read before".

**Required checks** of a pull request into `release/**`: `pr-checks / PR checks`, `CI` (every job of `ci.yml`; a pull request skips those its files do not need) and `Stack` (the stack jobs of `container.yml`, skipped when nothing of the stack changed).

## Issue conventions

What is specific to this repository; the rest is in the `github-issue`, `github-milestone` and `planner` skills.

- Write issues in US English.
- Every issue is on [project 17](https://github.com/users/GravionLabs/projects/17) (`.github/workflows/issues.yml` adds it).
- Besides the level label, an issue has exactly one area label: `area:frontend`, `area:gateway`, `area:bff`, `area:realtime`, `area:business-backend` or `area:infra`.
- `PR checks` wants an ADR for a change under `governance.adrPaths` of `.agents/config.json` (compose files, `infra/`, Dockerfiles, workflows) and warns when code under `governance.specMap` changes without its spec.

## Read before

- Before running or changing the dev stack, a compose file or a second stack in a worktree, or looking into logs and traces, read [dev-stack.md](docs/agents-md-refs/dev-stack.md).
- Before changing a workflow, a Dockerfile, `infra/docker` or the realm, or reproducing a red CI job, read [ci-and-images.md](docs/agents-md-refs/ci-and-images.md).
- Before a release, a version change or a dependency update, read [releases-and-dependencies.md](docs/agents-md-refs/releases-and-dependencies.md).
- Before changing backup, restore, alerts or the dashboard, read [backup-and-observability.md](docs/agents-md-refs/backup-and-observability.md).
- Before fixing a red scan or audit, or adding an allowlist entry, read [docs/security.md](docs/security.md) ("Scanning in CI"); a transitive package is fixed with an `overrides` entry in `pnpm-workspace.yaml`.
