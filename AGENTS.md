# Elysion — Agent Instructions

Before working in `apps/<app>`, read its `AGENTS.md` where it has one. This file holds what every change needs.

## UI style guide

Before changing UI, read `docs/STYLEGUIDE.md` and, when its condition applies, the matching file in `docs/styleguide/`. The guide is binding: a deviation needs a reason in the PR description.

## Checks

Before a commit, run the tests of what you changed and format and lint of the changed files. Leave the gate and the full run to the checks of the pull request. Run it here only when the change is about these checks themselves or a person asks for it, once and never two at the same time. When a check of the pull request fails, run that test or step here before you push the fix.

- **The gate is `pnpm check:changed`** from the root (`[--base=<ref>]`).
- Everything, as CI does (the .NET tests only when a change can affect them): `pnpm format:check && pnpm lint && pnpm test && pnpm build`.
- `pnpm format` and `pnpm format:dotnet` apply the formatting.

Also verify that a change runs (build, start, hit the endpoint), not only that it compiles: each app's `AGENTS.md` names its check.

## Repo rules

- **pnpm only**, never `npm` or `yarn`.
- Fix a lint finding. When a rule does not fit, turn it off in the narrowest config with a `//` comment giving the reason, or with `// oxlint-disable-next-line <rule> -- <reason>`. Never bypass the pre-commit hook (`--no-verify`) or change it to make a commit pass.
- Every service logs JSON with a `requestId` ([ADR 0025](docs/adr/0025-structured-logging-and-log-viewer.md)). Never log a token, a header, a URL with its query or a secret.
- Keep every Valkey key and channel prefixed with `elysion:`.
- Pull requests of a PBI or Bug go into `release/next`, not `main` ([ADR 0030](docs/adr/0030-rolling-release-branch.md)).
- Pull request titles and commits are Conventional Commits: they give the version and the release notes. Before 1.0 use no `!` and no `BREAKING CHANGE:`, it would release 1.0.0 (#973).
- Before an architectural change, read `docs/adr/` and `docs/specs/`; add or update an ADR when you make one.

## Issue conventions

`PR checks` wants an ADR for a change under `governance.adrPaths` of `.agents/config.json` (compose files, `infra/`, Dockerfiles, workflows) and warns when code under `governance.specMap` changes without its spec.

## Adding a rule

Do not add a rule to an `AGENTS.md` yourself. Write it under "Suggested AGENTS.md additions" in the pull request; a person decides.

## Read before

- Before writing or changing an issue, read [issues.md](docs/agents-md-refs/issues.md).
- Before writing or changing documentation, read [documentation.md](docs/agents-md-refs/documentation.md).
- Before editing `packages/`, adding a TypeScript project or a native dependency, moving TypeScript to another major, changing `pnpm-workspace.yaml` or making a test or build read a file of another app or outside the apps, read [workspace.md](docs/agents-md-refs/workspace.md).
- Before working on a backend service locally, running or changing the dev stack, a compose file or a second stack in a worktree, or looking into logs and traces, read [dev-stack.md](docs/agents-md-refs/dev-stack.md).
- Before changing a workflow, a Dockerfile, `infra/docker` or the realm, or reproducing a red CI job, read [ci-and-images.md](docs/agents-md-refs/ci-and-images.md).
- Before a release, a version change or a dependency update, read [releases-and-dependencies.md](docs/agents-md-refs/releases-and-dependencies.md).
- Before changing backup, restore, alerts or the dashboard, read [backup-and-observability.md](docs/agents-md-refs/backup-and-observability.md).
- Before fixing a red scan or audit, or adding an allowlist entry, read [docs/security.md](docs/security.md) ("Scanning in CI"); a transitive package is fixed with an `overrides` entry in `pnpm-workspace.yaml`.
