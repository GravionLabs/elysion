# CI, Docker images and pinned actions

## The check `CI`

`ci.yml` runs on pull requests to `main` and to a release branch (`release/**`) and on pushes to both. Its job `CI` needs every pull-request job and is the one check of this workflow the rulesets require: a new job goes into its `needs:` (`.github/scripts/ci-aggregate.test.mjs` fails otherwise).

Its job `changes` (`.github/scripts/ci-changes.mjs`) decides from the pull request's files which jobs run:

| Output   | Jobs              | True for                                                                                                                 |
| -------- | ----------------- | ------------------------------------------------------------------------------------------------------------------------ |
| `code`   | `verify`, `e2e`   | any file that is not docs or config (the list is in the script)                                                          |
| `dotnet` | `dotnet-coverage` | `apps/business-backend/**`, `Directory.*` (not Markdown)                                                                 |
| `images` | `scan`            | `apps/**` (not Markdown), `packages/**`, `.trivyignore`, the root `package.json`, `pnpm-workspace.yaml`, `.dockerignore` |

`ci.yml`, `pnpm-lock.yaml` and the script itself set all three, and so do a push, a manual run and an empty or failed file list. `Format and repo checks` (format, `pnpm test:repo`, actionlint on changed workflows) and `Dependency audit` always run. **A new file under the docs and config set that a build or a test reads** belongs in `CODE_IN_DOCS` of the script, or it is merged untested.

## The check `Stack`

`container.yml` runs on the same pull requests. Its job `changes` compares the changed files with `STACK_PATHS`; the jobs `demo`, `kind` and `upgrade` are skipped when none matches. `Stack` needs all four and is the check a ruleset requires. A file that goes into the images or the demo stack belongs in `STACK_PATHS`.

## Reproducing a CI job

`.github/workflows/ci.yml` shows the command of every job; run that one locally. The `e2e` job needs a Valkey on port 6379 (CI has a service container); locally `pnpm dev:infra` starts the stack's own on 6380, so set `REDIS_URL=redis://:dev-only-valkey-password@localhost:6380`.

## Docker images

- Build from the repo root (`docker build -f apps/<app>/Dockerfile .`): the Dockerfiles copy `pnpm-workspace.yaml` and the lockfile from there.
- Every base image is `tag@sha256:<digest>`, never a floating tag alone, with the digest of the multi-platform index (`docker buildx imagetools inspect <image>:<tag>`), not of one platform. Renovate moves it; `.github/scripts/base-image-pins.test.mjs` checks the form.
- The Node apps use `pnpm deploy --prod` in a multi-stage build, never a manual copy of `node_modules` (symlinks break across stages). Do the same for a new Node service.
- Node 26 no longer bundles corepack: the build stage installs it with `npm install --global corepack@<version>` (the one use of npm); install it once the same way locally.
- After changing `infra/docker`, a Dockerfile or the Keycloak realm, run `pnpm demo:check` (`scripts/demo-smoke.sh`) and then `pnpm test:browser` on the same running stack. `container.yml` does both on pull requests that touch them.

## Actions

Pin a new action to a commit SHA with the full version in a trailing comment (`owner/action@<sha> # v1.2.3`). Workflows and actions of GravionLabs/ci are referenced at `@v1`, never `@main`.
