# Releases and dependency updates

## Releases

- Every merge to `main` that passes the checks is a release: four images on GHCR (`ghcr.io/gravionlabs/elysion-*`) and a GitHub release, a pre-release while `GitVersion.yml` has a `label` ([ADR 0021](../adr/0021-versioning-and-releases.md)). The browser tests are one of the checks: all of them, in all three browsers, run before anything is published ([e2e-browsers.md](e2e-browsers.md)).
- The version and the release notes (`cliff.toml`) come from the Conventional Commits, so a pull request's title is one. Never edit the version in a `package.json` or tag by hand: the `release` job of `ci.yml` does it.
- Before 1.0 no commit carries `!` or `BREAKING CHANGE:`: it would release 1.0.0 (#973).
- The release pull request from `release/next` is merged with a merge commit by the owner, never squashed ([ADR 0030](../adr/0030-rolling-release-branch.md)). The order of the PBIs of a release is in [ROADMAP.md](../../ROADMAP.md).

## Dependency updates

Renovate (`.github/renovate.json5`, [ADR 0024](../adr/0024-renovate-for-dependency-updates.md)) opens one grouped pull request against `release/next`, and one per major.

- Add no `groupName` of this repository: it would split the group.
- A release younger than 7 days is not installed (`minimumReleaseAge` in `pnpm-workspace.yaml`). A security fix younger than that gets an exact-version `minimumReleaseAgeExclude` entry (`cross-spawn@7.1.2`) in the same pull request, removed once it is older.
- When one update breaks the group, hold it back (`allowedVersions`) or split it out by hand.
- The base images of the Dockerfiles are pinned by digest. Digests from `mcr.microsoft.com` come without the 7-day wait: that registry publishes no release time.
- `typescript` stays below 7 and the Docker `node` image below 27: do not accept such an update by hand without changing the rule and its ADR.
