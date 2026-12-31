# Releases and dependency updates

## Releases

- The version and the release notes (`cliff.toml`) come from the titles of the pull requests ([ADR 0021](../adr/0021-versioning-and-releases.md)). Never edit the version in a `package.json` or tag by hand: the `release` job of `ci.yml` does it.
- The release pull request from `release/next` is merged with a merge commit by the owner, never squashed ([ADR 0030](../adr/0030-rolling-release-branch.md)). The order of the PBIs of a release is in [ROADMAP.md](../../ROADMAP.md).

## Stored board documents

`apps/frontend-canvas/src/fixtures/stored-documents/` holds board documents as earlier releases stored them; the canvas, the realtime service and the BFF each load every one of them in their `stored-documents.spec.ts` ([ADR 0037](../adr/0037-compatibility-promise-of-1-0.md), area 2).

- A pull request that changes what is written adds a document: extend `apps/frontend-canvas/src/yjs/write-stored-document.ts` when there is something new to write; the failing `stored-documents.spec.ts` of the canvas names the command that writes the next number.
- A released document is never changed or removed within 1.x. One that no release carries yet may be deleted and written again. The documents of 0.x are not promised by the ADR, and are kept too.
- After an Excalidraw update that changes the fields of an element, stored documents stay as they are: give `fixtures/stored-documents/elements.json` (the writer's input) the new fields, as the new version creates them, and write the next document. If a test then fails for an older document, the canvas no longer reads it as it was stored: that is a break to fix, not a document to edit.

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

- A security fix younger than the 7 days of `minimumReleaseAge` (`pnpm-workspace.yaml`) gets an exact-version `minimumReleaseAgeExclude` entry (`cross-spawn@7.1.2`) in the same pull request, removed once it is older.
- When one update breaks the group, hold it back (`allowedVersions`) or split it out by hand.
