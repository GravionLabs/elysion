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
- `packages/mcp-server` is the local MCP server ([spec](docs/specs/mcp-server.md)): only `elysion-client.ts` makes requests, nothing but MCP messages goes to stdout, and its tools delete nothing ([ADR 0042](docs/adr/0042-an-mcp-server-as-a-local-program.md)).
- Write issues in US English; besides the level label an issue has exactly one `area:*` label.
- A test, build, image or workflow job that newly reads a file outside its own app or package gets a rule in `scripts/check-changed-rules.mjs` and, where the lists of `.github/scripts/ci-changes.mjs` leave it out, there: otherwise a change of that file is merged untested.

## Read before

- Before writing or changing documentation: `docs/` is also read on the site (`apps/site`), so keep links relative and write words in angle brackets (`<name>`) in code or as `&lt;name&gt;`.
- Before fixing a red scan or audit, or adding an allowlist entry, read [docs/security.md](docs/security.md) ("Scanning in CI").
