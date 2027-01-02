# ADR 0037: What 1.0 promises to keep compatible

- Status: Accepted (2026-12-29, by the product owner, as proposed); [ADR 0042](0042-an-mcp-server-as-a-local-program.md) (proposed) adds
  two keys of an element's `customData` to the promise of area 1
- Date: 2026-12-27
- Issues: #965 (Feature #943)
- Builds on: [ADR 0033](0033-public-api-tokens-and-webhooks.md) (versions of the public API), [ADR 0026](0026-board-document-compaction-and-limits.md) (generations of the board document), [ADR 0021](0021-versioning-and-releases.md) (version numbers), [ADR 0030](0030-rolling-release-branch.md) (the rolling release branch), [ADR 0017](0017-internal-api-authentication.md) (internal calls), [ADR 0018](0018-kubernetes-packaging.md) (the Helm chart)

## Context

Elysion is a pre-release. With 1.0 the version number starts to say something: by [ADR 0021](0021-versioning-and-releases.md) it
comes from the Conventional Commits, so `<type>!:` or `BREAKING CHANGE:` makes the next major. Nothing says as a whole what a
major protects. Parts of a promise exist: [ADR 0033](0033-public-api-tokens-and-webhooks.md) and [api.md](../api.md) keep `/public/v1`
six months after a `/public/v2`, [webhooks.md](../webhooks.md) calls a new event type additive, and
[self-hosting.md](../self-hosting.md#update) says that the database is migrated by itself.

What the code does today (checked on 2026-12-27):

- **Public API.** `apps/bff/src/public-api/openapi.spec.ts` fails when `docs/api/openapi.v1.json` is not what the code generates, and
  the end-to-end tests check answers against that document. A breaking change that commits the new document passes.
- **Database.** EF Core migrations, applied at start-up or by the chart's migration job. None renames or drops a column or a table on
  the way up; some change data.
- **Board documents** are Yjs states without a format number. The `generation` of [ADR 0026](0026-board-document-compaction-and-limits.md)
  says that a document was rebuilt, not which format it has. Browsers keep unsent changes in IndexedDB, per board and generation.
- **Upgrade test.** The `upgrade` job of `.github/workflows/container.yml` starts the last pre-release with that release's compose file,
  fills it (`scripts/fill-stack.mjs`), takes a backup and switches to the pull request's images and compose file. It checks one step
  only, and of a board's document it counts the elements.
- **Internal calls** go from the BFF to the backend, between the realtime service and the backend (both directions), and over the
  Valkey relay between instances. The services carry no version of these contracts.
- **The socket** has numbered message types; the canvas ignores one it does not know, and the realtime service logs and drops it.
- **The chart** refuses unknown values and wrong types (`values.schema.json`); `infra/helm/snapshot.sh` checks that and the
  rendered manifests.

## Words used here

- **A release of 1.x** is every `1.y.z` that is published. The **previous minor** of `1.y` is every `1.(y-1).z` and `1.y.z` before it.
- **Additive**: what a client, operator or older instance already uses keeps its name, type and meaning; new things are optional.
- **The documented update**: take the new release's compose checkout or chart, set the image version, run `docker compose up -d` or
  `helm upgrade` (and first take the backup that [self-hosting.md](../self-hosting.md#update) asks for).

## The areas

Each area has the options, the recommendation, and under it what is promised, what is not, and the check that proves it or is missing.

### 1. The public API v1 and the webhook payloads

| Option | Within 1.x                                                                          | For                                    | Against                                                    |
| ------ | ----------------------------------------------------------------------------------- | -------------------------------------- | ---------------------------------------------------------- |
| A      | Only additive changes                                                               | A script written for 1.0 keeps working | A mistake in v1 stays until `/public/v2`                   |
| B      | Breaking changes after a notice period (`Deprecation`, `Sunset`) in a minor release | Mistakes are fixed sooner              | A minor update can break a script; the number says nothing |
| C      | No promise beyond ADR 0033's "a breaking change is a new path"                      | Nothing to do                          | "Breaking" stays undefined, also for webhooks              |

**Recommendation: A.**

**Promised.**

- `/public/v1`: no route, method, field, scope or error type is removed or renamed, no type or meaning changes, no optional input
  becomes required and no accepted input is refused. New routes, optional parameters, response fields and values of response enums
  are additive; a client ignores a field it does not know and copes with a value it does not know.
- Personal access tokens keep working until they expire or are revoked.
- Webhooks: the fields of the payload, of each event's `data`, the `Elysion-*` headers and the signature scheme only grow. New event
  types are additive ([webhooks.md](../webhooks.md)).

**Not promised.**

- The inside of an element (the Excalidraw JSON of the elements routes) follows the Excalidraw version that Elysion ships.
- Texts of error messages, the order of JSON keys, limits such as the rate limit, and the timing of webhook deliveries.
- A change needed to close a security hole may break a client; it is named under **Breaking changes** in the release notes.

**Checks.** There: the committed OpenAPI document and the contract tests (the change shows in the diff). **Missing:** a check that
compares the document with the one of the last release and fails on a change that is not additive; a contract of the webhook payloads
(a schema per event type, tested against what the backend sends and compared the same way). `WebhookEventTests` covers today's events,
not that they stay.

### 2. The database and the board documents of earlier 1.x

| Option | A 1.x release reads                                 | For                                   | Against                                                  |
| ------ | --------------------------------------------------- | ------------------------------------- | -------------------------------------------------------- |
| A      | The data of every earlier 1.x, directly             | Update whenever you like, in one step | Migrations and readers of old shapes stay for all of 1.x |
| B      | The data of the previous minor; older ones in steps | Old code can be removed               | Skipping releases needs manual steps                     |

**Recommendation: A.**

**Promised.**

- The documented update brings the database, the stored files, board documents, versions (snapshots), templates and the changes a
  browser still holds offline from any 1.x to any later 1.x, without a further step and without losing content. (The one exception
  stays: offline changes of a document that was rebuilt meanwhile are dropped with a message, ADR 0026.)
- So within 1.x no migration is removed or squashed, and every shape of a document that a 1.x release wrote stays readable. A change
  of the document format is made by the reading side, or by the server before anybody connects (with a new generation, ADR 0026).
- The bundled compose file keeps the major version of Postgres that 1.0 has, unless it upgrades the data itself.

**Not promised.**

- Data of 0.x beyond what the release notes of 1.0.0 say.
- Keycloak's realm and an Elysion operator's own Postgres, object store or Keycloak upgrades. A realm is only imported into a fresh
  database, so a 1.x release must keep working with the realm of 1.0; a new feature that needs a realm change is off until the
  operator makes it.
- A database changed by hand.

**Checks.** There: the `upgrade` job (one step), `scripts/backup-rehearsal.sh` (the same version). **Missing:** a test that upgrades a
1.0 installation to the latest version and compares the content, not only the counts; stored documents written by each minor as test
data of the canvas and the realtime service. The `upgrade` job also needs a change for 1.0 itself: a stable release does not move the
image tag `next` (ADR 0021), so it would go on starting the last pre-release.

### 3. The internal APIs, and old and new instances side by side

| Option | May run together during an update    | For                                 | Against                                              |
| ------ | ------------------------------------ | ----------------------------------- | ---------------------------------------------------- |
| A      | Any two releases of 1.x              | Any rolling update is safe          | Nothing internal can ever be removed in 1.x          |
| B      | A release and the previous minor     | Cleanup is possible one minor later | A larger jump may fail requests while it runs        |
| C      | Nothing: stop everything, then start | No compatibility work               | Every update is downtime, also with several replicas |

**Recommendation: B.**

**Promised.**

- While a rolling update from the previous minor runs, instances of both releases work together: the calls between the services,
  the WS token, the relay messages in Valkey and the database. No saved edit is lost.
- So a change is made in two releases: add and use the new first, remove the old at the earliest one minor later (a column, an
  internal route, a claim, a message type). Old instances must work on the migrated database.

**Not promised.**

- The internal APIs for anybody outside the release: they are not a contract for third parties.
- No errors during a jump over more than the previous minor. It loses no stored data, but stop the services first to avoid errors.
- An update without interruption with one replica per service, with `docker compose`, or when `migrateJob.enabled` is off with
  several backend replicas (they race, `values.yaml`).

**Checks.** There: unit tests of each side; the `kind` job upgrades a running release, but to the same images. **Missing:** a test
that runs the last release and the new build side by side (old BFF and realtime against the new backend and the reverse, two
realtime instances on one board).

### 4. The wire protocol towards tabs that are open during an update

| Option | A tab opened before the update                                         | For                                  | Against                                                 |
| ------ | ---------------------------------------------------------------------- | ------------------------------------ | ------------------------------------------------------- |
| A      | Keeps working against every later 1.x                                  | Nobody has to reload                 | The BFF's browser routes (`/api`) freeze for all of 1.x |
| B      | From the previous minor keeps working; an older one may have to reload | Changes are possible one minor later | Needs a way to tell an old tab to reload                |
| C      | Is told to reload after every update                                   | No compatibility work                | Interrupts people, several times a week                 |

**Recommendation: B.**

**Promised.**

- A tab from the previous minor keeps editing and saving: the socket's message types, close codes and the generation rule of
  ADR 0026, and the `/api` routes it calls, stay. New message types are additive; a client ignores one it does not know.
- A tab of any 1.x never loses an edit silently: it syncs, or it says that a reload is needed or that an edit could not be kept.

**Not promised.** That a part of the app that the tab has not loaded yet (a page, the PDF import) still loads after the update: the
new frontend does not serve the old files. A reload fixes it.

**Checks.** There: the tests of generations and reconnects (`apps/e2e/tests/reconnect.spec.ts`, one version). **Missing:** a test that
a tab of the last release edits a board on the new services; a test that both ends ignore an unknown message type; a way to tell a
tab that it is too old (a protocol number at the handshake and a close code), and a message with a reload when a part fails to load.

### 5. The values of the Helm chart and the environment variables

| Option | Within 1.x                                                                 | For                                 | Against                                  |
| ------ | -------------------------------------------------------------------------- | ----------------------------------- | ---------------------------------------- |
| A      | Names and meanings stay; new ones are optional                             | The old configuration keeps working | An unlucky name stays until 2.0          |
| B      | Renames with the old name accepted and a warning, removed in a later minor | Names can be fixed                  | An operator who skips releases is broken |
| C      | Free to change, named in the release notes                                 | Nothing to do                       | Every update can need manual steps       |

**Recommendation: A** (a rename is possible only if the old name keeps working for all of 1.x).

**Promised.**

- The values of the chart, the variables of `.env` and the documented variables of the services, and the keys of the Kubernetes
  Secret, stay and keep their meaning. A new one has a default that behaves as before, or belongs to a feature that is off by default.
- A values file or `.env` that works with a 1.x works with every later 1.x.

**Not promised.**

- The names and labels of rendered Kubernetes objects, the templates of the chart, the Traefik configuration and the compose services
  for anybody who overrides them.
- A default may change when it does not change behavior a person sees (resource requests, say); image tags always change.
- `helm upgrade --reuse-values`, which leaves out the defaults that a newer chart adds: pass your values file, or
  `--reset-then-reuse-values`.
- Variables that no guide names, and everything of the development stack.

**Checks.** There: `values.schema.json` (an unknown or removed value fails the upgrade loudly), the rendered snapshots, the startup
checks of required settings, and the `upgrade` job (from the old compose file to the new one, without a `.env`). **Missing:** a test
that renders the latest chart with the values files of 1.0.0 and compares the list of values and variables with that of 1.0.0.

### 6. A downgrade

| Option | Going back                                                | For                                  | Against                                                   |
| ------ | --------------------------------------------------------- | ------------------------------------ | --------------------------------------------------------- |
| A      | Not supported: restore the backup taken before the update | Honest and simple; nothing to build  | Loses what was done since the update                      |
| B      | The images of the previous minor on the new data          | A bad release is rolled back quickly | Every release must be tested backwards                    |
| C      | Any earlier 1.x, with down migrations                     | Full freedom                         | Down migrations lose data and would have to be tested too |

**Recommendation: A.** The rules of area 3 will often let the previous images run on the new database, but that is not promised
until a test proves it; B can be added in a later minor without breaking anything.

**Promised.** A backup taken with the older release restores to a working installation of that release.

**Not promised.** That older images start or behave on data a newer release has written, `helm rollback` included (it runs no
migration back).

**Checks.** There: `scripts/backup-rehearsal.sh`. **Missing:** nothing for A beyond restoring a backup of the last release in the
`upgrade` job, which takes one and does not restore it.

## Where this goes further than the ADRs before

- **ADR 0033** says that a breaking change of the API is a `/public/v2`. This ADR says what breaking is, includes the webhook
  payloads and tokens, and asks for a check. The six months for v1 stay.
- **ADR 0026** protects a document against a stale copy after a rebuild. This ADR adds that documents of earlier 1.x stay readable and
  that the socket protocol stays for tabs of the previous minor.
- **ADR 0021** says how the number is computed. This ADR says what the major stands for: a change that breaks one of the promises
  above is a `!` and therefore 2.0.0, the security exception of area 1 excepted.

## Decision (proposed)

The recommendations: **1 A, 2 A, 3 B, 4 B, 5 A, 6 A**, with the promises and limits written under each. Accepted by the product
owner on 2026-12-29; the promises hold from 1.0.0 on.

## Consequences

- A change in 1.x that removes something takes two releases, and some of it waits for 2.0.
- Every change of the API, the database, the document, an internal contract, the socket or a setting has to be judged against this
  page; the missing checks are what makes that more than a rule in a document.
- Until the follow-up work is done, the promises rest on review.

## Follow-up work

Issues, all before 1.0.0 (#973): #1224 (1 and 2), #1225 (3 and 4), #1226 (5), #1227 (6), #1228 (7) and #1229 (8). Point 9, the guides, is done with
the acceptance (#1217), except for the two-release rule in `AGENTS.md`, which a person adds.

1. A test that upgrades a 1.0 installation to the latest version and compares the content.
2. Make the `upgrade` job start the last stable release after 1.0, and restore its backup once.
3. A check of `openapi.v1.json` against the last release that fails on a change that is not additive.
4. A contract of the webhook payloads, checked the same way.
5. Stored documents of each minor as test data.
6. A side-by-side test of the previous minor and the new build, with a tab of the old build.
7. Tests that unknown message types are ignored; a way to tell an old tab to reload, also when a part fails to load.
8. A test of the 1.0 values files and variables against the latest chart.
9. The guides: state the accepted promise in [api.md](../api.md), [webhooks.md](../webhooks.md) and
   [self-hosting.md](../self-hosting.md), with the two-release rule in `AGENTS.md`.
