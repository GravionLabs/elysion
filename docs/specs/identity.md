# Identity and the token flow

How a person signs in and how that identity reaches every service, in one place. The decision to use Keycloak
and to keep services as pure token validators is [ADR 0014](../adr/0014-keycloak-identity-provider.md); this
document fixes the flow, the WS token and the configuration names that the identity PBIs build against: #116,
#114 to #117 (Feature #20 and #96), #119 and #120 (Feature #13), #121 (Feature #8), #122 and #303 (Feature
#18), #306 and #312 (Feature #97).

## The flow

```mermaid
sequenceDiagram
    autonumber
    participant B as Browser (Angular shell + canvas)
    participant K as Keycloak
    participant T as Traefik
    participant F as BFF
    participant D as Business backend
    participant R as Realtime (/yjs)

    B->>K: authorization code flow with PKCE (client elysion-frontend)
    K-->>B: access token (JWT, short-lived) + refresh token
    B->>T: GET /api/boards, Authorization: Bearer access token
    T->>F: forwardAuth: GET /api/auth/verify (same headers)
    F-->>T: 200 + X-Auth-User-Id, X-Auth-User-Email (or 401)
    T->>F: the original request, now with the user headers
    F->>D: the call, Authorization: Bearer access token
    D-->>F: data (D validates the JWT and the board role itself)
    B->>T: POST /api/realtime/token {boardId}, Bearer access token
    T->>F: forwardAuth, then the request
    F->>D: may this user open the board, as what?
    D-->>F: role (owner, editor or viewer)
    F-->>B: WS token (HS256, about 60 s, boardId + role)
    B->>R: WebSocket /yjs?board={id}&token=WS token
    R->>R: verify signature, expiry and boardId; role decides read-only
    R-->>B: sync (or a close with 4401 / 4403)
```

1. **The browser logs in against Keycloak** with the authorization code flow and PKCE (public client
   `elysion-frontend`). No service ever sees a password. The shell keeps the access token in memory and
   refreshes it with the refresh token (#306).
2. **Every `/api/*` call carries `Authorization: Bearer <access token>`.** Traefik asks the BFF whether the
   token is valid before the request goes on (below); the BFF forwards the same header to the business
   backend, which validates the JWT again and enforces membership and roles (#116, #117). A token is checked
   by every service that acts on it, none trusts a header set by another.
3. **The BFF exchanges the access token for a board-scoped WS token** (`POST /api/realtime/token` with `{ "boardId": "..." }`, #120; it answers `{ token, expiresAt, serverTime }`; `serverTime`, the BFF's time in epoch milliseconds, is for the shared timer and is not part of the token).
   The BFF, not the gateway, issues it: ADR 0001 already gives token exchange for the WebSocket handshake to the
   BFF, and the BFF is the service that can ask the business backend for the user's role on that board.
4. **The realtime service validates the WS token at the handshake** (#122) and uses the role to refuse updates
   from viewers (#303). It never talks to Keycloak and never sees the access token.

## Edge: forwardAuth, not a Traefik JWT middleware

**Traefik's open-source edition has no JWT-validating middleware** (that is part of the commercial Traefik
Hub). Do not look for one and do not write one in Traefik's config. The edge validates with the
[`forwardAuth`](https://doc.traefik.io/traefik/middlewares/http/forwardauth/) middleware: for each request on a
protected router Traefik calls the BFF's verify endpoint with the request's headers, passes the request on
when the answer is `2xx` and returns the BFF's answer (`401`) otherwise.

- Verify endpoint: `GET /api/auth/verify` on the BFF (#119; under `/api` like the BFF's other routes). It validates
  the access token against Keycloak's JWKS (signature, `iss`, `aud`, expiry) and answers `200` with `X-Auth-User-Id`
  (the `sub` claim) and `X-Auth-User-Email`, or `401`. The middleware lists these in `authResponseHeaders` so they reach the BFF's route handlers.
- Protected: the `/api` router (#121). Public: `/` (the Angular app, which must load to start the login),
  `/health` and `/health/ready` of each service, and `/yjs`: a WebSocket upgrade carries the WS token in its URL and the realtime
  service checks it itself, so the edge does not need to.
- The verify endpoint sits behind the same `/api` route as the rest of the BFF, so it is reachable from outside too;
  that is harmless: it only ever answers about the caller's own token.

## The WS token

The contract below lives in code as well: `packages/shared-types` (`@elysion/shared-types`, compiled to plain JS and `.d.ts`) exports the claims type, the issuer, audience and algorithm constants, the roles and the close codes, and both the BFF and the realtime service import it, so the two cannot drift.

**Issuing** (`POST /api/realtime/token`, BFF): the caller must be signed in, and the BFF asks the business backend for the caller's role on the board (`GET /boards/{id}/membership/me`, with the caller's own access token). **No role is `403`**; a board that does not exist and a board the caller may not see look the same, and an id that is not a stored board's UUID is `403` without asking anybody. A token is never minted merely because the caller is authenticated. The backend's `Owner`, `Editor` and `Viewer` become `owner`, `editor` and `viewer` in the token.

A short-lived JWT, signed by the BFF and verified by the realtime service with a shared secret.

| Part         | Value                                                                                                            |
| ------------ | ---------------------------------------------------------------------------------------------------------------- |
| Algorithm    | HS256, with `WS_TOKEN_SECRET` shared by BFF and realtime (at least 32 random bytes). No Keycloak key is involved |
| `iss`        | `elysion-bff`                                                                                                    |
| `aud`        | `elysion-realtime`                                                                                               |
| `sub`        | the user's id: the access token's `sub`                                                                          |
| `boardId`    | the board the token opens, exactly the id used in `?board=`                                                      |
| `role`       | `owner`, `editor` or `viewer`, as the business backend answered; a viewer is read-only (#303)                    |
| `jti`        | a random id; the token opens one socket (below)                                                                  |
| `iat`, `exp` | issued-at and expiry; the lifetime is `WS_TOKEN_TTL_SECONDS`, 60 by default                                      |

- **Transport:** a query parameter, `wss://<host>/yjs?board=<id>&token=<jwt>`. `@nestjs/platform-ws` gives a
  gateway no access to headers during the handshake, and the board id already travels in the URL. Because a URL
  can end up in logs, the token is short-lived and only good for one board; nothing else is in it.
- **Checked at the handshake, and again while the socket is open (#772).** An open connection outlives its token, so
  the realtime service asks the business backend every `MEMBERSHIP_RECHECK_MS` (15 s by default, `0` is off) what role
  each person has on each board of the instance (`GET /internal/boards/{id}/access?sub=`, the service token of
  ADR 0017, one call per person and board however many sockets they have). **No role any more** (removed, the board
  deleted): the person's sockets are closed with `4403`, and the client's reconnect asks the BFF for a new token and
  is told no. **Another role:** it applies to the open sockets at once (a viewer's writes are dropped from then on).
  **The backend cannot be reached:** nothing changes and the next round tries again. So a revoked membership ends
  within the interval, not at the next reconnect.
- **Single-use.** A token has a `jti`; the realtime service remembers it in Valkey (`elysion:wsjti:<jti>`, `SET NX`
  for the rest of the token's life) and refuses a second socket with the same token (`4401`). A token without a
  `jti` (an older BFF) is not checked; with Valkey unreachable the token is let in and the failure is logged.
- **Refusal:** the gateway closes the socket right after the upgrade with code `4401` (missing, malformed,
  expired or wrongly signed token) or `4403` (the token is valid but for another board). The canvas reports
  that as the element's `error` event; it does not retry with the same token.
- **Fail closed:** the realtime service does not start without `WS_TOKEN_SECRET` (at least 32 characters), so a
  missing setting can never leave the gateway open. Every connection needs a token.

The shell hands the token to the canvas through the element's `tokenProvider` property (#312, ADR 0010): the canvas asks it before every connection, the shell answers by calling `POST /api/realtime/token`.

## Configuration names

One table for every downstream PBI. Services read these from the environment; a missing required one stops
the service at startup with a clear message (the BFF's config module is #118).

| Variable                                                                                                                                                     | Used by                                       | Meaning                                                                                                                                                                                                                                                                                                                                                         |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------ | --------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `OIDC_ISSUER_URL`                                                                                                                                            | BFF, business backend                         | The issuer the access tokens carry: `http://localhost:8081/realms/elysion` in development. Tokens with another `iss` are refused                                                                                                                                                                                                                                |
| `OIDC_AUDIENCE`                                                                                                                                              | BFF, business backend                         | The audience a token must contain: `elysion-bff`. The realm gets an audience mapper for it on `elysion-frontend` in the first PBI that validates (#116)                                                                                                                                                                                                         |
| `KEYCLOAK_REALM`                                                                                                                                             | compose, scripts, realm tooling               | The realm name, `elysion`. Services only need `OIDC_ISSUER_URL`                                                                                                                                                                                                                                                                                                 |
| `WS_TOKEN_SECRET`                                                                                                                                            | BFF (signs), realtime (verifies)              | The HS256 secret of the WS token, at least 32 random bytes, identical in both. A development default lives in the compose file, never in production                                                                                                                                                                                                             |
| `INTERNAL_API_SECRET`                                                                                                                                        | realtime (signs), business backend (verifies) | HS256 secret of the service token for the internal document API (ADR 0017), at least 32 characters, identical in both, never the value of `WS_TOKEN_SECRET`. Required: neither service starts without it                                                                                                                                                        |
| `WS_TOKEN_TTL_SECONDS`                                                                                                                                       | BFF                                           | Lifetime of a WS token, `60` by default                                                                                                                                                                                                                                                                                                                         |
| `OIDC_GROUPS_CLAIM`                                                                                                                                          | business backend (optional)                   | The multi-valued claim that carries the person's groups, default `groups` (ADR 0027). Empty switches the sync of group memberships off; the claim missing from a token means "no linked groups" while it is set                                                                                                                                                 |
| `OIDC_JWKS_URI`                                                                                                                                              | BFF, business backend (optional)              | Where to fetch the signing keys; default `<OIDC_ISSUER_URL>/protocol/openid-connect/certs`. Needed inside the compose network, where Keycloak is `http://keycloak:8080` but the issuer in the tokens is `http://localhost:8081/...`                                                                                                                             |
| `OIDC_ROLES_CLAIM`                                                                                                                                           | business backend (proposed)                   | Where the realm roles are in the token: `realm_access.roles`                                                                                                                                                                                                                                                                                                    |
| `OIDC_ADMIN_ROLE`                                                                                                                                            | business backend, BFF (optional)              | The realm role (an entry of `realm_access.roles`) that makes a person an administrator of the instance, default `elysion-admin` ([ADR 0027](../adr/0027-enterprise-sign-in-groups-and-administration.md)). Empty: nobody is one. It opens `/admin` and nothing else, and gives no role on a board or a room. The BFF reads it only to answer `GET /api/auth/me` |
| `ENTRA_ENABLED`, `ENTRA_CLIENT_ID`, `ENTRA_CLIENT_SECRET`, `ENTRA_ISSUER_URL`, `ENTRA_AUTH_URL`, `ENTRA_TOKEN_URL`, `ENTRA_JWKS_URL`, `ENTRA_ADMIN_GROUP_ID` | Keycloak, realm import (compose)              | The identity provider `microsoft` and the group whose members become administrators; see "Enterprise sign-in" below. The secret is never committed                                                                                                                                                                                                              |

The access token's audience is added by an audience mapper on `elysion-frontend` in the realm file (`aud: elysion-bff`); the business backend checks it (#116).

The last row is the one trap of the setup: the _issuer_ is a name inside the token and has to match what the
browser used, the _JWKS address_ is where a service can actually reach Keycloak. In the containers they differ,
so the services must not derive the key address from the issuer there.

## Enterprise sign-in

Decided in [ADR 0027](../adr/0027-enterprise-sign-in-groups-and-administration.md) (accepted), built by Epic #636; the identity provider and the stand-in
exist (#639), the groups and the administrator in the services come with #647 and #656. Entra ID is an OpenID Connect identity provider of the realm
`elysion` (**identity brokering**): the services keep validating Keycloak's tokens, and a second realm `entra-stub` plays Entra in development and in the
browser tests. Groups come from the token's `groups` claim (object ids) into local and linked groups; the administrator is the realm role `elysion-admin`
and gets no role on any board. **Claims are as of the person's last brokered login**: Keycloak does not ask Entra again when it refreshes a token, so a
change in Entra reaches Elysion within the realm's SSO session maximum, **8 hours** (`ssoSessionMaxLifespan: 28800` in the realm file).

**In the realm file** (`infra/keycloak/realm-elysion.json`): the identity provider `microsoft` (generic OpenID Connect, `syncMode` FORCE, switched off unless
`ENTRA_ENABLED` is `true`); the identity provider mappers `groups` (the claim `groups` into the user attribute `groups`) and `administrators` (members of
the group `ENTRA_ADMIN_GROUP_ID` get the realm role `elysion-admin`, re-evaluated at every login); a protocol mapper `groups` on `elysion-frontend` that
puts the attribute into the **access token** as the multi-valued claim `groups`; the realm role `elysion-admin` (the development user `dev` has it); and
the first-login flow `elysion first broker login`, which creates the Keycloak user or, when one with the same e-mail address exists, links the person to it
**only after they confirmed the link and signed in with that account's password** (`idp-confirm-link` and `idp-username-password-form`, #972: a silent
link would hand the company account to whoever made a local account with the address first, for example by sign-up from an invitation link). The provider
has `trustEmail`: use it only with an app registration for a **single tenant**, whose e-mail addresses the company controls. Keycloak substitutes the
`${ENTRA_...}` placeholders from its environment when it imports the file; an import only happens for a realm that does not exist, so a change needs a
fresh `keycloak` database (ADR 0014).

| Variable               | Read by                 | Meaning                                                                                                                                                       |
| ---------------------- | ----------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `ENTRA_ENABLED`        | Keycloak (realm import) | `true` shows "Microsoft" on the login page; `false` (the default of the realm file) hides the provider. The compose file defaults to `true` with the stand-in |
| `ENTRA_CLIENT_ID`      | Keycloak (realm import) | The application (client) id of the app registration; `elysion-broker` for the stand-in                                                                        |
| `ENTRA_CLIENT_SECRET`  | Keycloak (realm import) | A client secret of the app registration; never committed (the stand-in's is a development value)                                                              |
| `ENTRA_ISSUER_URL`     | Keycloak (realm import) | The issuer of the provider's ID tokens: `https://login.microsoftonline.com/<tenant id>/v2.0`                                                                  |
| `ENTRA_AUTH_URL`       | Keycloak (realm import) | The authorization endpoint the **browser** is sent to: `.../<tenant id>/oauth2/v2.0/authorize`                                                                |
| `ENTRA_TOKEN_URL`      | Keycloak (realm import) | The token endpoint Keycloak calls: `.../<tenant id>/oauth2/v2.0/token`                                                                                        |
| `ENTRA_JWKS_URL`       | Keycloak (realm import) | The signing keys: `.../<tenant id>/discovery/v2.0/keys`                                                                                                       |
| `ENTRA_ADMIN_GROUP_ID` | Keycloak (realm import) | The object id of the group whose members get `elysion-admin`                                                                                                  |

(The tenant id is part of the four URLs, so it has no variable of its own.) **The stand-in:** the realm `entra-stub` (`infra/keycloak/realm-entra-stub.json`,
imported from the same directory) has the confidential client `elysion-broker` (secret `elysion-broker-dev-secret`) and the people `erika` (groups Design
`11111111-1111-4111-8111-111111111111` and Admins `22222222-2222-4222-8222-222222222222`, so she is an administrator) and `emil` (Design); the password is the
name. Its `frontendUrl` is `http://localhost:8081`, so that the issuer in its tokens is the one the provider is configured with whichever address Keycloak
was called on: the browser follows `ENTRA_AUTH_URL` on `localhost:8081`, Keycloak itself calls the token and key endpoints at `keycloak:8080` (the same trap
as `OIDC_JWKS_URI`). The compose file defaults all `ENTRA_*` to these values, so `pnpm dev:infra` and `pnpm dev:stack` show "Microsoft" on the login page. The
stand-in cannot show Entra's own claim shapes (the overage pointer, `upn`, a missing `email`); those are checked once by hand against a real tenant.

**Deactivating a person** (#668). An administrator can switch a person off in Elysion (the admin Users page, `POST /admin/users/{id}/deactivate`): every request of theirs is refused with `403` (`account-deactivated`), they are not found by the people search and stay in member lists as "deactivated", and an open board connection ends at the realtime service's next membership check. **Elysion does not change Keycloak or Entra** (the one credential it has, the BFF's for sign-up, only ever creates people), so the account must also be **disabled at the identity provider**: Elysion's switch does not stop the person from signing in there or from using other applications, and the identity provider's switch alone leaves the person's Elysion access alive until their token and the realm's SSO session (8 hours) run out. Both together cut the person off at once and for good. What the person owned is handed over by an administrator (`POST /admin/boards/transfer`); until then it stays where it is.

**The shell and the person's name** (#644). With `AUTH_IDP_HINT` (the frontend container; Helm `oidc.idpHint`; the `idpHint` of `/auth-config.json`) the shell
adds `kc_idp_hint=<alias>` to the authorization request, and Keycloak forwards to that identity provider without showing its own page; empty means
Keycloak's page with the "Microsoft" button. **One name everywhere:** the shell (`displayNameOf` in `session.service.ts`) and the business backend
(`UserProvisioningService.DisplayNameOf`) use the same order: `preferred_username`, unless it looks like a brokered account (it contains `@` or is a GUID,
which is what Entra makes of it), then `name`; else `name`, `preferred_username`, `email`, `sub`. **Logging out** ends the Keycloak session as before and does
not log the person out of Entra ID (that would end their Office session); a second click on "Microsoft" does not ask for the password again. The identity
provider a person used is not shown in the user menu: it would need a Keycloak mapper for `identity_provider` and is not worth it yet.

## Sign-up from an invitation link

Decided in [ADR 0035](../adr/0035-sign-up-from-an-invitation-link.md) (Proposed), #957. The realm keeps **`registrationAllowed: false`**: Keycloak's own
registration page answers "registration not allowed" to everybody. A person without an account opens an invitation link (#734), chooses **Create an account**
on its page and sends name, address and password to the BFF's public `POST /api/sign-up`. The business backend reserves one account of the link (it must work,
and a link with a number of uses makes at most that many accounts); then the BFF creates the person through Keycloak's Admin REST API with the **service
account of its client `elysion-bff`**, which has the one client role `realm-management` / `manage-users` (in the development realm and in the release's
production realm, `scripts/build-realm.mjs` keeps that service-account user). The person then signs in on Keycloak's page and the link is used as for anybody.

- **E-mail verification follows the realm:** the account is made with `emailVerified: false`; with the realm's `verifyEmail` on, Keycloak asks for it at the
  first login (it needs the realm's SMTP settings); off, as in the development realm, it does not. Keycloak's password policy applies (the release's
  production realm: at least 8 characters, not the username or the address, and brute-force protection, #972).
- **Until it is verified the address is not the person's in Elysion** (#972): the business backend keeps no e-mail address of a token whose
  `email_verified` is `false` (`UserProvisioningService`). So an account made with somebody else's address is not found by "add a member by e-mail", does
  not adopt the directory's pending groups of that address (#667) and shows its name only. A token without the claim keeps today's trust in the address.
- **An address that has an account is refused** (`409`): a deactivated person (#668) or one disabled at Keycloak cannot make a second account with it.
- **The secret of `elysion-bff` can manage every user of the realm**: keep it like the other secrets. Without it sign-up is off (`503`); a deployment that
  signs in only through Entra ID leaves it unset.

| Variable                 | Read by | Meaning                                                                                                           |
| ------------------------ | ------- | ----------------------------------------------------------------------------------------------------------------- |
| `KEYCLOAK_URL`           | BFF     | Where the BFF reaches Keycloak, without `/realms`: `http://keycloak:8080` in compose. Required with the secret    |
| `KEYCLOAK_REALM`         | BFF     | The realm, `elysion` by default                                                                                   |
| `KEYCLOAK_CLIENT_ID`     | BFF     | The confidential client whose service account creates people, `elysion-bff` by default                            |
| `KEYCLOAK_CLIENT_SECRET` | BFF     | Its secret (`ELYSION_BFF_CLIENT_SECRET` of the realm import; `elysion-bff-dev-secret` in development); unset: off |

## Who does what

| Service          | Validates                                    | Decides                                                          |
| ---------------- | -------------------------------------------- | ---------------------------------------------------------------- |
| Keycloak         | the login                                    | who the user is; issues access and refresh tokens                |
| Traefik          | nothing itself; asks the BFF (`forwardAuth`) | whether `/api/*` requests get through                            |
| BFF              | the access token (`/api/auth/verify`)        | issues the WS token for a board the user may open                |
| Business backend | the access token (JWT bearer)                | users, board membership, roles and the policies on each endpoint |
| Realtime         | the WS token, at the handshake               | read-only for a viewer; closes with 4401 or 4403 otherwise       |

The business backend's `/internal/*` endpoints (used by the realtime service to store documents, ADR 0011) are not
routed at the edge, and they take only one credential: a **service token** the realtime service signs itself
([ADR 0017](../adr/0017-internal-api-authentication.md)). It is a JWT, HS256 with `INTERNAL_API_SECRET` (shared by the
realtime service and the business backend, at least 32 characters, never the value of `WS_TOKEN_SECRET`), issuer
`elysion-realtime`, audience `elysion-backend-internal`, valid for 60 seconds, made for every call; the backend checks it
with a second authentication scheme that only `/internal/*` uses. A user's Keycloak token does not open `/internal`, and
the service token opens nothing else. Keycloak is not involved, so persisting boards does not depend on it.
