# Releases and dependency updates

## Releases

- Every merge to `main` that passes the checks is a release: four images on GHCR (`ghcr.io/gravionlabs/elysion-*`) and a GitHub release with a stable version below 1.0 ([ADR 0021](../adr/0021-versioning-and-releases.md)). The browser tests are one of the checks: all of them, in all three browsers, run before anything is published ([e2e-browsers.md](e2e-browsers.md)).
- The version and the release notes (`cliff.toml`) come from the Conventional Commits, so a pull request's title is one. Never edit the version in a `package.json` or tag by hand: the `release` job of `ci.yml` does it.
- Before 1.0 no commit carries `!` or `BREAKING CHANGE:`: it would release 1.0.0 (#973).
- The release pull request from `release/next` is merged with a merge commit by the owner, never squashed ([ADR 0030](../adr/0030-rolling-release-branch.md)). The order of the PBIs of a release is in [ROADMAP.md](../../ROADMAP.md).

## A break of the public API

`pnpm test:repo` compares `docs/api/openapi.v1.json` with the one of the highest stable release tag (`.github/scripts/api-contract.test.mjs`, the rules in `scripts/api-contract.mjs`) and fails on a change that is not additive ([ADR 0037](../adr/0037-compatibility-promise-of-1-0.md)). Where it cannot fetch that release, it fails in CI and is skipped locally.

It compares the schema of the webhook deliveries (`apps/business-backend/contracts/webhooks.v1.schema.json`) the same way, once a release has that file. A new event type, field or header goes into the file: `WebhookContractTests` and `WebhookSenderTests` fail until it does.

A break that is meant (a security fix) gets one entry per finding in `scripts/api-contract-exceptions.json`:

```json
[
  {
    "finding": "GET /public/v1/me: response 200 application/json field `name`: field removed",
    "release": "v0.5.0",
    "reason": "Why clients must lose it (#123)."
  }
]
```

`finding` is the line of the failed test, copied exactly; `release` is the tag the test names. The entry counts for that release only: remove it after the next release. An entry without a reason fails.

A new schema keyword is a finding until the comparison knows it: teach it in `scripts/api-contract.mjs`, with a test.

## Dependency updates

Renovate (`.github/renovate.json5`, [ADR 0024](../adr/0024-renovate-for-dependency-updates.md)) opens one grouped pull request against `release/next`, and one per major.

- Add no `groupName` of this repository: it would split the group.
- A release younger than 7 days is not installed (`minimumReleaseAge` in `pnpm-workspace.yaml`). A security fix younger than that gets an exact-version `minimumReleaseAgeExclude` entry (`cross-spawn@7.1.2`) in the same pull request, removed once it is older.
- When one update breaks the group, hold it back (`allowedVersions`) or split it out by hand.
- The base images of the Dockerfiles are pinned by digest. Digests from `mcr.microsoft.com` come without the 7-day wait: that registry publishes no release time.
- `typescript` stays below 7 and the Docker `node` image below 27: do not accept such an update by hand without changing the rule and its ADR.
