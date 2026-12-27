# Business backend spec (.NET 10)

## Owner

Backend

## Responsibilities

Domain logic, persistence (PostgreSQL), templates, export service (PNG/PDF). Internal-only, exposed via gateway/BFF. See ADR 0003.

## Services (draft)

- Auth service (JWT/OIDC validation; tokens are issued by Keycloak, ADR 0014)
- Board service (CRUD)
- Template service
- Export service

## Board API

The board endpoints (`/boards`, minimal APIs in `Endpoints/BoardEndpoints.cs`) are the Board service. It returns and accepts DTOs (`Contracts/BoardContracts.cs`); the `Board` entity is never exposed. Reached through the BFF only.

| Request                                      | Result                                                                        |
| -------------------------------------------- | ----------------------------------------------------------------------------- |
| `POST /boards` `{ "name": "..." }`           | `201` with a `Location` header and the board                                  |
| `GET /boards`                                | `200`, all boards, newest first                                               |
| `GET /boards/{id}`                           | `200` or `404`                                                                |
| `PATCH /boards/{id}` `{ "name": "..." }`     | `200` with the renamed board, or `404`; `412` see "Expected state"            |
| `POST /boards/{id}/duplicate`                | `201` with the copy and a `Location` header, or `404`                         |
| `DELETE /boards/{id}`                        | `204` or `404`                                                                |
| `POST /boards/sample` `{ "language": "de" }` | `201` with the sample board the first time, else `204` (see "First run")      |
| `DELETE /boards/{id}/starter-template`       | `200` `{ templateId }` once, then `204`; needs write access (see "First run") |

A board is `{ id, name, createdAt, roomId }` (`roomId` is the room it is in, or `null`; see "Rooms"). The name is trimmed and must be 1 to 120 characters; otherwise the answer is `400` with problem details (`errors.name`). A route id that is not a GUID is a `404`. `createdAt` is cut to microseconds, which is what Postgres keeps, so a create and every later read show the same value.

Board access is governed by roles, see "Board authorization" below: the list holds only the boards the caller owns, is a member of, or can reach through a room, and every other board endpoint needs a role on the board.

**Expected state** (#1084). The rename takes an optional `expected: { "name": "...", "roomId": null }`, the board as the caller read it (the BFF sends it for `If-Match` of the public API). The board is then renamed only while it still has that name (compared exactly) and room: one conditional update and the `board.renamed` event in one transaction. Otherwise nothing changes, no event is raised and the answer is `412`; a board that is gone is `404`. Of two renames at the same time with the same expected state and different names, one wins. Without `expected` the board is renamed whatever it is called now.

**Duplicate** creates a board named "&lt;name&gt; (copy)" (the name is cut short, to 120 characters, when the suffix would not fit) and copies the source's stored document byte for byte as a fresh document (version 1), so the two boards are independent from then on. The copy is what was last saved: changes still inside a room's save window (a few seconds) are not in it yet. A board without content gets a copy without a document.

## Template API

Templates (`Template`: `Id`, `Name`, `Description`, `Scene`, `IsBuiltIn`, `CreatedAt`) are starting points for boards. `Scene` is the text of an `.excalidraw` file. Minimal APIs in `Endpoints/TemplateEndpoints.cs`, any signed-in user may read:

| Request               | Result                                                                  |
| --------------------- | ----------------------------------------------------------------------- |
| `GET /templates`      | `200`, built-in templates first, then by name; each without its `scene` |
| `GET /templates/{id}` | `200` with the template including `scene`, or `404` (a non-GUID id too) |

The built-in templates (Retrospective, Kanban, Brainstorming, and Welcome to Elysion, the content of the sample board: "First run") are seeded by the `AddTemplates` migration from the embedded `Templates/*.excalidraw` files (made of the canvas's sticky notes), with fixed ids, so every database has the same ones. The notes in the scenes carry the canvas's note look (the color as the background, a darker border; see "Sticky notes" in the frontend spec); `UpdateBuiltInTemplateColors` brought them to it. Changing a built-in scene means a new migration (`dotnet ef migrations add ...` updates the seed through `HasData`).

## Authentication

Every endpoint requires a Keycloak access token (`Authorization: Bearer ...`, [identity.md](identity.md), [ADR 0014](../adr/0014-keycloak-identity-provider.md)): JWT bearer authentication runs before authorization, and the fallback policy demands an authenticated user for anything that does not say `AllowAnonymous`. A request without a valid token is `401` with `WWW-Authenticate: Bearer`. The service validates tokens and never issues them.

- **Validation is explicit and always on**, also in Development: signature (`RequireSignedTokens`, an `alg: none` token is refused), issuer (`OIDC_ISSUER_URL`), audience (`OIDC_AUDIENCE`, `elysion-bff`), expiry (30 seconds of clock skew).
- **Configuration** is bound to `OidcOptions` under the names of the other services: `OIDC_ISSUER_URL` and `OIDC_AUDIENCE` (required: the service does not start without them; development values are in `appsettings.Development.json`, the compose file sets them for the container) and the optional `OIDC_JWKS_URI`.
- **Signing keys** come from the realm, never from configuration. By default through the issuer's discovery document. Inside the compose network the issuer in the tokens is `http://localhost:8081/...`, which the container cannot reach, so `OIDC_JWKS_URI` points at `http://keycloak:8080/.../certs` and `JwksConfigurationManager` takes the keys from there (cached for an hour, fetched again when a token names an unknown key, at most every 30 seconds).
- **Anonymous endpoints:** `/health` (liveness), `/health/ready` (readiness: `503` while Postgres or the object store cannot be reached, [operations](../operations.md#health-and-readiness)) and the OpenAPI document in Development. Nothing else is open.
- **The internal document API** `/internal/boards/{boardId}/document` takes **only the realtime service's own token** ([ADR 0017](../adr/0017-internal-api-authentication.md)): a JWT signed by the realtime service with the secret both services share (`INTERNAL_API_SECRET`, at least 32 characters, required: the service does not start without it, and never the value of `WS_TOKEN_SECRET`), HS256 only, issuer `elysion-realtime`, audience `elysion-backend-internal`, valid for a minute (5 seconds of clock skew). A second authentication scheme (`Internal`) validates it and the policy `InternalService` requires that scheme, so a user's Keycloak token does not open `/internal` and the service's token opens nothing else (every other endpoint validates Keycloak tokens only). The service is no user: its requests are not provisioned. `/internal` is also not routed at the edge; the token is the second lock. The values of the claims are in `@elysion/shared-types` (`internal-token.ts`) and `InternalApiOptions`: change them in both places.
- **Personal access tokens** ([ADR 0033](../adr/0033-public-api-tokens-and-webhooks.md), #851): the default scheme is a policy scheme (`Elysion`) that forwards a bearer token starting with `elp_` to the scheme `AccessToken` (`AccessTokenAuthenticationHandler`) and everything else to the Keycloak scheme. `AccessToken` refuses a token of the wrong shape without a query, hashes it (SHA-256), looks it up (`IAccessTokenRepository.FindGrantByHashAsync`, cached in memory for 30 seconds; a revoke removes this instance's entry at once) and refuses an unknown, revoked or expired one with `401` (logged with `reason` and `scheme: AccessToken`). A usable one makes its **owner** the principal (`sub` is the owner's subject) with the claims `elysion_token_id` and `scope`; the provisioning step finds the owner and changes nothing about them (no name, email or group sync), and refuses a deactivated owner with `403 account-deactivated` on every request, so deactivation stops the tokens at once. `LastUsedAt` is written at most once a minute per token and instance. A token has no realm roles: it never opens `/admin`. Log lines of its requests carry `tokenId`.
- **Integrations** (#851): a Keycloak token whose `realm_access.roles` has `elysion-integration` (`CallerCredential.IntegrationRole`; a service account with the client-credentials grant) is provisioned as an **integration**: `User.IsIntegration`, no email, the display name is `azp` (the client id), and no group sync. It is otherwise a user like any other: it has the roles it was given on boards and rooms, and `GET /users` marks it (`isIntegration`). The BFF refuses its token outside `/public/v1`.
- **The caller's credential** is on `ICurrentUser`: `IsIntegration`, `AccessTokenId` (null for a Keycloak token) and `Scopes` (`CallerCredential.ScopesOf`: a token's own, an integration's known values of the `scope` claim, every scope for a person's Keycloak token). `GET /me/credential` answers them (`{ userId, displayName, kind, tokenId, scopes }`) for the BFF's guard of the public API.
- **The audience** is not in Keycloak's default access tokens. The realm file gives `elysion-frontend` an audience mapper for `elysion-bff`; a realm imported before that change needs `DROP DATABASE keycloak` and a restart of Keycloak to pick it up.
- **Tests** use real JWTs signed with a key made for the run (`ApiFactory.CreateToken`, `CreateAuthenticatedClient`); the application validates them as it would Keycloak's, only the source of the key is replaced.

Manual check against a running backend (`pnpm dev:infra`, then from `apps/business-backend`: `ASPNETCORE_ENVIRONMENT=Development dotnet run --project src/Elysion.BusinessBackend.Api --no-launch-profile --urls http://localhost:5174`):

```sh
TOKEN=$(curl -s http://localhost:8081/realms/elysion/protocol/openid-connect/token \
  -d grant_type=password -d client_id=elysion-frontend -d username=dev -d password=dev | jq -r .access_token)
curl -s -o /dev/null -w '%{http_code}\n' http://localhost:5174/health                              # 200
curl -s -o /dev/null -w '%{http_code}\n' http://localhost:5174/boards                              # 401
curl -s -o /dev/null -w '%{http_code}\n' -H "Authorization: Bearer $TOKEN" http://localhost:5174/boards   # 200
```

## Logging

[ADR 0025](../adr/0025-structured-logging-and-log-viewer.md). Serilog replaces the framework's logger (`Logging/`, `builder.AddElysionLogging()` and `app.UseElysionRequestId()` in `Program.cs`).

- **Format.** One JSON object per line on stdout (`LOG_FORMAT=json`, the default whenever stdout is not a terminal); readable text in a terminal (`LOG_FORMAT=text`). `LOG_LEVEL` is `trace`, `debug`, `info` (default), `warn`, `error` or `fatal`.
- **Fields** (the same in the BFF and the realtime service): `timestamp` (ISO 8601, UTC), `level`, `service` (`elysion-business-backend`), `requestId`, `message`, `userId` (the token's `sub` and nothing else about the person), `err` (`type`, `message`, `stack`) on an exception, and `context` (the category, the same name `nestjs-pino` uses). Other properties of an event follow with camel-case names (`reason`, `scheme`). The one line per finished request adds `http`: `method`, `route` (the route pattern, `/boards/{id}`, never the URL), `status`, `durationMs`; health checks log it at `debug`.
- **Request id.** `RequestIdMiddleware` takes the `X-Request-Id` of the request when it matches `^[A-Za-z0-9._-]{8,64}$` (the BFF sends one) and creates a UUID otherwise; it is echoed in the response and is on every line of the request. A value that does not match is replaced and never logged. The property is `requestId`, not `RequestId`: ASP.NET Core's hosting scope uses that name for its own trace id, which the formatter leaves out.
- **Rejected tokens.** A refused bearer token logs one warning with `reason` (`expired`, `not_yet_valid`, `wrong_issuer`, `wrong_audience`, `wrong_algorithm`, `invalid_signature`, `malformed`, `invalid`) and `scheme`: `Bearer` for a Keycloak token, `Internal` for the realtime service's token on `/internal` (ADR 0017). A request to the internal API without any token logs "No bearer token". The token and the exception's message are never logged.
- **Never logged:** `Authorization`, `Cookie`, query strings (the request line has the route, not the URL), and any configured secret. `LoggingTests` sends marker strings in each and asserts that none reaches the output.
- **The framework's own request lines** (`Microsoft.AspNetCore`, EF Core commands, `HttpClient`) are limited to warnings; the HTTPS-redirect middleware's "no HTTPS port" warning is limited to errors, because the service speaks plain HTTP behind the edge.
- **Traces** (#891, `Logging/Tracing.cs`, `builder.AddElysionTracing()`): `OpenTelemetry.Extensions.Hosting` with the ASP.NET Core, `HttpClient` and Npgsql instrumentation (`Npgsql.OpenTelemetry`: a span per database command EF Core sends, with its SQL text and its parameters as placeholders, never their values), exported over OTLP/HTTP (protobuf) to `OTEL_EXPORTER_OTLP_TRACES_ENDPOINT`, or to `OTEL_EXPORTER_OTLP_ENDPOINT` with `/v1/traces` (headers: `OTEL_EXPORTER_OTLP_TRACES_HEADERS` or `OTEL_EXPORTER_OTLP_HEADERS`). **Off by default:** without an endpoint nothing is registered (`TracingTests`); a value that is no http(s) URL stops the start. The request's span takes over the BFF's trace context (`traceparent`), so a request is one trace from Traefik through the BFF to the database. `RequestIdMiddleware` puts `requestId` on the request's span and `ElysionSpanProcessor` gives it to every span below it; the processor also removes the URL, its path and query, header values and the client's address from every span before it is exported (`Tracing.RedactedAttributes`). Health checks and metrics get no span.

## Users are created from the token (just-in-time)

`UserProvisioningMiddleware` runs after authentication and before authorization, **once per authenticated request**, and puts the caller's local `User` into the scoped `ICurrentUser` (`Id`, `Subject`, `DisplayName`, `Email`). Handlers and policies (#117) take `ICurrentUser`; they do not read claims. Unauthenticated requests and anonymous endpoints (`/health`, the internal document API) are skipped: they never need a user and never write to the database. A valid token without a usable `sub` is `401`.

`UserProvisioningService` does the work, with this claim mapping (Keycloak access token):

| Claim                                                       | Becomes                                                                |
| ----------------------------------------------------------- | ---------------------------------------------------------------------- |
| `sub` (required)                                            | `User.Subject`, the key to the identity provider                       |
| `email` (optional)                                          | `User.Email`                                                           |
| `preferred_username`, else `name`, else `email`, else `sub` | `User.DisplayName`: never blank, whichever optional claims are missing |

A new `sub` inserts a row; a known `sub` is updated only when the email or display name changed (an unchanged token writes nothing). Names and emails longer than the model keeps are cut; a `sub` longer than 255 characters is refused (`401`) instead of being stored cut. **Two first requests of the same person** race on the unique index of `Subject`: `IUserRepository.GetOrAddAsync` inserts, and when the insert fails because the subject exists now it returns the winner's row; there is no check-then-insert. Any other failed insert is not swallowed.

**Groups from the token** (ADR 0027, #647): the claim named by `OIDC_GROUPS_CLAIM` (default `groups`; set to an empty value it switches the sync off, and then no token changes a group membership) is read with the rest of the claims. Each value is trimmed; empty values, values over 255 characters (left out, never cut: a cut id would be another group's) and everything after the first 500 (sorted) are ignored. For the values a **linked** group (`Group.Source = IdentityProvider`, `ExternalId` = the value, unique) is found or created, named after its id until an administrator renames it; the person's memberships in linked groups become exactly that set (a token without the claim, with the setting on, means no linked groups). Memberships in **local** groups are never touched. The comparison runs once per person and claim: a hash of the sorted values is remembered per person for an hour (`IMemoryCache`), and a request whose claim has that hash does not call the database for it, so the ordinary request is unchanged. **A membership is therefore as fresh as the person's token, which is as fresh as their last sign-in at the identity provider** (ADR 0027, "Lifecycle"), and a change made in the database by hand is noticed after the hour at the latest or when the instance restarts. Two first requests that create the same group race on the unique index of `ExternalId`; the loser looks again once and uses the winner's row.

## Board authorization

Resource-based authorization over `BoardMembership` (`Authorization/`). Three named policies, declared by the endpoints with `RequireAuthorization`:

| Policy            | Needs                 | Endpoints                                                                           |
| ----------------- | --------------------- | ----------------------------------------------------------------------------------- |
| `BoardRead`       | Viewer, Editor, Owner | `GET /boards/{id}`, `GET /boards/{id}/membership/me`, `POST /boards/{id}/duplicate` |
| `BoardWrite`      | Editor, Owner         | `PATCH /boards/{id}`                                                                |
| `BoardAdminister` | Owner                 | `DELETE /boards/{id}`                                                               |

`BoardAuthorizationHandler` takes the board id from the route (`{id}`) and the caller from `ICurrentUser`, and compares the caller's role on the board (`IBoardRepository.GetRoleAsync`) with the policy's minimum, by an explicit rank (so reordering the enum cannot change a decision). **The board's owner is an Owner even without a membership row**, so a board is usable before anyone was invited; creating a board (or duplicating one: the copy is the caller's own) makes the caller its owner and adds the explicit Owner membership as well. `GET /boards` returns only boards the caller owns or is a member of.

**A caller with no role on a board gets `404`, not `403`**, and so does a board that does not exist: otherwise anyone could probe ids to learn which boards exist. `BoardAuthorizationResultHandler` turns that one failure into 404; a member whose role is too low (an Editor deleting, a Viewer renaming) gets `403`, a missing token `401`. This is deliberate; do not "fix" it.

`GET /boards/{id}/membership/me` answers `{ boardId, role, userId }` (`Owner`, `Editor` or `Viewer`; `userId` is the caller's own user id, the `userId` of the member list) for the BFF's WS token check (#120) and for the canvas to know mentions of the caller (#1120), `404` for non-members. The internal access route of the realtime service answers `{ boardId, role }`.

**Boards from before users existed have no owner** and no membership, so nobody has a role on them: they are invisible (404) and not listed. In a development database give such a board to a user with `UPDATE "Boards" SET "OwnerId" = '<user id>' WHERE "Id" = '<board id>'` (users appear in `"Users"` after their first request). Sharing and invitations are #245.

## Board members

`/boards/{id}/members`, all behind the **administer** policy (an Owner): somebody with a lower role gets `403`, somebody with no role `404`, as for every board endpoint.

| Request                                                             | Result                                                                                                                                                                                                                                              |
| ------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `GET /boards/{id}/members`                                          | `200`, `[{ userId, displayName, email, role }]`: the creator first, then in the order roles were given                                                                                                                                              |
| `POST /boards/{id}/members` `{ email, role }` or `{ userId, role }` | `201` with the member; `404` if no user has that email or id (`userId` is what `GET /users` returned); `409` if they are a member already; `400` for neither or both of `email` and `userId`, or a `role` that is not `Owner`, `Editor` or `Viewer` |
| `PATCH /boards/{id}/members/{userId}` `{ role }`                    | `200` with the member; `404` if the user is no member; `409` for the creator and for the last Owner; `400` for a bad role                                                                                                                           |
| `DELETE /boards/{id}/members/{userId}`                              | `204`; `404` if the user is no member; `409` for the creator and for the last Owner                                                                                                                                                                 |

- **By email:** only somebody who has logged in to Elysion at least once exists as a user (provisioning, "Users are created from the token"), so an unknown email is `404` with the message that they have to log in first, never a `500`. The email is matched without regard to case; two users with the same email make the invitation `409` ("ambiguous") instead of a guess. A role is read by its name only (`"1"` is refused).
- **Finding people** (#663, `Endpoints/UserEndpoints.cs`): `GET /users?query=` is open to every signed-in person and answers `[{ id, displayName, email }]` for the people whose name or email contains the text (without regard to case; a match at the start of the name or the email comes first, then by name), **at most 10**; a query under 2 or over 100 characters is `400`, so the directory cannot be listed, and `%` and `_` in the text match themselves. **It shows the names and emails of everybody who has logged in to everybody who has logged in**; that is the product's decision for now (ADR 0027 may narrow it, for example to people who share a room with the caller). `IUserRepository.SearchAsync` is the only place that decides who can be found, so narrowing it is a change to one query. The rooms' member API (`/rooms/{id}/members`) takes `{ userId, role }` as well.
- **The creator** (`Board.OwnerId`) is an Owner whatever a membership row says (`GetRoleAsync`), so their role cannot be changed or removed (`409`): it would have no effect, and pretending it had would be worse. The member list shows the creator as Owner even when no row exists.
- **The last Owner** (the set of Owner memberships plus the creator) cannot be removed or demoted (`409`). With the creator protected this matters for a board without a creator, which nobody can reach through the API today; the rule is in `BoardMemberService` and tested there.
- Changes take effect at once: the next request of a removed or demoted member is evaluated against the new role. A connection that is open keeps its token until the next reconnect (identity.md).

## Metrics

`GET /metrics` (prometheus-net, no token) is read on the compose network at `http://business-backend:8080/metrics`; nothing routes it at the edge, which forwards `/api` to the BFF only. It serves the process metrics, `http_request_duration_seconds` by method, status and route pattern (never the URL) and `elysion_backend_db_commands_total` by outcome, counted by an EF Core interceptor. The table of all services is in [the gateway spec](gateway.md#logs-and-metrics).

## Rooms

Rooms group boards ([ADR 0019](../adr/0019-grouping-boards.md): shared spaces, as in Mural). `Room` (`Id`, `Name` 1 to 120 characters as for a board, `CreatedAt`, `OwnerId`) and `RoomMembership` (`RoomId`, `UserId`, `Role`, the same `Owner`, `Editor`, `Viewer` as a board's) are in `Entities/`, `Board.RoomId` is nullable, and `IRoomRepository` and `IRoomMembershipRepository` follow the board repositories. A board is in at most one room; boards made outside a room, and every board from before rooms, have `RoomId = null` and behave exactly as before.

| Request                                              | Result                                                                                                                                  |
| ---------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------- |
| `GET /rooms`                                         | `200`, `[{ id, name, createdAt, role }]`: the rooms the caller owns or is a member of, by name; `role` is the caller's role in the room |
| `POST /rooms` `{ "name": "..." }`                    | `201` with a `Location` header and the room; the caller is its Owner (creator and an explicit Owner membership); `400` for a bad name   |
| `PATCH /rooms/{id}` `{ "name": "..." }`              | `200` with the room (needs Editor); `400` for a bad name                                                                                |
| `DELETE /rooms/{id}`                                 | `204` (needs Owner); the room and its memberships go, **its boards stay** and leave the room (`RoomId` becomes null)                    |
| `PUT /boards/{id}/room` `{ "roomId": guid \| null }` | `200` with the board: puts it in a room, or takes it out with `null`                                                                    |
| `/rooms/{id}/members` (list, add, change, remove)    | The rules of the board member API ("Board members"), behind the Owner policy of the room; the messages say "room"                       |

A caller with **no role in a room gets `404`, not `403`**, for the same reason as for boards (room ids cannot be probed); a role that is too low is `403`. `RoomPolicies` (`RoomRead`, `RoomWrite`, `RoomAdminister`) and `RoomAuthorizationHandler` mirror the board policies and reuse `BoardPolicies.Rank`. **Moving a board** needs `BoardWrite` on the board (the policy) and Editor in the target room; a room the caller has no role in is `404` ("The room does not exist."), a Viewer there `403`, a body without `roomId` `400`. Taking a board out of a room needs `BoardWrite` only.

**What a room adds to access** (`BoardRepository.GetRoleAsync`, `ListVisibleToAsync`): a room's role **adds** to a board's own; the higher of the two wins. A member of the room has the room's role on every board in it, the room's creator is an Owner of the room without a membership row, and the board's own members and owner keep their roles when the board leaves the room. `GET /boards` returns the boards the caller owns, is a member of, or that are in one of their rooms, each once. `GET /boards/{id}/membership/me` answers with the effective role, so the BFF's WS token check and the realtime service need no change. A board's creator stays its Owner whoever else has a role through the room, and creating a board is still outside any room (move it with `PUT /boards/{id}/room`).

**Groups on rooms** (ADR 0027, #647): `Group` (`Id`, `Name`, `ExternalId?`, `Source` `Local` or `IdentityProvider`, `CreatedAt`), `GroupMembership` (`GroupId`, `UserId`) and `RoomGroupMembership` (`RoomId`, `GroupId`, `Role`) are in `Entities/`; deleting a group removes its memberships and its room roles, deleting a room or a user removes their rows (cascade). A group's role in a room counts like a room membership of each of its members: the effective role on a room and on its boards is the **highest** of the board role, the room role and the roles of the caller's groups in the room (`BoardRepository.GetRoleAsync`, `ListVisibleToAsync`, `RoomRepository.GetRoleAsync`, `ListVisibleToAsync`: one query each, the groups are a subquery, no per-group call; `GET /rooms` takes each room and the caller's role in it from that one query, with no call per room). `GET /boards/{id}/membership/me` still answers one role, so the BFF's WS token and the realtime service did not change; no role still means `404`.

| Request                                                   | Result                                                                                                                                                                |
| --------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `GET /groups?query=`                                      | `200`, `[{ id, name, source }]`: groups whose name contains the text (ignoring case), by name, at most 20; `400` under 2 characters; any signed-in person; no members |
| `GET /me/groups`                                          | `200`, the caller's groups                                                                                                                                            |
| `GET /rooms/{id}/groups`                                  | `200`, `[{ groupId, name, role }]` (needs room read)                                                                                                                  |
| `PUT /rooms/{id}/groups/{groupId}` `{ "role": "Viewer" }` | `200` with the entry (needs room Owner): gives the group a role or changes it; `404` for an unknown group, `400` for a bad role                                       |
| `DELETE /rooms/{id}/groups/{groupId}`                     | `204` (needs room Owner); `404` when the group has no role in the room                                                                                                |

The room's people (`/rooms/{id}/members`) are unchanged; making, linking, renaming and deleting groups and local group members are for administrators (#655).

**Deleting a room** does not delete boards: the endpoint takes its boards out first (so the in-memory test provider and the tracked entities agree with Postgres, whose foreign key sets `RoomId` to null as well), then removes the room; the memberships go with it (cascade).

## Repositories

[ADR 0015](../adr/0015-business-backend-repositories.md): the endpoints reach the database through `IBoardRepository` (`ListNewestFirstAsync`, `FindAsync`, `FindForUpdateAsync`, `Add`, `Remove`) and `IBoardDocumentRepository` (`FindAsync`, `SaveAsync`, `Add`, `RemoveAsync`), and commit through `IUnitOfWork` (the scoped `ElysionDbContext`). Repositories hand out untracked copies unless asked for an update, never `IQueryable`. `Add`, `Remove` and `RemoveAsync` stage; the unit of work commits, which makes duplicating a board (a board and a document) and deleting one (the board and its canvas content) single transactions. `IBoardDocumentRepository.SaveAsync` is the versioned save of ADR 0011 and commits itself: `Saved` with the new version, `NotFound` for an update of a missing document, `Conflict` with the stored document when the version moved on, a first save met an existing document, or another writer won the race. The HTTP behavior did not change; the repositories have their own tests (`BoardRepositoryTests`, `BoardDocumentRepositoryTests`) on SQLite, with `DateTimeOffset` stored as a number in the test context because SQLite cannot order by it.

## Guard clauses

Entities are created through factories that guard their invariants with `Ardalis.GuardClauses`: `Board.Create` (name trimmed, 1 to 120 characters, non-empty ids), `User.Create` (subject and display name not blank, lengths within the model's limits, optional email) and `BoardMembership.Create` (non-empty ids, a defined role). A violation throws, and is a programming error; requests are validated before that and answered with `400`, using the same rule (`Board.TryNormalizeName`), so there is one source for each limit.

## Users and memberships (data model)

The model for the identity epic (#91); no endpoint uses it yet.

| Table              | Columns                                                                                                                                                    |
| ------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `Users`            | `Id` (local key), `Subject` (Keycloak `sub`, **unique**: the join to the identity provider, not the email), `Email` (optional), `DisplayName`, `CreatedAt` |
| `BoardMemberships` | `BoardId`, `UserId`, `Role` (`Owner`, `Editor` or `Viewer`, stored as text), `CreatedAt`; the key is (`BoardId`, `UserId`): one role per user per board    |
| `Boards`           | gains `OwnerId` (the creator, foreign key to `Users`)                                                                                                      |

`Boards.OwnerId` is **nullable**: the boards that exist when the migration runs have no owner, and none can be invented for them. Authorization (#117) decides what an ownerless board means and who becomes its owner. Deleting a user deletes their memberships and leaves their boards ownerless; deleting a board deletes its memberships. The migration `AddUsersAndMemberships` was applied to a development database that held a board: the board stayed, with `OwnerId` null.

## Tests

`dotnet test` runs `tests/Elysion.BusinessBackend.Tests` (NUnit, NSubstitute, Shouldly). They run the real pipeline through `WebApplicationFactory<Program>` with the EF in-memory provider instead of Postgres, so no infrastructure is needed. In-memory is not Postgres: behavior that depends on the provider (ordering, precision, constraints) was checked once against a real database, and anything that starts to depend on SQL should get a test against Postgres. The exception is the users and memberships model (`MembershipModelTests`): unique indexes and foreign keys are not enforced by the in-memory provider, so those tests use SQLite in memory, which is relational.

## Open questions

- REST vs gRPC for internal BFF <-> business-backend calls (packages/proto reserved for this).

## Board documents (internal)

`GET/PUT/DELETE /internal/boards/{boardId}/document` store the Yjs state of a board for the realtime service, one full snapshot per board with a version (ADR 0011; protocol in docs/specs/realtime.md). `boardId` is a string of at most 200 characters (not necessarily a GUID); states up to 32 MB are accepted. The endpoints are minimal APIs in `Endpoints/BoardDocumentEndpoints.cs` and are not routed at the edge.

## Board files (images)

The files of a board (the images drawn on it) are kept in an S3-compatible object store, never in the shared document (#702): the document holds a reference, `{ fileId, mimeType, created }`, and the bytes live under the key `boards/{boardId}/{fileId}`. `fileId` is the id Excalidraw gives a file, a hash of its content, so the same image is stored once per board.

| Request                           | Result                                                                                                                                                                                                                                                                                                                                                                                              |
| --------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `PUT /boards/{id}/files/{fileId}` | `204`; needs the board's write role. The body is the file, `Content-Type` one of `image/png`, `image/jpeg`, `image/gif`, `image/webp`. `415` for another type, `400` for bytes that are not that image, `413` over `MAX_FILE_BYTES`, `409` when the board uses `MAX_FILES_PER_BOARD` files or stores five times as many (see below); an id that is stored already answers `204` and keeps its bytes |
| `GET /boards/{id}/files/{fileId}` | `200` with the bytes (`Cache-Control: private, max-age=31536000, immutable`, `X-Content-Type-Options: nosniff`, a sandboxing CSP) or `404`; needs the read role                                                                                                                                                                                                                                     |

**What counts towards the limit** ([ADR 0039](../adr/0039-the-file-limit-counts-the-files-in-use.md)). `MAX_FILES_PER_BOARD` counts the files the canvas uses, not the images only a kept version shows. The backend cannot read the document, so the realtime service reports the `fileId` of every image element that is not deleted: `PUT /internal/boards/{boardId}/file-references` with `{ version, fileIds }`, the version of the stored document the list was read from (internal, the realtime service's token; `204`, `400` without a positive version or a list, `404` for an unknown board; `Endpoints/BoardFileReferenceEndpoints.cs`). `BoardFiles` has a row per file of a board with `UnusedSince` (null: used), `BoardFileReports` the version of the last report. A report whose version is not above the last one changes nothing; a report and its version are stored in one transaction. Named files become used, the others unused since now (or stay unused since before), and ids that are not stored are ignored. The first report gives every stored file of the board a row. An upload adds its row as used, also when the object is there already; the next report corrects it. A board without a report (never reported, or a fresh copy) counts its stored objects. Used and unused together a board stores at most five times the limit (1,000 by default); over that an upload is refused with `409` "A board stores at most … files, used and unused together.". No file is deleted by any of this.

The type is checked by the first bytes, not by the header alone. **SVG is refused:** it is a document that can carry script, and the canvas draws the four raster formats. The upload is read into memory up to the limit (10 MiB by default) before it goes to the store, so that the bytes can be checked and the SDK can sign a payload of known length; the BFF in front streams. Deleting a board deletes every object under its prefix, duplicating one copies the prefix (the copy's document refers to the same ids). The file work after the commit does not stop with the request: duplicating a board, opening a version as a new board and deleting a board commit first and then copy or delete the files without the request's cancellation token, so an aborted request (the BFF giving up or losing the connection) does not leave a copy without some of its images or the files of a deleted board behind. The request still waits for that work; a stop of the backend in the middle of it is not covered. Endpoints: `Endpoints/BoardFileEndpoints.cs`; the store: `Files/` (`IFileStore`, `S3FileStore` with path-style addressing, `InMemoryFileStore` for the tests).

At start the service creates the bucket if it is missing and checks that it can list it, retrying for 30 seconds because the store may start after the service; it does not start without a store (a wrong endpoint or key is found at start, not on the first upload). `S3FileStoreTests` runs the real client against a store when `ELYSION_TEST_S3_ENDPOINT` is set (RustFS of `pnpm dev:infra` is `http://localhost:9100`).

## Configuration

- `S3_ENDPOINT`, `S3_ACCESS_KEY`, `S3_SECRET_KEY` (required), `S3_BUCKET` (default `elysion-files`) — the object store of board files. `MAX_FILE_BYTES` (default 10485760) and `MAX_FILES_PER_BOARD` (default 200, the files a board's canvas uses; a board stores at most five times as many) — the limits. The dev stack's values are in `docker-compose.yml` and `appsettings.Development.json`.
- `ConnectionStrings:Elysion` — the Postgres connection string.
- `Database:MigrateOnStartup` (default `false`) — when `true`, the app applies pending EF Core migrations at startup. The dev stack's container sets it, because it starts against an empty database; local runs use `dotnet ef database update`.
- `WEBHOOKS_ALLOW_HTTP` and `WEBHOOKS_ALLOW_PRIVATE_NETWORKS` (default `false`, **development only**) — accept plain `http` webhook URLs, and let the worker connect to private and loopback addresses (see "Webhooks"). `WEBHOOKS_WORKER_ENABLED` (default `true`) — `false` stops this instance from sending webhooks (another instance does; the tests switch it off and run passes themselves).
- `SAMPLE_BOARD_ENABLED` (default `true`) — `false` gives nobody the sample board of the first run (see "First run"). Compose, `.env.example` and the chart's `onboarding.sampleBoard` set it.
- `--migrate` (command-line argument) — applies the pending migrations and exits without serving. The Helm chart runs it as a hook job before an install or upgrade (`migrateJob.enabled`), so that replicas never migrate at the same time; the replicas then keep `MigrateOnStartup` off.

## First run

A new person gets one sample board, "Welcome to Elysion" ("Willkommen bei Elysion" with the German interface), with short notes on sticky notes, voting, the timer and sharing (#960). The board list asks for it every time the app starts (`POST /boards/sample`, `OnboardingEndpoints`); the backend makes it only the first time: the person's `User.OnboardedAt` is set by a conditional update (`WHERE "OnboardedAt" IS NULL`) in the same transaction as the board, and every later call answers `204`; of two calls that arrive together (two tabs at the first sign-in) only the one whose update changed the row makes a board. So a person who deletes the sample board does not get it again. With `SAMPLE_BOARD_ENABLED=false` the first call answers `204` and sets `OnboardedAt` as well (turning the setting on later does not give people who came meanwhile a board), as it does when the person owns as many boards as the quota allows; an integration never gets one. The migration `AddOnboarding` sets `OnboardedAt` for everybody who existed before it, so only people who sign in for the first time after it get the board. The board is an ordinary board the person owns (it can be renamed, shared and deleted; it raises `board.created`).

The content is the built-in template "Welcome to Elysion" (`Templates/welcome.excalidraw`, `BuiltInTemplates.WelcomeId`). The backend cannot write a canvas (its document is Yjs state, ADR 0011), so the board carries the template's id (`Board.StarterTemplateId`, `starterTemplateId` of the board DTO) and the shell applies it like a template chosen in the New board dialog: the first person who opens the board with write access takes it off the board (`DELETE /boards/{id}/starter-template` answers `{ templateId }` once and `204` after that; taking it is a conditional update, so of two writers who open the board together only one gets it) and imports the scene. A viewer cannot take it (`403`). The texts on the board are translated by the shell (frontend spec, "Built-in templates in the interface language").

## Quotas

What one person may keep is limited (finding F6 of the [security review](../security.md), #777), so that one account cannot store boards and templates until the database is full. A request over a quota is answered **`409`** with a problem (`Template quota reached`, `Board quota reached`) that says what to delete. `MAX_TEMPLATES_PER_USER` (100 templates of their own), `MAX_TEMPLATE_CHARACTERS_PER_USER` (20,000,000 characters of scenes together; one scene is at most 5,000,000) and `MAX_BOARDS_PER_USER` (1,000 boards they own; a copy of a board counts, boards shared with them do not). Compose, `.env.example` and the chart's `quotas.*` set them; the built-in templates never count. Rooms have no quota yet.

## Administration

The `/admin` area ([ADR 0027](../adr/0027-enterprise-sign-in-groups-and-administration.md), #656): people, groups, rooms and a few numbers for the administrators of the instance. An **administrator** is a person whose access token has the realm role named by `OIDC_ADMIN_ROLE` (default `elysion-admin`) in `realm_access.roles`. `RealmRolesClaimsTransformation` turns that JSON claim into plain role claims once per request, the policy `InstanceAdminister` asks for the role, and `ICurrentUser.IsAdministrator` says it to the code. A caller without the role gets **`403`** on every route of the area (the area is not secret, its content is); no token is `401`.

**The role is not a role on anything.** It does not feed `GetRoleAsync` or any board or room policy: an administrator who is not a member gets `404` for a board and a room like anybody else, sees no board in `GET /boards`, and the admin routes below return **metadata only**: names, counts, roles and dates, never what is on a board. (Deleting a board or a room as an administrator, handing one over and the audit log come with #668 and #669.)

All lists are paged: `?page=` (from 1) and `?pageSize=` (default 25, at most 100; a value that makes no sense is the default) and answer `{ items, total, page, pageSize }`. `?query=` keeps what contains the text (ignoring case; at most 100 characters).

| Call                                                     | Answer                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| -------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `GET /admin/stats`                                       | `{ users, usersSeenLast30Days, groups, rooms, boards }`                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| `GET /admin/users?query=&kind=`                          | people, newest first: `{ id, displayName, email, createdAt, lastSeenAt, groups: [{ id, name }], deactivatedAt, isIntegration }` (name or email contains the query; deactivated people are listed, with the date); `kind=person` or `kind=integration` keeps one of the two (#851)                                                                                                                                                                                                                                       |
| `GET /admin/users/{id}`                                  | the same plus `rooms` and `boards`: `[{ id, name, role }]` for the roles the person has **directly** (not through a group or a room; a board or room the person **created** is listed with the role `Owner` although it has no membership row); `404` for an unknown person                                                                                                                                                                                                                                             |
| `GET /admin/groups?query=`                               | `{ id, name, source, externalId, memberCount, roomCount }` by name; `source` is `Local` or `IdentityProvider`                                                                                                                                                                                                                                                                                                                                                                                                           |
| `POST /admin/groups` `{ name }`                          | `201` a local group; `400` for a name that is empty or over 120 characters                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| `PATCH /admin/groups/{id}`                               | `{ name?, externalId? }`; `200` with the group. A `name` renames either kind. A string `externalId` **links** the group (or links it to another id): from then on it is owned by the provider, and its members are replaced by the claim as each person signs in (those who are in it now stay until then). `null` **unlinks** it: it is local again and keeps its members. `409` when another group has that id, `400` for a body that says neither or an id that is empty, over 255 characters or not a string, `404` |
| `DELETE /admin/groups/{id}`                              | `204`; its memberships and its roles on rooms go with it                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| `GET /admin/groups/{id}/members`                         | paged `{ id, displayName, email, deactivatedAt }`                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| `PUT` / `DELETE /admin/groups/{id}/members/{userId}`     | `204`, idempotent; **local groups only**: `409` for a linked one (the message says the provider owns its members); `404` for an unknown group or person                                                                                                                                                                                                                                                                                                                                                                 |
| `POST /admin/users/{id}/deactivate`                      | `200` with the person's detail; idempotent (already deactivated: nothing is written); `409` for the caller themselves; `404` for an unknown person (#668)                                                                                                                                                                                                                                                                                                                                                               |
| `POST /admin/users/{id}/reactivate`                      | `200` with the detail; idempotent; `404` for an unknown person (#668)                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| `POST /admin/boards/transfer` `{ fromUserId, toUserId }` | `200 { boards, rooms }`: the receiver becomes the Owner of every board and room the giver owned; `409` while the giver is not deactivated, or when the receiver is deactivated or the same person; `404` for an unknown person; `400` without both ids (#668)                                                                                                                                                                                                                                                           |
| `GET /admin/rooms?query=`                                | `{ id, name, owner: { id, displayName } \| null, memberCount, groupCount, boardCount, createdAt }`, newest first; no board names                                                                                                                                                                                                                                                                                                                                                                                        |

`User.LastSeenAt` is written by the provisioning step on a person's first request and then at most **once every five minutes** (`User.SeenInterval`), so that a board session does not write to the database on every request; `usersSeenLast30Days` counts it.

### Deactivating a person and handing over what they own (#668)

`User.DeactivatedAt` (migration `AddUserDeactivation`) switches a person off **in Elysion**; the identity provider is not told (Elysion has no administrator access to it), so the account has to be disabled there too. What it does:

- **Refusal in the pipeline.** `UserProvisioningMiddleware` answers **`403`** to every authenticated request of a deactivated person, with a problem whose `code` is `account-deactivated` (the BFF passes the code on and the shell shows a page for it). This holds for `membership/me` as well, so the BFF's WS token check refuses the person; the group sync of the sign-in is skipped for them. Anonymous endpoints and the realtime service's internal API are not user requests: `GET /internal/boards/{id}/access` answers `404` (no role) for a deactivated person, so an **open socket is closed at the realtime service's next membership check** (`MEMBERSHIP_RECHECK_MS`, 15 seconds by default), not only at the next reconnect.
- **Pickers and lists.** `GET /users?query=` and the lookup by email do not find a deactivated person, and adding one by id or email is `404` like an unknown person; adding one to a local group is `409`. The people already in a member list stay there: `MemberDto` and `AdminMemberDto` carry `IsDeactivated` / `DeactivatedAt`, and the admin user list says who is deactivated.
- **Reactivating** clears the date; everything the person had is as it was.
- **Hand-over** (`UserLifecycleService.TransferAsync`, one transaction): for every board and room the giver created (`OwnerId`) or holds an Owner membership on, the receiver becomes the creator/owner (`OwnerId` moves, an existing membership row of the receiver is raised to Owner, else an Owner row is added when the receiver is not the creator) and the giver's rows go: the previous owner keeps nothing. The administrator who does it gets no role on anything. The recipient's quotas are not checked (an administrator action). All or nothing; a person who owns nothing is `{ boards: 0, rooms: 0 }`.
- **Audit.** `user.deactivated` and `user.reactivated` (subject: the person) and one `owner.transferred` per board and room (details: `userId` = the new owner, `fromUserId`), in the same transaction as the change.

## Audit log

Who gave or took away access (#669). `AuditEntry` (`Id`, `At`, `ActorUserId`, `Action`, `SubjectType`, `SubjectId`, `Details` as a small JSON object, `RequestId`) is **append-only** and has no foreign keys on purpose, so it outlives the person, group, room or board it is about. Services and endpoints write it through `IAuditLog.Record`, which only **stages** the entry on the request's unit of work: it is saved in the same transaction as the change it records, so there is no entry without the change and no change without the entry. A refused or unchanged request (the same name, a person already in the group) writes nothing. `RequestId` is the `X-Request-Id` of the request ([ADR 0025](../adr/0025-structured-logging-and-log-viewer.md)), so a log line and an entry find each other.

| Action                                                                              | Subject                                 | Details                                                                                                                                                |
| ----------------------------------------------------------------------------------- | --------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `member.added`, `member.role_changed`, `member.removed`                             | `board` or `room`                       | `userId`, `role` (or `from` and `to`)                                                                                                                  |
| `room.group_role_set`, `room.group_role_removed`                                    | `room`                                  | `groupId`, `groupName`, `role`                                                                                                                         |
| `board.moved`                                                                       | `board`                                 | `fromRoomId`, `fromRoomName`, `toRoomId`, `toRoomName` (null for no room); moving a board to where it is writes nothing                                |
| `board.deleted`                                                                     | `board`                                 | `name`                                                                                                                                                 |
| `room.deleted`                                                                      | `room`                                  | `name`, `boards` (how many left it; they get no `board.moved` of their own)                                                                            |
| `group.created`, `group.renamed`, `group.linked`, `group.unlinked`, `group.deleted` | `group`                                 | `name`, `from`/`to`, `externalId`                                                                                                                      |
| `group.member_added`, `group.member_removed`                                        | `group`                                 | `userId`                                                                                                                                               |
| `groups.synced`                                                                     | `user`                                  | `added`, `removed`: one entry per **changed** set of linked memberships at sign-in ("+2 −1"), not per request; the person is the actor                 |
| `invitation.created`, `invitation.revoked`, `invitation.accepted`                   | `board` or `room`                       | `invitationId`, `role`, `expiresAt`, `maxUses`; the acceptor is the actor                                                                              |
| `snapshot.deleted`, `snapshot.restored`                                             | `board`                                 | `snapshotId`, `kind` (ADR 0032; the restore writes its entry in #847)                                                                                  |
| `token.created`, `token.revoked`                                                    | `user` (owner)                          | `tokenId`, `name`, and for a new one `scopes` and `expiresAt` (#851); never the token or its prefix. A revoke's actor is the owner or an administrator |
| `webhook.created`, `webhook.deleted`                                                | `board` (none for an instance-wide one) | `webhookId`, `host` (#853); never the path or query of the URL, never the secret                                                                       |
| `webhook.url-changed`                                                               | `board` (none for an instance-wide one) | `webhookId`, `previousHost`, `host` (#972): the URL now points elsewhere; never the path, query or secret                                              |

Details hold ids, roles, counts and the names of groups, rooms and boards, **never** a token (an invitation's token is not in its entries), an email address, or what is on a board. Actions of an administrator on people (deactivating, handing over, #668) will write through the same service.

`GET /admin/audit?subject=&actor=&from=&to=&page=&pageSize=` (the administrator role; 403 otherwise) lists the instance's entries newest first: `subject` is the id of what it is about, `actor` the id of the person, `from` (inclusive) and `to` (exclusive) dates or date-times. Each entry has the current names of its actor, its subject and, for changes to a person, its `target`. `GET /boards/{id}/history` and `GET /rooms/{id}/history` (the Owner of the board or room; 403 for others who can see it, 404 for the rest) return the last 20 entries about it.

**Retention.** `AUDIT_RETENTION_DAYS` (default 365; compose, `.env.example` and the chart's `audit.retentionDays` set it) is how long entries are kept. `AuditRetentionService` removes older ones once a night (03:17 UTC) in batches; every instance may run it, the delete is idempotent.

## Microsoft Graph group sync (#667)

An optional second source of the members of **linked** groups (ADR 0027), off unless `GRAPH_TENANT_ID`, `GRAPH_CLIENT_ID` and `GRAPH_CLIENT_SECRET` are all set (`GRAPH_SYNC_INTERVAL` minutes, default 60, at
least 5; `GRAPH_AUTHORITY` and `GRAPH_BASE_URL` for another cloud or a test). `GraphSyncService` (a hosted service: first run after 30 seconds, then every interval; a failing
run is logged and tried again) calls `GraphGroupSync`, which for every linked group with a GUID external id reads the display name and the transitive members through `IGraphClient`
and gives them to `IGroupSyncRepository.ApplyAsync` (one commit per group):

- **Matching** is by e-mail address, without regard to case: `mail`, else the sign-in name when it contains an `@`. A person without an address is skipped.
- A **known, active** person gets a membership marked `FromGraph`; the sync removes only memberships with that mark when the directory drops the person. Memberships from tokens or
  administrators are never touched. A **deactivated** person gets nothing.
- An **unknown** person becomes a `PendingGroupMembership` (group, lower-case address, name, object id); at the person's first sign-in `UserProvisioningService` turns the entries of their
  address into memberships (`FromGraph`) and deletes them. Unlinking a group, or deleting it, removes its entries.
- The **name**: a group still named after its external id, or one the sync named before (`NameFromProvider`), takes the directory's name; an administrator's rename clears the flag for good.
- **The token wins** (ADR 0027): the claim sync of #647 removes any membership the claim lacks, `FromGraph` or not; a membership the claim lists loses the mark (it is the token's now, a change of
  that mark alone is not audited). Keycloak's claims are as of the last brokered login, so the sync restores a membership it made until the person signs in again.
- One audit entry per changed group (`group.graph_synced`, no actor, counts only, never an address). `GET /admin/groups` has `pendingCount` and `lastSyncAt`, `GET /admin/groups/{id}/pending` lists the waiting
  people (address, name; administrators only), `GET /admin/graph` says whether the job is on, its interval, when a group was last read and how many people wait.
- **`HttpGraphClient`**: client-credentials token (`{authority}/{tenant}/oauth2/v2.0/token`, scope `{graph root}/.default`, cached until shortly before it expires; a failed request names only the status, never the
  secret), `$select` of four fields, 100 per page, at most 200 pages. A 429 or 503 waits `Retry-After` (at most 60 seconds) and tries up to four times. A page link (`@odata.nextLink`) that is not on
  the Graph host (same scheme, host and port, no credentials in it) is refused, so that an answer cannot make the service send its token elsewhere. A group id that is not a GUID never becomes part of an address. The
  tenant must look like a GUID or a domain name, else the job stays off.

## Invitation links

Share a board or a room with a link (#734). `Invitation` has a SHA-256 of the token (`TokenHash`, unique), exactly one of `BoardId` and `RoomId` (a check constraint), the `Role` (Editor or Viewer, never Owner), `ExpiresAt`, an optional `MaxUses`, `Uses`, who made it and `RevokedAt`; it goes with its board or room. The token is 32 random bytes as base64url (43 characters), returned **once**, in the answer to its creation, and never stored or logged (a log line has the route pattern `/invitations/{token}/accept`, never the URL).

| Call                                                                                                                           | Policy               | Result                                                                                                                                                                                                   |
| ------------------------------------------------------------------------------------------------------------------------------ | -------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `POST /boards/{id}/invitations`, `POST /rooms/{id}/invitations` with `{role, expiresInHours (1 to 720), maxUses? (1 to 1000)}` | Administer           | `201` with `{id, token, url: null, role, expiresAt, maxUses, uses, createdAt}`; `400` for a role other than Editor or Viewer or a limit outside its range; `409` when the target has 50 active links     |
| `GET .../invitations`                                                                                                          | Administer           | `200` the active links (not revoked, not expired, not used up), oldest first, without the token                                                                                                          |
| `DELETE .../invitations/{invitationId}`                                                                                        | Administer           | `204`, also a second time; `404` for a link of another board or room                                                                                                                                     |
| `POST /invitations/{token}/accept`                                                                                             | any signed-in person | `200` with `{kind: "board" or "room", id, role}`, the role the person has now; `404` for a token that does not exist (also one that cannot be a token), `410` when it expired, was revoked or is used up |
| `POST /invitations/{token}/sign-ups`                                                                                           | anonymous (the BFF)  | `204`: one account of the link is reserved (`SignUps` + 1) before the BFF creates the person at Keycloak (ADR 0035); `404` unknown, `410` when the link does not work or has made `MaxUses` accounts     |
| `DELETE /invitations/{token}/sign-ups`                                                                                         | anonymous (the BFF)  | `204`: a reservation is given back (Keycloak refused the account); nothing happens for an unknown token or none reserved                                                                                 |

Following a link adds the person's own membership with the link's role, or raises their own membership; it never lowers a role. A person who has that role or a higher one already (through their own row, through a room, or as the creator) is told their role and nothing changes. **A use is counted only when a membership was added or raised**, so a link is not spent by people who did not need it. `Uses` is a concurrency token: two people taking the last use at the same moment cannot both get it (the second looks again and gets `410`). A link never makes an Owner; an Owner adds Owners through the member API.

**Sign-up from a link** (#957, [ADR 0035](../adr/0035-sign-up-from-an-invitation-link.md)): a person without an account creates one through the BFF, which first reserves one account of the link here. `SignUps` counts the accounts a link made; a link with `MaxUses` makes at most that many (a link without a limit makes accounts until it expires or is revoked). It is a concurrency token like `Uses`. Reserving joins nobody and counts no use: the new person follows the link after signing in, as anybody does. The two endpoints are anonymous, because nobody is signed in yet: the token is the authority, and the backend has no edge route, so only the BFF calls them.

## What a person keeps about a board

Search, last opened and favorites (#730, [ADR 0019](../adr/0019-grouping-boards.md) option E). Two tables keyed by board and user, both cascading with the board: `BoardVisits` (`LastOpenedAt`) and `BoardFavorites` (`CreatedAt`). `POST /boards/{id}/open` (read role) records a visit and answers `204`; it writes at most once every five minutes per board and person (`BoardUserStateRepositoryDefaults.VisitInterval`), so reopening a board costs no write. `PUT` and `DELETE /boards/{id}/favorite` (read role, idempotent, `204`) set and remove the star. Two requests that write the same first visit or star at the same moment (two tabs) both succeed and leave one row. Nobody else sees either: they say nothing the board itself holds, so a viewer may have them. `GET /boards` and `GET /boards/{id}` carry `lastOpenedAt` and `isFavorite` for the caller. `GET /boards?query=` keeps the boards whose name contains the text, ignoring case (a blank value is no search).

## Dot voting

The votes of a board live here, not in its Yjs document ([ADR 0029](../adr/0029-dot-voting-on-the-server.md), #732). `VotingSession` (name, `VotesPerPerson`, `Status` open/closed, `Named`, the starter's subject and name, `StartedAt`, `ClosedAt`) and `Vote` (session, user, `ElementId` up to 128 characters, `CreatedAt`); both cascade with the board, and a partial unique index (`Status = 0`) allows one open session per board even when two starts race (`409`). Closed sessions stay until someone clears them.

| Call                                                          | Policy | Answer                                                                                                                       |
| ------------------------------------------------------------- | ------ | ---------------------------------------------------------------------------------------------------------------------------- |
| `GET /boards/{id}/voting`                                     | read   | `200` the open voting, else the one closed last, as the caller sees it; `204` when the board has none                        |
| `POST /boards/{id}/votings` `{name?, votesPerPerson, named?}` | write  | `201`; `400` for votes outside 1 to 100 or a name over 80 characters; `409` while one is open                                |
| `POST /boards/{id}/votings/{votingId}/votes` `{elementId}`    | read   | `200` the voting; `409` when the voting is closed or the person has no vote left; `400` for an empty or over-long element id |
| `DELETE /boards/{id}/votings/{votingId}/votes/{elementId}`    | read   | `200` after taking back the caller's latest vote on that element; `204` when they had none; `409` when closed                |
| `POST /boards/{id}/votings/{votingId}/close`                  | write  | `200` with the result; closing a closed voting is a `200` that changes nothing                                               |
| `DELETE /boards/{id}/votings`                                 | write  | `204`; removes the closed votings, an open one stays                                                                         |

Viewers vote (the read policy); a voting of another board is a `404`. **What the caller sees** (`VotingDto`): the fields of the voting, their own votes (`myVotes`, `myElementVotes`) and nobody else's targets. While it is open `placed` says how many votes each person (by identity-provider subject) has placed, not on what; once closed `result` has the count per element and, only when the voting was `named`, the voters. **The news** (`IVotingNotifier`, `HttpVotingNotifier`): after each start, vote, retract, close (not a repeated one) and clear the backend posts `{ event, voting }` (the `VotingBroadcastDto`: everything but the caller's own votes, `null` after a clear that leaves none) to `{REALTIME_URL}/internal/boards/{boardId}/voting` with an HS256 token of one minute (issuer `elysion-business-backend`, audience `elysion-realtime`, signed with `INTERNAL_API_SECRET`). A missing `REALTIME_URL` is logged once and nothing is sent; a refusal or an unreachable service is logged, never fails the request (a client fetches the voting when it connects). A person's votes are counted per request, not under a lock: two simultaneous requests of one person at the limit may place one vote more.

## Board thumbnails

The picture on a board's card (#729). `PUT /boards/{id}/thumbnail` (the board's write role) takes a PNG of at most 512 KiB (`415` for another type, `400` for bytes that are no PNG, `413` over the limit), keeps it in the object store under `thumbnails/{boardId}.png` (outside the board's file prefix on purpose: the files of a board are counted and copied by that prefix) and sets `Board.ThumbnailUpdatedAt`, the version of the picture. `GET /boards/{id}/thumbnail` (the read role) answers the PNG with an `ETag` made of that timestamp (`304` for a browser that has it, without reading the store), `private, no-cache`, `nosniff` and a sandboxing CSP, or `404` when there is none. The board list and a board carry `thumbnailUpdatedAt` and `hasThumbnail`. Duplicating a board copies the picture; deleting a board deletes it.

## Elements (public API, #961)

`PUT /boards/{id}/elements` (replace) and `PATCH /boards/{id}/elements` (merge) with `{ elements: [...] }` (`application/json`, else
`415`) write the elements of a board for the public API (`Endpoints/BoardElementEndpoints.cs`). The write policy: editors and owners,
a viewer is `403`, a non-member `404`. The backend cannot decode the board, so it checks only that `elements` is a list (`400`) and has
the realtime service merge it into the live document (`IRealtimeElementWriter`, `HttpRealtimeElementWriter`: `POST
{REALTIME_URL}/internal/boards/{id}/elements` `{ mode, elements }`, the service token, 30 seconds), the path of a restore. It answers
`200 { changed, deleted }`; the service's `400` (a malformed element) is a validation problem with its reason, its `422` (and `413`)
a `422` problem with its reason, any other failure `503`. The realtime service's save raises `board.content.changed`.

## Snapshots

Built in #846 as decided in [ADR 0032](../adr/0032-board-snapshots.md); the restore and "open as new board" are #847. A snapshot is the board's stored Yjs
state, gzipped in the object store at `snapshots/{boardId}/{id}.yjs.gz` (outside the files prefix), with a row in `BoardSnapshots`
(`Id`, `BoardId` with cascade, `Name` up to 120 characters or null, `Kind` `Manual`, `Auto` or `BeforeRestore`, `CreatedBy` the
subject, `CreatedAt`, `SizeBytes` gzipped, `ElementCount` or null). The object is written first, the row second (`BoardSnapshotService`).

| Route                                                | Role               | Answer                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| ---------------------------------------------------- | ------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `GET /boards/{id}/snapshots`                         | read               | the versions newest first: `id`, `kind`, `name`, `author` (display name, null for an automatic one), `createdAt`, `sizeBytes`, `elementCount`                                                                                                                                                                                                                                                                                                   |
| `POST /boards/{id}/snapshots` `{ name? }`            | write              | `201` with the version; the bytes are the stored `BoardDocuments.State`, never the request; `400` for a name over 120 characters, `409` with no stored document or 100 saved versions already, `503` when the object store fails                                                                                                                                                                                                                |
| `PATCH /boards/{id}/snapshots/{sid}` `{ name }`      | write              | `200`; `400` for an empty name, `409` for an automatic version (only saved versions have names)                                                                                                                                                                                                                                                                                                                                                 |
| `DELETE /boards/{id}/snapshots/{sid}`                | administer (owner) | `204`; the row and the object go, `snapshot.deleted` is in the audit log in the same transaction                                                                                                                                                                                                                                                                                                                                                |
| `POST /boards/{id}/snapshots/{sid}/restore`          | administer (owner) | `200 { before }`: first keeps the current state (after asking the realtime service to save) as `BeforeRestore` "Before restore", then calls the realtime service's `POST /internal/boards/{id}/restore` `{ snapshotId, by, at }`; `snapshot.restored` is in the audit log (board, snapshot, person) once the board is restored; `410` for a missing object, `503` when the object store or the realtime service fails (nothing is audited then) |
| `POST /boards/{id}/snapshots/{sid}/copy`             | read               | "Open as new board": `201` with a board of the caller named "&lt;board&gt; (&lt;version name or UTC time&gt;)", the version's state as its document and the source's images copied (the versions are not); `409` over the board quota, `410` for a missing object                                                                                                                                                                               |
| `GET /internal/boards/{id}/snapshots/{sid}/document` | service token      | the ungzipped state of a version, for the realtime service to restore it                                                                                                                                                                                                                                                                                                                                                                        |
| `GET /boards/{id}/snapshots/{sid}/document`          | read               | the ungzipped Yjs state (`application/octet-stream`), for the preview picture and for opening a version as a new board; `410` when the object is missing                                                                                                                                                                                                                                                                                        |

**Automatic versions** are made by the backend when the realtime service saves (`PUT /internal/boards/{id}/document`, no new call
from the realtime service): the state that is about to be overwritten is kept when the board's newest snapshot is an hour old (or
there is none) and the incoming state differs from the stored one, and always when the save carries `X-Elysion-Save-Reason:
compaction`. The save may carry `X-Elysion-Element-Count` (the backend cannot decode Yjs), which is stored as `ElementCount`. A
save with a stale version, or of a board id that is no UUID, makes none, and a failure to make one is logged and never fails the
save. Automatic and `BeforeRestore` snapshots are kept 30 days and at most 50 per board (the oldest go first); saved ones until
deleted, at most 100 per board. `SnapshotCleanupService` runs at 03:41 UTC: it removes the expired ones and the objects under
`snapshots/` that have no row. Deleting a board deletes its rows (cascade) and `snapshots/{boardId}/`. There is no byte quota
(#777 counts boards): the caps and the 8 MiB document limit bound a board. "Save version" first calls `IRealtimeBoardSaver` (`HttpRealtimeBoardSaver`): `POST {REALTIME_URL}/internal/boards/{boardId}/save` with
the same one-minute service token as the voting news (`RealtimeServiceToken`), 5 s timeout. The call answers `Saved` (success; also a board that is not open or unchanged, so the stored
state is current), `NotConfigured` (no `REALTIME_URL`) or `Failed` (a refusal, which includes a failed store save of the realtime
service, an unreachable service or a timeout; logged without token or URL). "Save version" is best effort and snapshots the stored
state whatever the answer. The restore is not: `POST .../snapshots/{snapshotId}/restore` answers `503` (problem details) before
anything is kept or restored when the answer is not `Saved` (without a realtime service the restore cannot run anyway), because a
stale "Before restore" could not bring back the live edits the restore overwrites. After `Saved`, a board with no stored document is
empty and the restore proceeds with no "Before restore".

## Public API and webhooks

[ADR 0033](../adr/0033-public-api-tokens-and-webhooks.md). The authentication (personal access tokens and integrations) is in
"Authentication" above (#851). The routes of the public API are the BFF's ([bff.md](bff.md), "Public API"): they call the
endpoints of this service as the caller, so a token never sees more than its owner. One endpoint is there for them (#852):
`GET /boards/{id}/document` (`BoardDocumentEndpoints.ReadForMember`, `BoardPolicies.Read`) answers the stored Yjs state of the board
(`application/octet-stream`, the version as `ETag`), `204` for a board that was never saved and `404` without a role, so that the BFF
can decode the elements; it is read-only, saves stay with the realtime service's internal route. Webhooks (#853) are in "Webhooks" below.

**Personal access tokens** (`AccessToken`, migration `AddAccessTokens`, which also adds `Users.IsIntegration`; `AccessTokenEndpoints`):
`Id`, `OwnerId` (cascade with the person), `Name` (1 to 100 characters), `Prefix` (the first 12 characters of the secret: `elp_` and
eight), `Hash` (lower-case hex SHA-256, unique), `Scopes` (space-separated, known ones only), `CreatedAt`, `LastUsedAt`, `ExpiresAt`,
`RevokedAt`. The secret is `elp_` and 43 characters of `[0-9A-Za-z]` (`AccessTokenSecrets`); it is in the answer to its creation and
nowhere else.

| Call                                                    | Answer                                                                                                                                                                                                                                                                                                                      |
| ------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `POST /access-tokens` `{ name, scopes, expiresInDays }` | `201 { id, name, prefix, scopes, createdAt, lastUsedAt, expiresAt, token }`; `400` (`errors.name`, `errors.scopes`, `errors.expiresInDays`) for a name that is empty or over 100 characters, no scope or an unknown one, or a lifetime outside 1 to 365 days; `409` with 50 active tokens (`AccessToken.MaxActivePerOwner`) |
| `GET /access-tokens`                                    | the caller's tokens that are not revoked, newest first, without the secret (expired ones are listed)                                                                                                                                                                                                                        |
| `DELETE /access-tokens/{id}`                            | `204` (also for one revoked already, which writes nothing); `404` for another person's or an unknown one                                                                                                                                                                                                                    |
| `GET /admin/access-tokens?query=`                       | the administrator role: every token, revoked ones too, newest first, paged, `{ id, name, prefix, scopes, owner: { id, displayName }, createdAt, lastUsedAt, expiresAt, revokedAt }`; `query` finds by name, prefix or owner                                                                                                 |
| `DELETE /admin/access-tokens/{id}`                      | the administrator role: revokes anybody's token, `204`; `404`                                                                                                                                                                                                                                                               |
| `GET /me/credential`                                    | any authenticated caller: `{ userId, displayName, kind, tokenId, scopes }` (see "Authentication")                                                                                                                                                                                                                           |

The token routes need a **person signed in with Keycloak**: a request made with a personal access token or by an integration is `403`,
so a leaked token cannot make its own successor. Making and revoking a token are in the audit log.

## Webhooks

[ADR 0033](../adr/0033-public-api-tokens-and-webhooks.md), [webhooks.md](../webhooks.md) (#853): the events, the payload and the signature
as a receiver sees them.

**Data** (migration `AddWebhooks`). `WebhookEndpoint`: `Id`, `BoardId` (null: every board), `Url` (at most 2000), `Events` (space-separated,
the order of `WebhookEventTypes.All`; empty: all), `Secret` (`whsec_` and 43 characters, kept as it is: signing needs it), `CreatedById`,
`CreatedAt`, `DisabledAt`, `DisabledReason`, `FailingSince` (the first failure since the last success). It has **no foreign key to the board**:
a board's endpoints outlive it until its `board.deleted` is delivered; the worker then removes them (`RemoveOrphansAsync`, every ten
minutes). `WebhookDelivery` is the **outbox**: `EndpointId` (cascade), `EventId`, `EventType`, `BoardId`, `Payload` (the JSON body as it is
posted), `Status` (`Pending`, `Succeeded`, `Failed`), `Attempts`, `CreatedAt`, `NextAttemptAt`, `LastAttemptAt`, `ResponseStatus`,
`DurationMs`, `Error` (a few words, never the URL), `LeaseUntil` and `LeaseToken` (a concurrency token).

**Events** (`IWebhookEvents`, `WebhookEvents`). Like the audit log it only **stages** the deliveries (one per switched-on endpoint of the
board or of the instance that subscribed to the event) on the request's unit of work, so they are committed with the change; a refused
or failed change stages nothing that is saved. Raised by `BoardEndpoints` (created, renamed when the name changes, duplicated as
created, deleted), `BoardSnapshotEndpoints` (a version opened as a new board is created), `BoardMemberService` (added, role changed when
it changes, removed), `InvitationService` (a board link accepted: added, or role changed, with the person who joined as the actor),
`BoardSnapshotService.StoreAsync` (`snapshot.created` for a `Manual` version only) and `PUT /internal/boards/{id}/document`
(`board.content.changed`: staged before `SaveAsync`, which commits it with the document; not for a compaction save, not when one was
staged for the board in the last minute, `actorId` null; a refused save clears it). The payload is `{ id, type, occurredAt, boardId,
actorId, data }`; `data` holds names, roles, ids and a version, never content.

**Delivery** (`WebhookDeliveryService`, a hosted service on every instance, every 2 s). A pass lists up to 20 due rows (`Pending`,
`NextAttemptAt` reached, no live lease, a switched-on endpoint), oldest `NextAttemptAt` first, with a **cap of 5 rows per endpoint**
(`BatchPerEndpoint`): first the oldest 5 due rows of each endpoint compete for the places, then places still free are filled with the
oldest due rows left, so one busy endpoint cannot hold back the others and still gets a full batch when it is alone. It takes each with
a lease of two minutes (`TryLeaseAsync`: a new `LeaseToken` saved at once; an instance that saw the same row gets a concurrency conflict
and leaves it), sends them in parallel (`IWebhookSender`), then writes the outcomes: `2xx` is `Succeeded` and ends the endpoint's
failing period; anything else is tried again after `Backoff` (30 s, doubling, at most an hour) until the delivery is 24 hours old
(`Failed`), and when the endpoint has failed for 24 hours it is switched off with the reason and the last error, and what still waits
for it fails. Switching an endpoint off by hand (`PATCH` with `enabled: false`) fails what waits for it in the same transaction, with a
new `LeaseToken` so that an instance sending one right now cannot save its outcome over it; a test event or a "send again" for a
switched-off endpoint is refused (`409`). A row whose instance died is taken again when its lease ends. After a pass each touched
endpoint keeps its newest 50 deliveries (pending ones are never removed; only the rows to remove are read), and
`elysion_webhook_outbox_pending` (gauge) and `elysion_webhook_delivery_attempts_total{outcome}` are updated (alert
`WebhookOutboxGrowing`).

**Sending** (`WebhookSender`, a typed `HttpClient` on `WebhookHttpHandler`): `POST` with the payload, `Elysion-Event`, `Elysion-Event-Id`,
`Elysion-Delivery` and `Elysion-Signature: t=<unix seconds>,v1=<hex HMAC-SHA256 of "<t>.<body>">` (`WebhookSecrets.Sign`), a timeout of
10 s, the answer's body unread. The handler's `ConnectCallback` resolves the host (`IWebhookHostResolver`), keeps the addresses
`WebhookAddressPolicy` allows (unless `WEBHOOKS_ALLOW_PRIVATE_NETWORKS`) and connects to one of them; no redirects, no proxy, no cookies.
Logs name the endpoint id and the host, never the path, the query, a header or the secret.

| Call                                                                                   | Answer                                                                                                                                                                                                                             |
| -------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `GET /boards/{id}/webhooks`                                                            | `BoardPolicies.Administer`: the board's endpoints, oldest first, `{ id, boardId, url, events, enabled, disabledAt, disabledReason, createdAt, secretPrefix }`                                                                      |
| `POST /boards/{id}/webhooks` `{ url, events }`                                         | `201` with the same and `secret`, once; `400` (`errors.url`: not absolute `https`, a user name or fragment, a refused address literal or `localhost`; `errors.events`: an unknown event); `409` with ten endpoints (`MaxPerBoard`) |
| `GET`, `PATCH { url?, events?, enabled? }`, `DELETE /boards/{id}/webhooks/{webhookId}` | the endpoint, changed (`enabled: true` clears the switch-off and the failing period; `false` switches it off "by a person"), `204`; `404` for an endpoint of another board                                                         |
| `POST /boards/{id}/webhooks/{webhookId}/test`                                          | `202` with a pending `webhook.test` delivery to this endpoint                                                                                                                                                                      |
| `GET /boards/{id}/webhooks/{webhookId}/deliveries`                                     | the last 50, newest first, `{ id, eventId, eventType, status, attempts, responseStatus, durationMs, error, createdAt, lastAttemptAt, nextAttemptAt }` (never the body)                                                             |
| `POST /boards/{id}/webhooks/{webhookId}/deliveries/{deliveryId}/redeliver`             | `202` with a new delivery of the same event (same `eventId` and body); `409` while the delivery is pending; `404`                                                                                                                  |
| `/admin/webhooks...`                                                                   | the same for the instance-wide endpoints (`BoardId` null), `AdminPolicies.InstanceAdminister`                                                                                                                                      |

Creating and deleting an endpoint and changing its URL are in the audit log (`webhook.created`, `webhook.deleted`, `webhook.url-changed`, with the host).
