# ADR 0024: Renovate, not Dependabot, for dependency updates

- Status: Accepted (amended 2026-12-05, #1012: base branch and groups; amended 2026-12-18, #1044: token, result check, majors grouped; see the Amendments below)
- Date: 2026-10-08
- Builds on: [ADR 0002](0002-typescript-version-split.md), [ADR 0021](0021-versioning-and-releases.md), [ADR 0030](0030-rolling-release-branch.md)

## Context

After the repository went public, Dependabot (`.github/dependabot.yml`) opened 15 pull requests at once, several of which made no sense
for this repository: TypeScript 7 (Angular and `@nestjs/cli` need TypeScript 6, [ADR 0002](0002-typescript-version-split.md)), Node 26 in the Dockerfiles
(24 is the LTS of this repository), and one pull request per package for Actions and tools that belong together. Dependabot can group
and ignore, but it cannot tie packages together by rule, hold a major back for good, or show a dashboard. The sibling project **ariadne** already runs
Renovate with a configuration made for the same stack (Angular, pnpm, SHA-pinned Actions).

## Decision

1. **Renovate** (`.github/renovate.json5`) replaces Dependabot for npm, NuGet, the Dockerfiles and GitHub Actions. It is run from a
   workflow (`renovate.yml`, Mondays, or by hand with a dry-run option), like ariadne's, with a token of the GravionLabs CI app (repository secrets `CI_APP_ID` and `CI_APP_PRIVATE_KEY`, #914; before that a secret `RENOVATE_TOKEN`
   that was never set; pull requests opened with the default `GITHUB_TOKEN` do not start CI). `renovate-config.yml` validates the configuration in a pull request.
2. **One group** for every minor, patch, pin and digest update, `all non-major dependencies`, as one pull request against `release/next`
   (see the Amendment below; until 2026-12-05 there were groups for Angular with TypeScript and `zone.js`,
   NestJS, Excalidraw with React, lint and format, build and test tooling, types, NuGet and GitHub Actions, against `main`). A major update is a
   pull request of its own with the label `major`; nothing is merged automatically.
3. **Rules that encode decisions:** `typescript` stays below 7, and the Docker `node` image below 27 (Node 26, the LTS since October 2026; it was 25 while Node 24 was the line) until somebody changes
   the rule on purpose. The shared `GravionLabs/ci` workflows and actions follow the major tag `@v1` (#914; `main` before) and are not pinned. Every other action stays pinned to a commit SHA, with the full version in a comment.
   The shared preset `github>GravionLabs/ci` holds a release back for 7 days (#914; security fixes exempt), and `minimumReleaseAge` in `pnpm-workspace.yaml` does the same for an install.
4. **Commits are `chore(deps): ...`,** which `cliff.toml` leaves out of the release notes. A known vulnerability joins the grouped pull request at once,
   outside the schedule (`osvVulnerabilityAlerts`), labelled `security`.
5. One Dependency Dashboard issue lists what is waiting.

## Amendment: one grouped pull request on release/next

2026-12-05, #1012 (owner decision GravionLabs/ci#325, the shared preset GravionLabs/ci#326).

Renovate opened its pull requests against `main`: up to ten groups on Mondays and one pull request per security advisory. Every one merged
into `main` put `main` ahead of `release/next` ([ADR 0030](0030-rolling-release-branch.md)), so the release pull request conflicted and needed
a back-merge with a merge commit and the owner's bypass (#917, #1011).

- `.github/renovate.json5` also extends the shared preset `github>GravionLabs/ci:release-next`, after `github>GravionLabs/ci`. It sets
  `baseBranchPatterns: ['release/next']` and one group, `all non-major dependencies`, for every minor, patch, pin and digest update, with
  security fixes joining it (`vulnerabilityAlerts.groupName`); majors keep their own pull requests. Dependency updates reach `main` with the
  release like every other change, and no back-merge is needed.
- The repository's own groups are removed: a later `groupName` rule would split the one group again. The holds stay: `typescript` below 7,
  the Docker `node` image below 27, the .NET 10 packages below 11, `GravionLabs/ci` at `@v1` without a digest pin, majors labelled `major`
  and not automerged. Schedule, labels, lock file maintenance (monthly, now on `release/next`) and the dashboard are unchanged.
- A security fix younger than 7 days, which `minimumReleaseAge` in `pnpm-workspace.yaml` refuses, gets an exact-version
  `minimumReleaseAgeExclude` entry (as `cross-spawn@7.1.2`) in that pull request, removed once the version is older.
- One weekly pull request fails as a whole when one update breaks a test: hold that package back in the same pull request (`allowedVersions`)
  or split it out by hand. Between a release merge and the next `release/next` (`github-release cut`) Renovate finds no base branch and skips
  that run.

## Amendment: scoped app token, result check, two grouped pull requests

2026-12-18, #1044 (GravionLabs/ci#358, #365, the preset change GravionLabs/ci#366).

Every run ended with `"result": "repository-changed"` and opened no pull request, while the workflow stayed green: Renovate pushed its
branch, could not set the commit status `renovate/stability-days` without _Commit statuses: write_, and aborted the repository.

- `renovate.yml` follows the reference in GravionLabs/ci: the app token is scoped to this repository and asks for Contents, Issues, Pull
  requests, Commit statuses and Workflows write, and Dependabot alerts read (so `vulnerabilityAlerts` sees the alerts). Renovate writes its
  log to a file, and `GravionLabs/ci/renovate/check-result@v1` fails the run unless the result is `done`. A `log-level` input sits next to
  `dry-run`.
- Majors join the preset's group `all major dependencies`, so a run opens at most two grouped pull requests against `release/next`
  (`all non-major dependencies`, `all major dependencies`), still labelled `major` and merged by a person.

## Amendment: base images pinned by digest

2026-12-27, #1098.

Every `FROM` of the five Dockerfiles names a readable tag and the digest of its multi-platform index (`tag@sha256:...`), so a build takes the
same image until Renovate changes the digest, and `arm64` still builds. A digest update is part of the group `all non-major dependencies`.

The 7-day wait of decision 3 needs a release time. Microsoft's registry (`mcr.microsoft.com`) publishes none, so Renovate would hold the .NET
digests back for good: for that registry only, `minimumReleaseAgeBehaviour` is `timestamp-optional`, and its updates come without the wait.

## Consequences

- Fewer, grouped pull requests on a schedule, and the decisions about TypeScript and Node are written down where the updates are made.
- The setup needs secrets that only the owner can add (`CI_APP_ID` and `CI_APP_PRIVATE_KEY` of the GravionLabs CI app since #914). Without them the
  workflow fails and nothing is updated; the failure is visible in Actions.
- GitHub's own **Dependabot alerts** (and security updates, if switched on in the settings) are separate from `dependabot.yml` and may still open
  a pull request for a vulnerability; switch security updates off in the repository settings if Renovate's `security` pull requests are enough.
