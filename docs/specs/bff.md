# BFF spec (NestJS, TypeScript 6)

## Owner

Backend

## Responsibilities

UI-optimized aggregation of business-backend APIs, Redis caching for heavy UI queries, token exchange for WebSocket handshake. See ADR 0001, ADR 0002.

## Endpoints

Under `/api`, the prefix the gateway routes to the BFF. Backed by the business backend's Board API (`docs/specs/business-backend.md`); the BFF holds no state of its own.

| Request                                                                                               | Result                                                                                                                                                                                                                                                                                                                 |
| ----------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `POST /api/csp-report` (public)                                                                       | `204`: a Content-Security-Policy violation report (`application/csp-report` or `application/reports+json`; at most 8 KB, rate limited at the edge) is logged at warn, one line per request with the directive and the blocked URI, no query, no page URL; garbage and an oversized body are answered `204` and ignored |
| `GET /api/boards[?query=]`                                                                            | `200`, boards newest first                                                                                                                                                                                                                                                                                             |
| `GET /api/boards/:id`                                                                                 | `200` or `404`                                                                                                                                                                                                                                                                                                         |
| `POST /api/boards` `{ "name": "..." }`                                                                | `201` with the board                                                                                                                                                                                                                                                                                                   |
| `PATCH /api/boards/:id` `{ "name": "..." }`                                                           | `200` with the renamed board, or `404`                                                                                                                                                                                                                                                                                 |
| `POST /api/boards/:id/duplicate`                                                                      | `201` with the copy, or `404`                                                                                                                                                                                                                                                                                          |
| `GET` / `POST /api/boards/:id/invitations`, `GET` / `POST /api/rooms/:id/invitations`                 | `200` the active links; `201` a new link with its token (shown once). Body of `POST`: `{ "role": "Editor" or "Viewer", "expiresInHours": 1..720, "maxUses": 1..1000 }` (`maxUses` optional, #734)                                                                                                                      |
| `DELETE /api/boards/:id/invitations/:invitationId`, `DELETE /api/rooms/:id/invitations/:invitationId` | `204`, revokes a link                                                                                                                                                                                                                                                                                                  |
| `POST /api/invitations/:token/accept`                                                                 | `200` `{ kind, id, role }`: the person joins with the link's role; `404` for an unknown token (a token that cannot be one is answered without asking the backend), `410` for a link that expired, was revoked or is used up. The token is in the path and never in the log: the request line has the route pattern.    |
| `POST /api/boards/:id/open`                                                                           | `204`; the caller opened the board (#730), the backend keeps one entry per few minutes                                                                                                                                                                                                                                 |
| `PUT` / `DELETE /api/boards/:id/favorite`                                                             | `204`; star the board for the caller, or take the star away (#730)                                                                                                                                                                                                                                                     |
| `GET /api/boards/:id/voting`                                                                          | `200` the current dot voting as the caller sees it, or `204` when there is none (#732, [ADR 0029](../adr/0029-dot-voting-on-the-server.md))                                                                                                                                                                            |
| `POST /api/boards/:id/votings` `{ "name", "votesPerPerson", "named" }`                                | `201` the new voting; `400`, `403` (a viewer), `409` (one is open)                                                                                                                                                                                                                                                     |
| `POST /api/boards/:id/votings/:votingId/votes` `{ "elementId" }`                                      | `200` the voting with the caller's votes; `409` closed or no votes left                                                                                                                                                                                                                                                |
| `DELETE /api/boards/:id/votings/:votingId/votes/:elementId`                                           | `200` the voting, or `204` when the caller had no vote there                                                                                                                                                                                                                                                           |
| `POST /api/boards/:id/votings/:votingId/close`                                                        | `200` the closed voting with its result (an editor or owner)                                                                                                                                                                                                                                                           |
| `DELETE /api/boards/:id/votings`                                                                      | `204`; removes the closed votings (an editor or owner)                                                                                                                                                                                                                                                                 |
| `DELETE /api/boards/:id`                                                                              | `204` or `404`                                                                                                                                                                                                                                                                                                         |
| `PUT /api/boards/:id/room` `{ roomId }`                                                               | `200` with the board in or out of a room (`roomId: null`)                                                                                                                                                                                                                                                              |
| `PUT /api/boards/:id/files/:fileId`                                                                   | `204`; the body is an image, streamed to the backend (see Board files below)                                                                                                                                                                                                                                           |
| `GET /api/boards/:id/files/:fileId`                                                                   | `200` with the image, streamed from the backend, or `404`                                                                                                                                                                                                                                                              |
| `GET /api/rooms`, `POST /api/rooms`, `PATCH /api/rooms/:id`, `DELETE /api/rooms/:id`                  | rooms, see Rooms below                                                                                                                                                                                                                                                                                                 |

| `GET /api/templates` | `200`, the template catalog without scenes |
| `GET /api/templates/:id` | `200` with the template and its `scene` (the text of an `.excalidraw` file), or `404` |

A board is `{ id, name, createdAt, path }`: the backend's fields plus `path`, the frontend route that opens it (`/board/:id`).

Errors: an id that is not a UUID is a `404` without a call to the backend; a body without a string `name` is a `400`; a name the backend rejects (blank, over 120 characters) stays a `400` with the backend's message; an unknown board stays `404`; an unreachable or failing backend is a `502` (`The business backend is not reachable.`), while `/health` stays up.

**Board files** (#702): `src/boards/files.controller.ts` pipes the request body to the business backend and the answer back, so a file is never held in memory (`test/files.e2e-spec.ts` shows the backend receiving bytes while the client is still sending). `Content-Type` and `Content-Length` are required (`400`, `411`); a body that announces more than 64 MiB is a `413` without a call; the type, size and count limits are the backend's, whose `413`, `415` and `409` stay as they are. Of the backend's answer only the content type, length, cache and ETag headers and the `nosniff` and CSP headers are passed on.

**Board snapshots** (#846, ADR 0032): `GET/POST /api/boards/:id/snapshots`, `PATCH/DELETE /api/boards/:id/snapshots/:sid` and `GET /api/boards/:id/snapshots/:sid/document` (the ungzipped Yjs state, piped through, `private, no-store`) forward to the business backend with the caller's token; the backend decides by the board's role (viewers list and read, editors save and rename, owners delete) and takes the bytes from the stored document, so the BFF only passes `name` on. Ids that are no UUID are a `404`, a non-text `name` a `400`, a backend `503` (no object store) stays `503`. `POST /api/boards/:id/snapshots/:sid/restore` (owners, #847; answers `{ before }`, the "Before restore" version kept first or `null`; `410` for a version whose object is gone, `503` when the board could not be restored) and `POST /api/boards/:id/snapshots/:sid/copy` ("Open as new board": `201` with the new board and its `path`, like duplicate) forward the same way.

JSON bodies up to 6 MB are accepted (`src/http-limits.ts`), so a template's scene gets through; the backend limits the scene itself.

No caching, on purpose (#351): measured through the edge (Traefik, forwardAuth, BFF, business backend, Postgres) on the dev stack, sequential requests with a token, 60 each:

| Boards of the user | `GET /api/boards` p50 / p95 | response | `GET /api/templates` p50 / p95 | `.../membership/me` (floor) p50 / p95 |
| ------------------ | --------------------------- | -------- | ------------------------------ | ------------------------------------- |
| 1                  | 6.6 / 10.6 ms               | 0.2 kB   | 6.0 / 7.3 ms                   | 5.8 / 7.0 ms                          |
| 101                | 5.0 / 5.4 ms                | 16 kB    | 4.5 / 4.9 ms                   | 4.8 / 5.3 ms                          |
| 1001               | 7.4 / 8.2 ms                | 160 kB   | 4.1 / 4.4 ms                   | 4.8 / 5.2 ms                          |

Even with a thousand boards the list costs about 3 ms more than the cheapest authenticated call, which is the fixed price of the edge (forwardAuth plus two hops). A Valkey cache would save part of that 3 ms at the cost of invalidation on every create, rename, delete and membership change (and per-user keys): not worth it. The trigger to revisit: a measured list latency above roughly 100 ms, or a list that needs paging or search (which a cache would not fix either).

## Authentication

Every route needs a Keycloak access token (`Authorization: Bearer ...`; [identity.md](identity.md), [ADR 0014](../adr/0014-keycloak-identity-provider.md)) except `GET /health`, which container health checks call without one (`@Public()`). `src/auth/`:

- `TokenVerifier` (on `jose`) checks signature against the realm's keys, issuer (`OIDC_ISSUER_URL`), audience (`OIDC_AUDIENCE`, `elysion-bff`), expiry (30 s of clock tolerance) and a `sub`; only RS256 is accepted, so a token cannot pick `none` or a weaker algorithm. The keys come from `OIDC_JWKS_URI`, or `<issuer>/protocol/openid-connect/certs`; `jose` caches them and fetches again when a token names an unknown key (rotation). A failure to reach the realm is a server error, not "invalid token". It never calls the business backend.
- `AuthGuard` is global (`APP_GUARD`): no token or an invalid one is `401` with `WWW-Authenticate: Bearer`; on success `request.auth` holds the token and its claims.
- `GET /api/auth/verify` is what Traefik's forwardAuth middleware calls (#8; the open-source Traefik has no JWT middleware): `200` with `X-Auth-User-Id` (`sub`) and `X-Auth-User-Email` (when the token has one), or `401`. Cheap by design: a cached key and a signature check.
- `GET /api/auth/me` answers `{ id, email?, isAdministrator }` for the shell: `isAdministrator` is whether the token's `realm_access.roles` contains `OIDC_ADMIN_ROLE` (default `elysion-admin`; empty: never). It is a hint for the interface; the business backend checks the role on every admin call.
- The board routes forward the caller's own token to the business backend (`@AccessToken()`), which decides what the user may do; its `401`, `403` and `404` (no role on a board is a 404 there) are passed on.
- **Personal access tokens and integrations** ([ADR 0033](../adr/0033-public-api-tokens-and-webhooks.md), #851): a token that starts with `elp_` is accepted only on the routes of a `@PublicApi()` controller (everything under `/public/v1`) and is `401` everywhere else, without a call to the backend; a Keycloak token whose `realm_access.roles` has `elysion-integration` (a service account) is verified as usual and is `403` everywhere but there. On a public route the guard resolves the credential (a personal access token, an integration's or a person's Keycloak token) with `CredentialResolver`: `GET /me/credential` of the business backend with the token, which answers the user, `kind` (`person` or `integration`), the token's id and the scopes, or `401` for an unknown, expired or revoked token. The answer (and a `401`) is remembered for **30 seconds** per token, keyed by the token's SHA-256 (at most 10 000 entries), so a revoke takes effect within that time; a deactivated owner (`403 account-deactivated`) and an unreachable backend are not remembered. A route with `@RequireScope('boards:read')` answers `403` to a credential without the scope. `request.auth.credential` holds the answer, and the log lines carry `tokenId` (never the token).

In tests the verifier is replaced by one that trusts a locally generated key pair (`test/test-auth.ts`: `signToken`, `bearer`, `testVerifier`); everything else about the check is the production code.

## Role of the caller

`GET /api/boards/:id/membership/me` → `{ boardId, role }` with `role` `owner`, `editor` or `viewer` (`BoardsController.membership`, from the backend's `membership/me`, lower-cased like the WS token's role); `404` without a role, like every board route. The shell uses it to decide what to show (Share for owners, a read-only canvas for viewers); it is a hint for the interface, the backend and the realtime service enforce the rules.

## Board members

`/api/boards/:id/members` (`GET`, `POST { email, role }` or `POST { userId, role }` (the id `GET /api/users` returned), `PATCH :userId { role }`, `DELETE :userId`; `MembersController`) passes on to the business backend's member API with the caller's own token ([business-backend.md](business-backend.md), "Board members"). The BFF only checks the shape: ids that are not UUIDs are `404` and a body without a string `role` and without an `email` or a `userId` (a UUID), or with either of the wrong type, is `400`, both without a call to the backend. `GET /api/users?query=` (`UsersController`, #663) passes the people search on (up to 10 people with `id`, `displayName`, `email`; `400` from the backend for a query under 2 or over 100 characters; a `query` given twice counts as none). The backend's answers come back with its message: `403` (a lower role), `404` (a board the caller cannot see, an unknown email, not a member), `409` (already a member, the creator, the last owner), `400` (a bad role).

## Rooms

Rooms group boards ([ADR 0019](../adr/0019-grouping-boards.md), [business-backend.md](business-backend.md), "Rooms"). `RoomsController` serves `GET /api/rooms` (`[{ id, name, createdAt, role }]`, `role` being the caller's role in the room), `POST /api/rooms { name }` (`201`), `PATCH /api/rooms/:id { name }` and `DELETE /api/rooms/:id` (`204`; the boards of the room stay and leave it); `BoardsController.move` serves `PUT /api/boards/:id/room { roomId | null }`; `RoomMembersController` serves `/api/rooms/:id/members` like the board members; `GroupsController` serves `GET /api/groups?query=` and `GET /api/me/groups`, `RoomGroupsController` `GET`, `PUT /:groupId { role }` and `DELETE /:groupId` on `/api/rooms/:id/groups` (ADR 0027: the groups that have a role in a room; `404` for an unknown group, `400` from the backend for a query under two characters). Every board the API returns has `roomId` (`null` outside a room). All of it is passed on with the caller's own token and the backend decides: `404` for a room the caller has no role in (also the answer for a room id that does not exist), `403` for a role that is too low, `400` with the backend's message for a refused name, `409` for the member list's rules, `502` when the backend cannot be reached. The BFF only checks the shape, without a call to the backend: ids that are not UUIDs are `404` (in the route and as `roomId` in the body), a body without a string `name` is `400`, a `roomId` that is neither a string nor `null` is `400`.

## WS tokens

`POST /api/realtime/token` (`src/realtime/`, body `{ "boardId": "<uuid>" }`, answer `{ token, expiresAt }`, [identity.md](identity.md)) mints the board-scoped credential for the realtime service: the caller's role on the board is looked up with their own token (`BusinessBackendClient.getMyRole`, the backend's `membership/me`), no role is `403`, a missing `boardId` is `400`, a backend failure `502`. `WsTokenService` signs HS256 with `WS_TOKEN_SECRET` for `WS_TOKEN_TTL_SECONDS` (60); claims are `sub`, `boardId`, `role`, `iss: elysion-bff`, `aud: elysion-realtime`, `iat`, `exp`, typed by `@elysion/shared-types`. Renewal is the client's business: it asks again on every (re)connect (#312).

## Logging

[ADR 0025](../adr/0025-structured-logging-and-log-viewer.md). `nestjs-pino` with the options of `packages/node-logging` (`@elysion/node-logging`, shared with the realtime service so that both write the same line); `src/logging/logging.module.ts`.

- **Format.** One JSON object per line on stdout (`LOG_FORMAT=json`, the default whenever stdout is not a terminal); readable text through `pino-pretty` in a terminal (`LOG_FORMAT=text`). `LOG_LEVEL` is `trace`, `debug`, `info` (default), `warn`, `error` or `fatal`; both are validated at start like the rest of the configuration.
- **Fields** (the same in the realtime service and the business backend): `timestamp` (ISO 8601, UTC), `level`, `service` (`elysion-bff`), `requestId`, `message`, `userId` (the token's `sub` and nothing else about the person; set by `AuthGuard` once the token is verified, so the final line of the request has it too), `err` (`type`, `message`, `stack`) on an exception, and `context` (the Nest class that logged). The one line per finished request adds `http`: `method`, `route` (the Express route pattern, `/api/boards/:id`; `unmatched` for a URL no route matches), `status`, `durationMs`. `/health` and `/metrics` log that line at `debug`.
- **Request id.** The header is `X-Request-Id`. `genReqId` and `requestIdMiddleware` take the value of the request when it matches `^[A-Za-z0-9._-]{8,64}$` and create a UUID otherwise; it is echoed in the response (and exposed to browsers by the edge's CORS middleware), is on every line of the request, and is the _current request id_ of an `AsyncLocalStorage`, which `BusinessBackendClient` sends on every call to the business backend. A value that does not match is replaced and never logged.
- **Rejected tokens.** `AuthGuard` logs `Access token rejected` at `warn` with `reason` (`expired`, `not_yet_valid`, `wrong_issuer`, `wrong_audience`, `wrong_algorithm`, `invalid_signature`, `malformed`, `missing_claim`, `invalid`), never the token or the library's message.
- **Never logged:** `Authorization`, `Cookie`, `Set-Cookie`, query strings (`/yjs?token=...` is not a BFF route, but the rule is the same everywhere: the line has the route, not the URL), and secrets. The request line carries no headers at all; `redact` covers `authorization`, `cookie`, `token`, `access_token`, `password` and `secret` up to three levels deep for the day somebody logs an object. `test/logging.e2e-spec.ts` sends marker strings in each place and asserts that none reaches the output.
- **Start-up lines** of Nest (module initialisation, mapped routes) come through the same logger at `info`.
- **Traces** (#891). `src/tracing.ts`, the first import of `main.ts`, calls `startTracing` of `@elysion/node-logging/tracing`: OpenTelemetry spans for every request in (`node:http`; named and labelled by the route pattern, `GET /api/boards/:id`) and every call out (`fetch`, so every call to the business backend), the W3C trace context (`traceparent`) of the caller taken over and passed on, so that one request is one trace from Traefik to the business backend. Every span has the attribute `requestId`, the id of the log lines, so the same filter finds both. Exported over OTLP/HTTP (protobuf) to `OTEL_EXPORTER_OTLP_TRACES_ENDPOINT`, or to `OTEL_EXPORTER_OTLP_ENDPOINT` with `/v1/traces` (headers: `OTEL_EXPORTER_OTLP_TRACES_HEADERS` or `OTEL_EXPORTER_OTLP_HEADERS`), from the environment or `apps/bff/.env`. **Off by default:** without an endpoint nothing is registered, nothing is exported and nothing is logged. A viewer that is down loses spans (a bounded queue, a batch per second), never a request; a value that is no http(s) URL stops the start with a message. `/health` and `/metrics` get no span. **Not in a span**, by the rules above: the URL, its path and query (`url.full`, `url.path`, `url.query`), header values (`user_agent.original`, no captured headers) and the client's address; the span name and `http.route` say what was called.

## Configuration

Read once at startup by `src/config/` (`@nestjs/config`, validated by `validateEnv`) and used through the typed `AppConfigService` (`config.get('PORT')` is a number); nothing else reads `process.env`. A missing or malformed variable stops the process before it listens, with a message that names every problem. For local runs copy `apps/bff/.env.example` to `apps/bff/.env`; the compose file sets what the container needs.

| Variable                           | Default                                | Meaning                                                                                          |
| ---------------------------------- | -------------------------------------- | ------------------------------------------------------------------------------------------------ |
| `PORT`                             | `3000`                                 | port of the BFF                                                                                  |
| `BUSINESS_BACKEND_URL`             | `http://localhost:5174`                | the business backend, whose dev port is set in `.vscode/launch.json`                             |
| `OIDC_ISSUER_URL`                  | `http://localhost:8081/realms/elysion` | the `iss` the access tokens carry ([identity.md](identity.md))                                   |
| `OIDC_AUDIENCE`                    | `elysion-bff`                          | the audience an access token must contain                                                        |
| `OIDC_JWKS_URI`                    | none (derived from the issuer)         | where to fetch Keycloak's keys when that is not the issuer's address (inside compose)            |
| `WS_TOKEN_SECRET`                  | **none, required**                     | HS256 secret of the WS token, at least 32 characters, the same as in the realtime service        |
| `WS_TOKEN_TTL_SECONDS`             | `60`                                   | lifetime of a WS token                                                                           |
| `PUBLIC_API_RATE_LIMIT_PER_MINUTE` | `600`                                  | requests a minute per credential on the public API (ADR 0033), per BFF instance                  |
| `LOG_LEVEL`                        | `info`                                 | `trace`, `debug`, `info`, `warn`, `error` or `fatal` (see "Logging")                             |
| `LOG_FORMAT`                       | none: text in a terminal, else `json`  | `json` or `text`                                                                                 |
| `OTEL_EXPORTER_OTLP_LOGS_ENDPOINT` | none (off)                             | also send every log line to this OTLP/HTTP logs endpoint, the dev stack's viewer (see "Logging") |
| `OTEL_EXPORTER_OTLP_LOGS_HEADERS`  | none                                   | headers for those requests, `name=value,name2=value2`                                            |

`OIDC_*` are used by the token verifier, `WS_TOKEN_*` by `WsTokenService`.

## Open questions

- REST vs GraphQL for BFF-to-frontend contract.

## Audit log (#669)

`GET /api/admin/audit` (filters `subject`, `actor` as ids, `from`, `to` as dates, `page`, `pageSize`; each checked here, a bad value is a 400) and `GET /api/boards/:id/history` and `GET /api/rooms/:id/history` (the last 20 entries, for owners) are explicit handlers with fixed backend paths, like the rest of the administration. The backend decides who may read: see [business-backend.md](business-backend.md), "Audit log".

## Administration (ADR 0027, #656)

`AdminController` (`src/admin/`) has one handler for each call of the business backend's `/admin` ([business-backend.md](business-backend.md), "Administration"): `GET stats`, `users`, `users/:id`, `groups`, `groups/:id/members`, `groups/:id/pending` (the people the Graph sync found who have not signed in yet, #667), `graph` (the state of that sync), `rooms`, `POST groups`, `POST users/:id/deactivate`, `POST users/:id/reactivate`, `POST boards/transfer` (#668: `{ fromUserId, toUserId }`, both UUIDs, else `400` without a backend call), `PATCH` and `DELETE groups/:id`, `PUT` and `DELETE groups/:id/members/:userId`, all under `/api/admin`. Each is passed on with the caller's own token and `BusinessBackendClient` builds the backend address from a fixed path, ids that passed the UUID check (a non-UUID is `404` without a call, and the id is encoded anyway) and a query made by `URLSearchParams` from three values only: `query` (one text, at most 100 characters), `page` and `pageSize` (whole numbers); anything else in the query is dropped, a repeated or malformed value is `400`. No method, path or address is ever taken from the request (CodeQL's `js/request-forgery`). A group change takes only `name` (text) and `externalId` (text or `null`). The BFF holds no rule of its own: the backend checks the administrator role on every call and its status and body come back as they are (`201` for a made group, `204` for member changes and deletes, `403` for a caller without the role, `404`, `409`, `400`).

A `403` of the business backend that carries the problem `code` `account-deactivated` (the person was deactivated, #668) comes back as a `403` whose body has `code: "account-deactivated"` (`ACCOUNT_DEACTIVATED` in `business-backend.client.ts`), so that the shell can tell it from any other `403` and show its page; every other `403` stays an empty `ForbiddenException`. `POST /api/realtime/token` gets the same `403` for such a person, because it asks the backend for the caller's role as the caller.

## Public API

[ADR 0033](../adr/0033-public-api-tokens-and-webhooks.md), [api.md](../api.md), the [reference](../api/reference.md). Routes under
`/public/v1` on a Traefik router of their own (`public-api`: no CORS, no `forwardAuth`, a rate limit per client address, 1 MiB bodies;
[gateway.md](gateway.md)). Their controllers (`src/public-api/`) say `@PublicApi()` and each route `@PublicRoute({ scope, ... })`,
which sets the scope the guard checks (`@RequireScope`, see "Authentication") and the route's OpenAPI description; the guard accepts
personal access tokens and integration tokens there only.

- **Routes** (`PublicMeController`, `PublicBoardsController`, `PublicBoardMembersController`, `PublicRoomsController`,
  `PublicRoomMembersController`, `PublicSnapshotsController`, and the webhooks of "Webhooks" below): `GET /me` (no scope); boards `GET`, `POST /boards`, `GET`, `PATCH`,
  `DELETE /boards/:id`, `POST /boards/:id/duplicate`, `GET /boards/:id/elements`, `GET /boards/:id/files/:fileId`; rooms `GET /rooms`,
  `GET /rooms/:id`; members `GET`, `POST /boards/:id/members`, `PATCH`, `DELETE /boards/:id/members/:userId`, the same under
  `/rooms/:id/members`; snapshots `GET`, `POST /boards/:id/snapshots`, `GET /boards/:id/snapshots/:snapshotId`,
  `POST /boards/:id/snapshots/:snapshotId/restore` (#962: the backend's restore of the History panel, owners only, with the 35-second
  wait of an element write). Scopes: `boards:read` to read, `boards:write` for boards, `members:write` for members, `snapshots:write`
  to save and restore a version. Snapshot rename, delete and copy are not in v1 (browser only).
- **Authorization is the backend's.** Every route passes the caller's token on to the business backend, which decides as for the
  browser; the BFF only checks the shape (a non-UUID id is `404`, a body of the wrong type `400`, both without a call). **Invariant:**
  every public route calls the backend with the token, so a revoke the guard's 30-second cache has not seen yet is refused by the
  backend's own lookup on that call (`test/public-api-v1.e2e-spec.ts`, "every route"). A new public route must keep it.
- **Shapes.** A board is `{ id, name, createdAt, roomId }` (not the caller's favorite or last opened), a room `{ id, name, createdAt,
  role }`, a member `{ userId, displayName, email, role }`, a version the backend's fields. `GET /rooms/:id` and
  `GET /boards/:id/snapshots/:snapshotId` find the item in the caller's list (a missing one is `404`).
- **Elements** (`scene.ts`): `GET /boards/:id/elements` reads the stored Yjs state from the backend (`GET /boards/{id}/document`,
  `204` for a board never saved: an empty scene) and decodes it with `yjs`: the live elements of the `elements` map in Excalidraw's
  order (the fractional `index`, compared as plain text), and for each `fileId` of a live element a link
  `/public/v1/boards/:id/files/:fileId` with the `mimeType` and `created` of the `files` map, never the bytes. The answer is an
  Excalidraw scene (`type: "excalidraw"`, `version: 2`, `source: "elysion"`, `appState: {}`). A version (`GET .../snapshots/:id`)
  is decoded the same way from the backend's snapshot document route and answered with its fields and `scene`. A file id that is
  not `[A-Za-z0-9_-]{1,128}` is `404` without a call.
- **Rename** (`PATCH /boards/:id`): `ETag` is the first 27 characters of the base64url SHA-256 of `[id, name, roomId]`, answered by
  `GET`, `POST`, `PATCH` and duplicate. `If-Match` is required (`428` without), `*` or a list that names the current `ETag`; the BFF
  reads the board, compares, then renames (`412` for an old one). The check and the rename are two backend calls, not one transaction.
- **Pagination** (`pagination.ts`): `?limit=` (1 to 200, default 50) and `?cursor=`. The backend answers the whole list; the BFF
  orders it by a unique key (boards, rooms and versions newest first by `createdAt`, then id; members by user id) and the cursor is
  the base64url JSON of the last item's key, so the next page starts after it. A bad `limit` or a cursor that is not one is `400`.
- **Errors** (`problem-details.ts`): `ProblemDetailsFilter` is a global filter that answers every exception of a request under
  `/public/` as `application/problem+json` `{ type: "about:blank", title, status, detail?, code? }` (the guard's `401` and `403`,
  `404` for an unknown path, the backend's errors with their message), and hands every other request to Nest's own filter. A
  malformed body (`400`) and one over 1 MiB (`413`) come from the public JSON parser (`applyHttpLimits`: `/public/` bodies are read
  by their own parser, `application/json` and `+json`, at most 1 MiB) and are answered the same way by `publicBodyErrors`.
- **Rate limit** (`rate-limit.ts`): `PublicApiRateLimitGuard` (part of `@PublicApi()`, after the global guard) counts the requests
  of each credential in a fixed window of a minute (`PublicRateLimiter`, in memory, at most 50 000 credentials): the key is the
  token's id for a personal access token, the user's id for a Keycloak token. `PUBLIC_API_RATE_LIMIT_PER_MINUTE` (600) requests;
  every answer has `RateLimit-Limit`, `RateLimit-Remaining`, `RateLimit-Reset` (seconds) and `RateLimit-Policy` (`600;w=60`), one
  over the limit is `429` with `Retry-After`. Per BFF instance: with several replicas a token gets up to that many times the limit.
- **Logs and metrics:** the guard binds `tokenId` (never the token) to the request's log lines next to `userId` and `requestId`; the
  request metrics carry the route pattern and status (`/public/v1/boards/:id`) like every route.
- **The OpenAPI document** (`openapi.ts`): `@nestjs/swagger` builds it from the public controllers only (a module with stand-ins,
  in preview mode: nothing runs), as OpenAPI 3.1 (`nullable` becomes `type: [..., "null"]`). `pnpm --filter @elysion/bff openapi`
  writes it to `docs/api/openapi.v1.json`; `openapi.spec.ts` (part of `pnpm test`, so CI) makes it again and fails when it differs,
  and checks that every route has a scope, examples, problem details for its errors and the rate limit headers. The e2e tests check
  every answer against it (`test/openapi-contract.ts`, Ajv with JSON Schema 2020-12). The documentation site renders it
  ([reference](../api/reference.md)).
- **`/api/access-tokens`** (`AccessTokensController`, a browser route): `GET` (the caller's tokens), `POST { name, scopes, expiresInDays }`
  (`201` with the secret, once; a body of the wrong shape is `400` without a call, the rules are the backend's) and `DELETE :id` (`204`; a
  non-UUID is `404` without a call). `GET /api/admin/access-tokens?query=&page=&pageSize=` and `DELETE /api/admin/access-tokens/:id` pass
  the administration's list and revoke on; `GET /api/admin/users` takes `kind=person|integration` (anything else `400`).

## Webhooks

[ADR 0033](../adr/0033-public-api-tokens-and-webhooks.md), [webhooks.md](../webhooks.md) (#853). The BFF only passes the management of
webhooks on; the business backend keeps them and delivers the events.

- **The shell** (`src/boards/webhooks.controller.ts`): `BoardWebhooksController` at `/api/boards/:id/webhooks` and
  `AdminWebhooksController` at `/api/admin/webhooks`: `GET` and `POST` (`{ url, events }`, `201` with the `secret`, once), `GET`,
  `PATCH` (`{ url?, events?, enabled? }`) and `DELETE :webhookId`, `POST :webhookId/test` (`202`, the delivery),
  `GET :webhookId/deliveries` (the last 50, newest first) and `POST :webhookId/deliveries/:deliveryId/redeliver` (`202`). A body of
  the wrong shape (`webhookInput`, `webhookPatch` in `request-parsing.ts`) is `400` and an id that is no UUID `404`, both without a
  call; who may (owners of the board, administrators) and the URL rules are the backend's.
- **The public API** (`PublicBoardWebhooksController` at `/public/v1/boards/:id/webhooks`, `PublicInstanceWebhooksController` at
  `/public/v1/webhooks`): the same routes with the scope `webhooks:write`, lists paged by cursor (webhooks oldest first, deliveries
  newest first, then id), `Location` on a creation, errors as problem details. The instance-wide routes need the administrator's
  role, which a personal access token never has: an administrator calls them with their own Keycloak token.
