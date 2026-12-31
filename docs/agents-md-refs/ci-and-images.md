# CI, Docker images and pinned actions

## Which jobs run

`.github/scripts/ci-changes.mjs` decides from the files of a pull request which jobs of `ci.yml` and `container.yml` run; the heads of the three files say what and why.

- A new file under the docs and config set that a build or a test reads belongs in `CODE_IN_DOCS`, a file outside the backend that a .NET test reads in the rule of `dotnet`, and a file besides the source that goes into an image or that a job of `container.yml` reads in the lists of that workflow. Otherwise the change is merged untested.
- The source of an app or a package builds no image and starts no stack (#1167). For a change of source that could break the stack or a browser test, start the whole run on the branch: `gh workflow run container.yml --ref <branch>`.
- The job of `ci.yml` that calls `container.yml` grants every permission a job of `container.yml` asks for, skipped ones too, or `ci.yml` does not start.
- The jobs `upgrade` and `side-by-side` run `scripts/upgrade-rehearsal.sh` and `scripts/side-by-side.sh`. Both delete the data of the compose project `elysion` when you run them locally ("Update" in [self-hosting.md](../self-hosting.md), "Two releases side by side" in [dev-stack.md](dev-stack.md)).

## Reproducing a CI job

`.github/workflows/ci.yml` shows the command of every job; run that one locally. The `e2e` job needs a Valkey on port 6379 (CI has a service container); locally `pnpm dev:infra` starts the stack's own on 6380, so set `REDIS_URL=redis://:dev-only-valkey-password@localhost:6380`.

## The names of the last release stay

`pnpm test:repo` fails when a name an operator configures Elysion with (a value of the chart, a secret key, a variable) is gone since the last release ([ADR 0037](../adr/0037-compatibility-promise-of-1-0.md), area 5; the rules are in `scripts/config-names.mjs`).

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
- Every base image is `tag@sha256:<digest>`, never a floating tag alone, with the digest of the multi-platform index (`docker buildx imagetools inspect <image>:<tag>`), not of one platform.
- The Node apps use `pnpm deploy --prod` in a multi-stage build, never a manual copy of `node_modules` (symlinks break across stages). Do the same for a new Node service.
- Node 26 no longer bundles corepack: the build stage installs it with `npm install --global corepack@<version>` (the one use of npm); install it once the same way locally.
- After changing `infra/docker`, a Dockerfile or the Keycloak realm, run `pnpm demo:check` (`scripts/demo-smoke.sh`) and then `pnpm test:browser` on the same running stack.

## Actions

Pin a new action to a commit SHA with the full version in a trailing comment (`owner/action@<sha> # v1.2.3`). Workflows and actions of GravionLabs/ci are referenced at `@v1`, never `@main`.
