# CI, Docker images and pinned actions

## The check `CI`

`ci.yml` runs on pull requests to `main` and to a release branch (`release/**`) and on pushes to `main`, not to a release branch (#1172): the open release pull request runs it after every merge into `release/next`. Its job `CI` needs every pull-request job and is the one check of this workflow the rulesets require: a new job goes into its `needs:` (`.github/scripts/ci-aggregate.test.mjs` fails otherwise).

Its job `changes` (`.github/scripts/ci-changes.mjs`) decides from the pull request's files which jobs run:

| Output   | Jobs              | True for                                                                    |
| -------- | ----------------- | --------------------------------------------------------------------------- |
| `code`   | `verify`, `e2e`   | any file that is not docs or config (the list is in the script)             |
| `dotnet` | `dotnet-coverage` | `apps/business-backend/**`, `Directory.*`, root `.editorconfig` (and more)  |
| `images` | `scan`            | a list of the images whose Dockerfile or dependencies changed; `[]` is none |

**The .NET tests run in `dotnet-coverage` alone** (#1188): `verify` runs `pnpm test:without-dotnet` and still lints and builds the C#. `dotnet` is true for `apps/business-backend/**`, `Directory.*` (not Markdown), `pnpm-lock.yaml` and the root `.editorconfig`, `global.json` and `NuGet.config`. A file outside the backend that a .NET test starts to read belongs in that rule.

A pull request into `main` sets all three whatever files changed, and so do `ci.yml`, the script itself, a push, a manual run and an empty or failed file list. `Format and repo checks` (format, `pnpm test:repo`, actionlint on changed workflows) and `Dependency audit` always run. **A new file under the docs and config set that a build or a test reads** belongs in `CODE_IN_DOCS` of the script, or it is merged untested.

## Concurrency

A newer push to a pull request cancels the older run of `ci.yml` and of `container.yml`. **Not for the release pull request** (`release/next` of this repository, #1180): its running run of each workflow goes on to its end and one more waits, the newest, which covers the commits in between because it runs every job. So the result for the newest commit can take one whole run longer, about 35 minutes for `container.yml`. A push to `main` is not cancelled either.

## The check `Stack`

`container.yml` runs on the same pull requests, and the same script decides in its job `changes`. **The source of an app or a package builds no image and starts no stack** (#1167). `Stack` needs all these jobs and is the check a ruleset requires; it reports also when all of them are skipped.

| Output    | Jobs                                      | Set for                                                                                                                                                                                                                               |
| --------- | ----------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `stack`   | `demo`, `kind`, `upgrade`, `side-by-side` | what an image is made of besides the source (Dockerfile, dependencies, nginx configuration), a migration, a compose file, `infra/{backup,traefik,keycloak}`, the scripts the jobs run, the update test of `apps/e2e`, `container.yml` |
| `kind`    | `kind`                                    | `infra/helm`, `infra/kind`                                                                                                                                                                                                            |
| `browser` | `demo`, shortened                         | `apps/e2e`: the changed specs in Chromium, all of them when something they share changed (helpers, fixtures, configuration)                                                                                                           |

- **Everything runs for a pull request into `main`**, so for the open release pull request after every merge into `release/next`; a newer merge does not cancel its running run (see below). A red run opens the Bug "the stack is red on release/next" or comments on the open one, and a green run closes it (the job `report`).
- **After the merge into `main`**, `ci.yml` calls `container.yml` (`workflow_call`, input `release`) for the browser tests alone: all specs in all three browsers ([e2e-browsers.md](e2e-browsers.md)). `version`, `images` and `release` wait for it. The calling job grants every permission a job of `container.yml` asks for, skipped ones too, or `ci.yml` does not start.
- For a change of source that could break the stack or a browser test, start the whole run on the branch: `gh workflow run container.yml --ref <branch>`.
- A new file that goes into an image besides the source, or that a job of `container.yml` reads, belongs in the lists of the script; a folder a Dockerfile copies belongs in `NODE_IMAGES` (a test compares them).

### The job `upgrade`

It runs `bash scripts/upgrade-rehearsal.sh <version>` once for each release that `node scripts/release-versions.mjs upgrade-from` names (the last stable release, and from 1.0.0 on also 1.0.0): start that release, fill it, back it up, switch to images of the checkout and compare, restore the backup on that release and compare again. The job `changes` works the list out from all tags (`fetch-depth: 0`). One red version fails the job and so `Stack`; the others run to their end (`fail-fast: false`). A failed run prints the logs of the services. To run it locally see "Update" in [self-hosting.md](../self-hosting.md): it deletes the data of the compose project `elysion`.

### The job `side-by-side`

It runs `bash scripts/side-by-side.sh <version>` for the release that `node scripts/release-versions.mjs last` names, first through the mixtures of the two releases, then with `--tab --force` for the tab that stays open during the update ([ADR 0037](../adr/0037-compatibility-promise-of-1-0.md)). The log names each mixture, and the first one that does not work ends the job and so makes `Stack` red. A failed run prints the logs of the services and uploads the Playwright report of the tab (`playwright-report-side-by-side`). To run it locally see "Two releases side by side" in [dev-stack.md](dev-stack.md): it deletes the data of the compose project `elysion`.

## Reproducing a CI job

`.github/workflows/ci.yml` shows the command of every job; run that one locally. The `e2e` job needs a Valkey on port 6379 (CI has a service container); locally `pnpm dev:infra` starts the stack's own on 6380, so set `REDIS_URL=redis://:dev-only-valkey-password@localhost:6380`.

## The names of the last release stay

`pnpm test:repo` compares the checkout with every release an upgrade starts from (`upgradeFrom` of `scripts/release-versions.mjs`: the highest stable tag, and from 1.0.0 on also 1.0.0), for area 5 of [ADR 0037](../adr/0037-compatibility-promise-of-1-0.md) (`.github/scripts/config-names.test.mjs`, the rules in `scripts/config-names.mjs`). It fails when one of these is gone, or a value no longer takes a type it took:

| Name in the message         | Read from the release                                                                                    | Gone when the checkout                                                          |
| --------------------------- | -------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------- |
| `value <path>`              | `values.schema.json` (`name.*`: a name of the operator's choice in a map, `name[]`: the items of a list) | does not have it in the schema                                                  |
| `secret key <KEY>`          | what the templates of the chart give to `elysion.secretEnv` and `secretKeyRef`                           | does not give it to them                                                        |
| `.env variable <NAME>`      | `.env.example` and `.env.prod.example`, the names `docker-compose.yml` or `docker-compose.prod.yml` read | no longer has it in an example, or neither compose file reads it                |
| `<service> variable <NAME>` | `## Configuration` of `docs/specs/bff.md` and `business-backend.md`, `apps/realtime/.env.example`        | does not name it in the source of the service (tests and comments do not count) |

The source of a service is `apps/<service>/src`, for `bff` and `realtime` also `packages/node-logging/src`. The chart of the checkout also has to render with `values-kind.yaml`, `values-production.example.yaml` and `values-kind.yaml` plus `snapshot-values/options.yaml` of each of those releases. Where the releases cannot be fetched or `helm` is missing, the test fails in CI and is skipped locally.

A removal on purpose, possible only before 1.0.0, gets one entry per name in `scripts/config-names-exceptions.json`:

```json
[
  {
    "name": "value quotas.maxBoards",
    "release": "v0.5.0",
    "reason": "Why operators lose it (#123)."
  }
]
```

`name` is the line of the failed test up to the colon, `release` the tag the test names. The entry counts for that release only: remove it after the next release. An entry without a reason fails, and so does one for 1.0.0 or later. It does not stop the chart from refusing a values file of the release that sets a removed value: the render check has no exception.

## Docker images

- Build from the repo root (`docker build -f apps/<app>/Dockerfile .`): the Dockerfiles copy `pnpm-workspace.yaml` and the lockfile from there.
- Every base image is `tag@sha256:<digest>`, never a floating tag alone, with the digest of the multi-platform index (`docker buildx imagetools inspect <image>:<tag>`), not of one platform. Renovate moves it; `.github/scripts/base-image-pins.test.mjs` checks the form.
- The Node apps use `pnpm deploy --prod` in a multi-stage build, never a manual copy of `node_modules` (symlinks break across stages). Do the same for a new Node service.
- Node 26 no longer bundles corepack: the build stage installs it with `npm install --global corepack@<version>` (the one use of npm); install it once the same way locally.
- After changing `infra/docker`, a Dockerfile or the Keycloak realm, run `pnpm demo:check` (`scripts/demo-smoke.sh`) and then `pnpm test:browser` on the same running stack. `container.yml` does both on pull requests that touch them, but not for a change of an app's source.

## Actions

Pin a new action to a commit SHA with the full version in a trailing comment (`owner/action@<sha> # v1.2.3`). Workflows and actions of GravionLabs/ci are referenced at `@v1`, never `@main`.
