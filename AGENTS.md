# Elysion — Agent Instructions

Before working in `apps/<app>`, read its `AGENTS.md` where it has one. This file holds what every change needs.

## UI style guide

Before changing UI, read `docs/STYLEGUIDE.md` and, when its condition applies, the matching file in `docs/styleguide/`. The guide is binding: a deviation needs a reason in the PR description.

## Checks

Before a commit, run the tests of what you changed; for C# also `pnpm lint:dotnet`. The gate is `pnpm check:changed`; leave it and the full run to the checks of the pull request. Also verify that a change runs (build, start, hit the endpoint), not only that it compiles: each app's `AGENTS.md` names its check.

## Repo rules

- Fix a lint finding. When a rule does not fit, turn it off in the narrowest config with a `//` comment giving the reason, or with `// oxlint-disable-next-line <rule> -- <reason>`. Never bypass the pre-commit hook (`--no-verify`) or change it to make a commit pass.
- Never log a token, a header, a URL with its query, a connection string or a secret ([ADR 0025](docs/adr/0025-structured-logging-and-log-viewer.md)).
- Pull requests of a PBI or Bug go into `release/next`, not `main` ([ADR 0030](docs/adr/0030-rolling-release-branch.md)).
- Before 1.0 use no `!` and no `BREAKING CHANGE:` in a pull request title or a commit: it would release 1.0.0 (#973).
- Before an architectural change, read `docs/adr/` and `docs/specs/`; add or update an ADR when you make one.

## Read before

- Before writing or changing an issue, read [issues.md](docs/agents-md-refs/issues.md).
- Before writing or changing documentation: `docs/` is also read on the site (`apps/site`), so keep links relative and write words in angle brackets (`<name>`) in code or as `&lt;name&gt;`.
- Before editing `packages/`, adding a TypeScript project or a native dependency, moving TypeScript to another major, changing `pnpm-workspace.yaml` or making a test or build read a file of another app or outside the apps, read [workspace.md](docs/agents-md-refs/workspace.md).
- Before working on a backend service locally, running or changing the dev stack, a compose file or a second stack in a worktree, or looking into logs and traces, read [dev-stack.md](docs/agents-md-refs/dev-stack.md).
- Before changing a workflow, a Dockerfile, a compose file (`docker-compose*.yml`) or the realm (`infra/keycloak`), or reproducing a red CI job, read [ci-and-images.md](docs/agents-md-refs/ci-and-images.md).
- Before changing `infra/traefik/`, a `traefik.*` label or a route, read [gateway.md](docs/agents-md-refs/gateway.md).
- Before a release, a version change or a dependency update, read [releases-and-dependencies.md](docs/agents-md-refs/releases-and-dependencies.md).
- Before changing backup, restore, alerts or the dashboard, read [backup-and-observability.md](docs/agents-md-refs/backup-and-observability.md).
- Before fixing a red scan or audit, or adding an allowlist entry, read [docs/security.md](docs/security.md) ("Scanning in CI").
