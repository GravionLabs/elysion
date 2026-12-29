# ADR 0030: A rolling release branch, release milestones and a roadmap of the order

- Status: Accepted, amended by #888 (no `+semver: minor` commit and no `Minor` increment: the bump comes from the Conventional Commits), #1180 (the runs of the release pull request are not cancelled) and #1188 (the .NET suite runs in one job)
- Date: 2026-10-31
- Amends: [ADR 0021](0021-versioning-and-releases.md)
- Builds on: the release model of [GravionLabs/skills](https://github.com/GravionLabs/skills) (`github-release`, `deliver`)

## Context

Since 0.1 every release had a branch of its own (`release/0.1` … `release/0.4`), cut by hand, written into each feature issue and merged into
`main` once. The milestones were phases (`M1 Foundation` … `M16 Workshops and integrations`), not releases, and `docs/roadmap.md` tells what
each phase brought, not the order in which the open issues are worked on. The ruleset on `release/**` required only the `ready` check, so a
pull request with red CI could be merged into a release branch.

The owner wants to deliver PBIs with the `deliver` skill of GravionLabs/skills. It expects the release model of that repository: one rolling
branch `release/next`, a GitHub milestone per release, and a ruleset whose required checks are the gate, because the merges are made by an agent.

## Decision

1. **One rolling branch `release/next`** replaces `release/<x.y>`. It is cut from `main` (`github-release cut`), every PBI branch
   (`<type>/<nr>-<slug>`) is cut from it and squash-merged back, and it is merged into `main` once per release with a merge commit. After that
   merge it is recreated from `main` by the next `cut`, never continued. A hotfix goes to `main` and `main` is then merged into `release/next`.
2. **The release pull request** is kept open and current by `.github/workflows/release-branch.yml` (the reusable `release-branch.yml` of
   GravionLabs/ci), which also labels the issues merged into the branch `merged`. `github-release finish` adds the `+semver: minor` commit;
   the owner merges.
3. **The ruleset on `release/**`** requires the CI jobs (`Format, lint, test, build`, `.NET coverage`, `BFF and realtime e2e, coverage`, the
   four `Scan` jobs, `Dependency audit`) besides `ready`. The owner keeps the bypass for the `+semver` commit.
4. **Milestones are releases.** The open milestone `M16 Workshops and integrations` becomes `0.5.0`; later releases get the next version as
   their name. `GitVersion.yml` sets `next-version: 0.5.0` (the tags so far are all `0.1.0-beta.N`) and gives `release/next` the `Minor`
   increment. `main` keeps the label `beta`, so the release is `0.5.0-beta.N`, a pre-release, as in [ADR 0021](0021-versioning-and-releases.md).
5. **`ROADMAP.md` at the root** gives the order of the open PBIs of the current release, their dependencies and decisions, like the roadmap of
   GravionLabs/skills. `docs/roadmap.md` stays the history of what was built, on the documentation site, and links to it.

## Consequences

- `/deliver <nr>` and `/deliver --milestone 0.5.0` work on this repository; a red required check blocks the merge whatever the agent does.
- `release/0.1` … `release/0.4` are not used any more; the owner deletes them (`git push origin --delete release/0.4` and so on), the released
  ones are in the history of `main`.
- Every pull request into `release/next` waits for the whole CI, including the image scans. A flaky or slow job now blocks the merge.
- The `Phase` field of the project board and the M1–M15 milestones stay as history; new issues get a release milestone.

## Amendment (#888): no bump commit, the merge methods

- `github-release finish` adds no `+semver: minor` commit any more, and `GitVersion.yml` gives `release/next` no `Minor` increment: the
  version comes from the Conventional Commits merged into the branch ([ADR 0021](0021-versioning-and-releases.md), amendment). A `feat:`
  makes the release a minor, a release of `fix:` only a patch.
- A pull request into `release/**` is squash-merged, so its checked title is the one commit of the PBI; the release pull request and a
  hotfix into `main` are merged with a merge commit, so GitVersion and the release notes see every Conventional Commit. The rulesets say
  so (`allowed_merge_methods`); the owner keeps the bypass for a back-merge of `main` into `release/next`.
- Since #869 the rulesets require the aggregate check `pr-checks / PR checks` of the shared `pr-checks.yml` instead of `ready`.

## Amendment (#1050): one aggregate check for `ci.yml`

- The rulesets `main` and `release` had come to require only `pr-checks / PR checks`, so a pull request was merged while `ci.yml` was
  still running or already red. `ci.yml` now has a job `CI` that needs every job that runs on a pull request and fails when one of them
  failed or was cancelled; a skipped job counts as passed. `.github/scripts/ci-aggregate.test.mjs` fails when a job is missing from it.
- Both rulesets are to require `CI` next to `pr-checks / PR checks` (#1053, a settings change after the workflow is merged). This replaces
  the list of job names in point 3, which changes with every new or renamed job.
- `ci.yml` also runs on a push to `release/**`, so a commit that reaches the branch without a pull request (a back-merge of `main`) has
  the check too.

## Amendment (#1051): a pull request runs only the jobs its files need

- A pull request that changed only documents or configuration ran the build, the tests, the coverage and the four scans. `ci.yml` now has a
  job `changes` (`.github/scripts/ci-changes.mjs`) that skips `verify` and `e2e` without code, `dotnet-coverage` without a change of the
  backend and `scan` without a change of the images. `CI` counts a skipped job as passed and needs `changes`, so its failure is red.
- A new job, `Format and repo checks`, and `Dependency audit` run on every change.
- The filter fails open: a push, a manual run, an empty or failed file list, `ci.yml`, the lockfile and the script itself run everything.
  A push to `main` or a release branch therefore still runs every job, and a release waits for all of them.
- A dead link of a docs-only pull request is now found by the `Pages` workflow, which is not a required check, and after the merge by the
  push to `release/next`.

## Amendment (#1008): one aggregate check for `container.yml`

- `container.yml` ran only on pull requests that touch its paths, so its jobs could not be required: a check that never reports blocks a
  pull request for good. #987 was merged with a red stack job. The workflow now runs on every pull request, and its job `changes` decides
  from the changed files whether the three stack jobs run or are skipped.
- Its job `Stack` needs all of them and fails when one failed or was cancelled; a skipped job counts as passed. It needs `changes` as well,
  because a failed `changes` leaves the stack jobs only skipped.
- The ruleset `release` is to require `Stack` next to `CI` and `pr-checks / PR checks` (a settings change after the workflow is merged).

## Amendment (#1167): the source of an app builds no image

- Nearly every pull request changes the source of an app, and each one built the four images, started the stack, ran the browser tests in
  three browsers, the chart on kind and the upgrade (about 37 runner minutes) and scanned four images (about 5). All repositories of the
  account share the runners. On 2026-12-27 `container.yml` alone took 944 minutes for pull requests.
- A pull request now runs them only for what the images are made of besides the source (a Dockerfile, a dependency), a migration, a
  compose file, or the configuration and scripts of the stack. The chart and the kind setup run only `kind`. `scan` runs for the images
  whose Dockerfile or dependencies changed. `.github/scripts/ci-changes.mjs` holds the rules for both workflows.
- A pull request that changes browser tests runs those tests in Chromium (about 5 minutes), so that no test reaches `release/next` without
  a run. One against the published images was rejected: they are as old as the last release and would fail for a feature merged since.
- Everything runs for a pull request into `main`. The release pull request is open all the time, so that is after every merge into
  `release/next`; a newer merge cancels the older run, and the last state always gets a whole one. A daily run was rejected: it would save
  up to 180 minutes on a busy day, but `Stack` would be green on the release pull request for a state nobody tested.
- The price: a fault of the stack is found on `release/next`, after the merge. A red run there opens a Bug (the job `report`) and a green
  one closes it. The ruleset `main` should require `Stack` too, so that no release is made from a red stack (a settings change of the owner).

## Amendment (#1172): a merge into `release/next` runs `ci.yml` once

- Every merge into `release/next` ran the whole of `ci.yml` twice for the same commit, about 22 runner minutes each: for the push and for
  the release pull request. `ci.yml` now runs on a push to `main` only. This replaces the rule of #1050 that a push to `release/**` runs it.
- The run that stays is that of the release pull request, whose `CI` the ruleset `main` requires. A pull request into `main` runs every job
  and scans all four images, whatever files changed (`ci.yml` passes the base branch to `.github/scripts/ci-changes.mjs`, as
  `container.yml` does). This replaces, for `release/**`, what the amendment #1051 says about the push.
- Skipping the run of the release pull request instead was rejected: its skipped `CI` would count as passed next to a red one of the push.
- A back-merge of `main` needs no push run, because it updates the release pull request. After a release `release-branch.yml` opens a new
  one with the first push. A commit on `release/next` has no `CI` while no release pull request is open.
- The price: a pull request into `release/next` could restore a cache that the push run of `release/next` had saved, but not one of the run
  of the release pull request. After a change of the lockfile these pull requests download the packages until the next release. The times of
  `verify` and `e2e` with and without a matching cache are in the pull request of #1172; they showed no clear difference.

## Amendment (#1180): the runs of the release pull request run to their end

- `ci.yml` and `container.yml` cancelled the older run of a pull request, so every merge into `release/next` cancelled the checks of the
  merge before it. On 2026-12-27, 03:30 to 17:00 UTC, 12 of 17 runs of `container.yml` (about 35 minutes each) for the release pull request
  were cancelled, and 8 of 17 of `ci.yml`: while merges follow each other faster than a run takes, nobody learns whether the base is green.
- A push to `release/next` no longer cancels the running run of the release pull request. Of the waiting runs GitHub keeps the newest. It
  runs every job, so it covers the commits in between. Every other pull request cancels its older run as before. This replaces "a newer
  merge cancels the older run" of the amendment #1167.
- The price: the result for the newest commit can wait up to one run of `container.yml`, also right before a release.

## Amendment (#1185): Firefox and WebKit run the main paths, all browser tests run before a release

- All browser tests ran in Chromium, Firefox and WebKit: 416 runs in a job of about 31 minutes, on the release pull request after every
  merge into `release/next`. In the last 45 failed runs of `container.yml` no fault of the app was found by Firefox or WebKit alone.
- Chromium runs all specs. Firefox and WebKit run the main paths and what depends on the engine, named in one list in
  `apps/e2e/playwright.config.ts`. A new spec runs in Chromium only unless it is entered there.
- On a push to `main`, `ci.yml` calls `container.yml` for all specs in all three browsers, and `version`, `images` and `release` wait for it.
  A red run publishes nothing. Only that run sets `E2E_ALL_BROWSERS`.
- The price: a fault that one engine shows outside the list is found when the code is already in `main`, and the release waits for the
  correction. A flaky test can hold up a release. A release takes about 23 minutes longer.
- Rejected: running all specs in all three on the release pull request (the time it saves after every merge is the point).

## Amendment (#1188): the .NET suite runs once

- A pull request ran the .NET suite twice: in `Format, lint, test, build` through `pnpm test` and in `.NET coverage`. It now runs in
  `.NET coverage` alone, so only when a change can affect it. A red test fails that job and so `CI`; the coverage is uploaded then too.
- The jobs of `ci.yml` that build or test code: `Format, lint, test, build` (every test but the .NET suite; lints and builds the C#),
  `.NET coverage` (the .NET suite), `BFF and realtime e2e, coverage`.
- `pnpm test` still runs everything; the job runs `pnpm test:without-dotnet`.
- The price: a file that the .NET tests depend on and `.github/scripts/ci-changes.mjs` does not know reaches `release/next` without them.
  The release pull request into `main` runs them all.
