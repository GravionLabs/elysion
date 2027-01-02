# The public API

Elysion has a versioned API for scripts and integrations at `/public/v1` ([ADR 0033](adr/0033-public-api-tokens-and-webhooks.md)). It is
not the API the browser uses (`/api`): it has its own route at the edge, without CORS, a rate limit per token (600 requests a minute) and a
body limit of 1 MiB. This page says how to get a token and make the first call, and what the API has; every route, with its scope, its
parameters and an example of each answer, is in the [reference](api/reference.mdx), made from the OpenAPI 3.1 document
[`openapi.v1.json`](api/openapi.v1.json) that the code generates.

An AI agent that should work with your boards does not need to call the API itself: the [MCP server](mcp.md) does, with the same token.

## The first call

1. In Elysion, open the menu under your name, **Access tokens**, and make a token with the scope **Read boards** (`boards:read`). Copy it:
   it is shown once.
2. Ask who you are, then list your boards:

```sh
TOKEN=elp_...   # the token you copied
curl -s -H "Authorization: Bearer $TOKEN" https://elysion.example.com/public/v1/me
# {"id":"…","name":"Ada","kind":"person","tokenId":"…","scopes":["boards:read"]}
curl -s -H "Authorization: Bearer $TOKEN" 'https://elysion.example.com/public/v1/boards?limit=10'
# {"items":[{"id":"0192f7a4-…","name":"Sprint 42 retro","createdAt":"2026-10-31T09:15:00Z","roomId":null}],"next":null}
```

On the development stack the address is `http://localhost`. To create and rename boards, make a token with `boards:write` as well:

```sh
BOARD=$(curl -s -H "Authorization: Bearer $TOKEN" -H 'Content-Type: application/json' -d '{"name":"From a script"}' \
  https://elysion.example.com/public/v1/boards | jq -r .id)
ETAG=$(curl -s -o /dev/null -D - -H "Authorization: Bearer $TOKEN" https://elysion.example.com/public/v1/boards/$BOARD \
  | awk 'tolower($1)=="etag:" {print $2}' | tr -d '\r')
curl -s -X PATCH -H "Authorization: Bearer $TOKEN" -H "If-Match: $ETAG" -H 'Content-Type: application/json' \
  -d '{"name":"Renamed by a script"}' https://elysion.example.com/public/v1/boards/$BOARD
curl -s -H "Authorization: Bearer $TOKEN" https://elysion.example.com/public/v1/boards/$BOARD/elements
# {"type":"excalidraw","version":2,"source":"elysion","elements":[],"appState":{},"files":{}}
```

With `templateId` the new board has the content of a template, see [A board from a template](#a-board-from-a-template).

## What v1 has

| Resource  | Routes (under `/public/v1`)                                                                                                                                                                                 | Scope                                                        |
| --------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------ |
| Caller    | `GET /me`                                                                                                                                                                                                   | none                                                         |
| Boards    | `GET /boards` (`?roomId=` for one room), `GET /boards/{id}`, `POST /boards`, `PATCH /boards/{id}`, `DELETE /boards/{id}`, `POST /boards/{id}/duplicate`                                                     | `boards:read` to read, `boards:write` to change              |
| Elements  | `GET /boards/{id}/elements`, `GET /boards/{id}/files/{fileId}`; `PUT`, `PATCH /boards/{id}/elements`                                                                                                        | `boards:read` to read, `boards:write` to write               |
| Rooms     | `GET /rooms`, `GET /rooms/{id}`                                                                                                                                                                             | `boards:read`                                                |
| Members   | `GET`, `POST /boards/{id}/members`, `PATCH`, `DELETE /boards/{id}/members/{userId}`; the same under `/rooms/{id}/members`                                                                                   | `boards:read` to list, `members:write` to change             |
| Snapshots | `GET /boards/{id}/snapshots`, `POST /boards/{id}/snapshots`, `GET /boards/{id}/snapshots/{snapshotId}`, `POST /boards/{id}/snapshots/{snapshotId}/restore`                                                  | `boards:read` to read, `snapshots:write` to save and restore |
| Templates | `GET /templates`, `GET /templates/{id}` (`?language=` for both)                                                                                                                                             | `boards:read`                                                |
| Webhooks  | `GET`, `POST /boards/{id}/webhooks`, `GET`, `PATCH`, `DELETE /boards/{id}/webhooks/{webhookId}`, `.../test`, `.../deliveries`, `.../redeliver`; the same under `/webhooks` for every board (administrators) | `webhooks:write`                                             |

- **The same rights as in the browser.** A token acts as its person (or integration) and never sees more: a board you are no member of is
  `404`, as if it did not exist; a viewer cannot rename (`403`); only owners delete a board and change its members.
- **Elements** are the board as an Excalidraw scene (the `.excalidraw` format, version 2): the live elements in drawing order, and the images
  as links (`files.<id>.url`, a route of the API that needs `boards:read`), never inline. It is the state of the last save, at most about 10
  seconds behind an open board. They are written with `boards:write`, see [Writing elements](#writing-elements).
- **Snapshots** (the versions of a board) can be listed, saved, read as JSON (the version and its scene, like the elements) and restored,
  see [Restoring a version](#restoring-a-version). **Renaming and deleting a version, and opening one as a new board, are not in v1**:
  they are in the browser only.
- **Templates** are the built-in ones and your own: a list without scenes, built-in ones first, then by name; `GET /templates/{id}`
  also has `scene`, an Excalidraw scene with its images inline (`files.<id>.dataURL`, so an answer can have several megabytes) and,
  when it has an agenda, `elysionAgenda`: `[{ "id", "title", "durationMin", "frameId" }]`, `frameId` the frame of the scene the item
  is about or `null`. `?language=en` (the default) or `de` is the language of the built-in ones and changes no other; another value
  is `400`. Another person's template is `404`. An integration has the built-in ones and its own. **Saving and deleting a template
  are not in v1.**
- **Webhooks** tell your service when a board changes instead of it asking: an owner registers a URL for a board's events, an
  administrator for every board's. The events, the payloads, the retries and how to check the `Elysion-Signature` are in
  [webhooks.md](webhooks.md).
- **Rename** needs `If-Match` with the `ETag` that `GET /boards/{id}` (or the last change) answered; `*` renames whatever the board is
  called now. Without it the answer is `428`, with an old one `412`.
- **Lists** come in pages: `?limit=` (1 to 200, default 50) and `?cursor=`, the `next` of the page before (`null` on the last page). A
  cursor is opaque; one that was not handed out is `400`.
- **Errors** are problem details (RFC 9457, `application/problem+json`): `{"type":"about:blank","title":"Not Found","status":404}`, with a
  `detail` where there is more to say and `code: "account-deactivated"` when the token's owner was deactivated. A `504` means that no answer came in time: the change may
  still be made, so read before you repeat it.
- **Rate limit:** 600 requests a minute per token (`PUBLIC_API_RATE_LIMIT_PER_MINUTE`). Every answer says how many are left
  (`RateLimit-Limit`, `RateLimit-Remaining`, `RateLimit-Reset` in seconds, `RateLimit-Policy`); over the limit the answer is `429` with
  `Retry-After`. The edge also limits each client address (1200 a minute) against floods.
- **Bodies** are JSON of at most 1 MiB (`413` above).
- **Versioning:** a breaking change is a `/public/v2`; v1 stays for at least six months after it and then answers with `Deprecation` and
  `Sunset` headers. From 1.0 on `/public/v1` changes only by additions: a client ignores fields it does not know and copes with
  new values ([ADR 0037](adr/0037-compatibility-promise-of-1-0.md)). A check proves it: every pull request compares
  [`openapi.v1.json`](api/openapi.v1.json) with the one of the last stable release and fails on a change that is not additive, naming the
  route and the field (`scripts/api-contract.mjs`). A break made on purpose, such as a security fix, is let through with a written reason.

## A board from a template

`POST /public/v1/boards` (scope `boards:write`) makes an empty board from a `name`. Three more fields are optional:

| Field        | Meaning                                                                                                                                                          |
| ------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `templateId` | A template of `GET /templates`: the board gets its elements, with the same ids and `customData`, and its agenda, with every item pending and linked to its frame |
| `language`   | `en` (the default) or `de`: the language of a built-in template; it changes no other                                                                             |
| `roomId`     | The room the board is made in. You need to be an editor or owner of the room, as in the browser                                                                  |

```sh
TEMPLATE=$(curl -s -H "Authorization: Bearer $TOKEN" https://elysion.example.com/public/v1/templates \
  | jq -r '.items[] | select(.name == "Sailboat retrospective") | .id')
curl -s -H "Authorization: Bearer $TOKEN" -H 'Content-Type: application/json' \
  -d "{\"name\":\"Sprint 42 retro\",\"templateId\":\"$TEMPLATE\",\"language\":\"de\"}" https://elysion.example.com/public/v1/boards
# {"id":"…","name":"Sprint 42 retro","createdAt":"…","roomId":null}
```

The content is stored before the answer: a `GET` of the elements right after it has them. Otherwise no board is made:

- `404`: no such template or room, or one you may not see. `403`: your role in the room is too low.
- `409`: you own as many boards as one person may; this also holds without a template.
- `422`: the template cannot become a board through the API. It has images or an element type that the API does not write
  ([Writing elements](#writing-elements)), or is too large (over 2 MiB, or over a limit of a board). `detail` has the reason.
- `503`: the content could not be written. Try again in a moment.

## Writing elements

With `boards:write`, editors and owners of a board change its elements; a viewer's token is refused (`403`) as a viewer is in the
browser. A write goes into the live board through the realtime service, the way a restored version does: everybody who has the board
open sees it at once, nobody's open copy can bring the old content back, and the board is stored before the answer, so a `GET` of the
elements right after it has the change. The store sends `board.content.changed` to the webhooks, as for an edit in the browser (at
most once a minute per board, [webhooks.md](webhooks.md)).

- **`PATCH /boards/{id}/elements`** adds, changes and deletes elements and leaves the others alone. An element with a new `id` is
  added (it needs its `type`); one with a known `id` changes only the fields it names; `"isDeleted": true` deletes it.
- **`PUT /boards/{id}/elements`** replaces the board: it gets exactly the elements of the body, each written whole, and every other
  element is deleted. An element the body has unchanged stays as it is. The body may be a scene as `GET` answers it.
- The body is `{"elements": [...]}` (the other fields of a scene are ignored); the answer says what changed:
  `{"changed": 1, "deleted": 0}`.
- **Elements** are Excalidraw's: an `id` (1 to 128 letters, digits, `-` or `_`) and a `type` of `rectangle`, `diamond`, `ellipse`,
  `arrow`, `line`, `freedraw`, `text`, `image` or `frame` that never changes. A field a new element leaves out gets Excalidraw's
  default (a dark stroke, no fill, `fontSize` 20 for text); one without `index` goes on top of the board. Elysion sets `version`,
  `versionNonce` and `updated` itself. An `image` must show a file the board already has (`fileId`): the API does not upload images.
  A malformed element, an unknown type, a link that runs a script or a bad `index` is `400`, with the element and the reason in
  `detail`; nothing is written then.
- **Names of fields** (the parts of a workshop template) are in an element's `customData.elysionSlot`, a text of 1 to 120 characters
  (the app's **Field name…**; anything that is not a text counts as no name). A `PATCH` replaces `customData` as a whole, so send
  the other keys of it that the element should keep. `"customData": null` removes all of them.
- **Meanings of fields** say what a field is for, the same in every language, in an element's `customData.elysionMeaning`
  (the app's **Meaning** in **Field name…**): `{ "kind": …, "part": …, "number": … }`. All values:

  | `kind`        | `part`                              |
  | ------------- | ----------------------------------- |
  | `action`      | `what`, `who`, `by-when`, `success` |
  | `past-action` | `what`, `who`, `status`, `effect`   |

  `number` is a whole number from 1 to 100; fields with the same kind and number belong together. Several elements may have the
  same kind, part and number. An element can have a name, a meaning, both or none. Anything else counts as no meaning; the app
  keeps it until somebody saves another meaning. Later versions may add kinds and parts, so skip what you do not know; the
  ones here are not renamed.

- **Limits** are those of a person in the browser: at most 20,000 elements on a board and a board of at most 8 MiB (`422`, nothing
  written), and the 1 MiB of every body (`413`).

```sh
curl -s -X PATCH -H "Authorization: Bearer $TOKEN" -H 'Content-Type: application/json' \
  -d '{"elements":[{"id":"note1","type":"text","x":100,"y":100,"text":"From a script"}]}' \
  https://elysion.example.com/public/v1/boards/$BOARD/elements
# {"changed":1,"deleted":0}
curl -s -X PATCH -H "Authorization: Bearer $TOKEN" -H 'Content-Type: application/json' \
  -d '{"elements":[{"id":"note1","x":300}]}' https://elysion.example.com/public/v1/boards/$BOARD/elements
# {"changed":1,"deleted":0}
```

## Restoring a version

`POST /public/v1/boards/{id}/snapshots/{snapshotId}/restore` (scope `snapshots:write`, no body) does what **Restore** in the History panel
does, and only an **owner** of the board may (an editor or a viewer gets `403`). The board as it is now is kept first as a version named
"Before restore" (restoring that one undoes the restore), then the version replaces the live board for everybody who has it open. The
answer is that "Before restore" version (`null` when the board had nothing stored yet):

```sh
VERSION=$(curl -s -H "Authorization: Bearer $TOKEN" https://elysion.example.com/public/v1/boards/$BOARD/snapshots \
  | jq -r '.items[0].id')
curl -s -X POST -H "Authorization: Bearer $TOKEN" \
  https://elysion.example.com/public/v1/boards/$BOARD/snapshots/$VERSION/restore
# {"before":{"id":"…","kind":"BeforeRestore","name":"Before restore","author":null,…}}
```

It has the same effects as the panel: the restore is in the audit log (`snapshot.restored`), and the changed board sends
`board.content.changed` to the webhooks when it is stored ([webhooks.md](webhooks.md)); the "Before restore" version sends no
`snapshot.created`. A version whose stored state is gone is `410`. When the realtime service or the object store is down the answer is
`503` and the board is not restored (a "Before restore" version may have been kept); try again. Restoring into a new board is not in v1.

## Who can call

A caller is one of three:

| Caller                  | Credential                                                     | Scopes                                  | Where it is accepted    |
| ----------------------- | -------------------------------------------------------------- | --------------------------------------- | ----------------------- |
| A script of a person    | A **personal access token** (`elp_...`) the person made        | The ones chosen when the token was made | `/public/v1` only       |
| An integration          | A **Keycloak token** of a service account (client credentials) | The `scope` of the token (see below)    | `/public/v1` only       |
| A person trying the API | The person's own Keycloak access token (the browser's)         | All of them                             | `/public/v1` and `/api` |

Whatever the credential, the caller sees and changes only what its person or integration may: the roles on boards and rooms decide, as in
the browser. A scope only narrows that.

## Scopes

| Scope             | Allows                                                                   |
| ----------------- | ------------------------------------------------------------------------ |
| `boards:read`     | Reading boards, rooms, members, versions and templates                   |
| `boards:write`    | Creating, renaming, duplicating, deleting boards, writing their elements |
| `members:write`   | Adding, changing and removing members                                    |
| `snapshots:write` | Saving and restoring versions of boards                                  |
| `webhooks:write`  | Registering and managing webhooks                                        |

A route that needs a scope the credential does not have answers `403`. An unknown, expired or revoked token is `401`.

## Personal access tokens

Make one in Elysion: the menu under your name, **Access tokens**. Give it a name (what it is for), the scopes it needs and an expiry (7, 30
or 90 days, or a year; a token never lives longer than a year). The token is shown **once**, right after it is made: copy it then. Elysion
keeps only a hash of it and its first twelve characters, which the list shows so you can tell your tokens apart.

```sh
TOKEN=elp_...   # the token you copied
curl -s -H "Authorization: Bearer $TOKEN" https://elysion.example.com/public/v1/me
# {"id":"…","name":"Ada","kind":"person","tokenId":"…","scopes":["boards:read"]}
```

- A token acts as you, within its scopes: it never sees a board you do not see.
- The list shows when each token was last used (written at most once a minute). Revoke a token you no longer use; a revoked token is
  refused within 30 seconds.
- A token cannot make, list or revoke tokens, and it is refused on the browser's API (`/api`, `401`).
- When an administrator deactivates you, your tokens stop working at once; administrators can also revoke any token
  (Administration, **Access tokens**).
- Tokens start with `elp_`, so secret scanners can find one that leaked ([Security](security.md#personal-access-tokens-and-secret-scanning)).

## Integrations (Keycloak service accounts)

An integration is a program that is not a person: a chat bot, a sync with a wiki. It authenticates with a client of its own in Keycloak,
made by a Keycloak administrator (Elysion has no administrator rights in Keycloak and does not make clients):

1. **Clients → Create client.** Client type OpenID Connect, a client id that names the integration (it becomes its name in Elysion, for
   example `wiki-sync`). Next: **Client authentication** on, **Service accounts roles** on, every other flow off. Save.
2. **Client scopes → Create client scope**, once per realm, for each scope of the table above: the name is the scope (`boards:read`, …),
   type None, protocol OpenID Connect, **Include in token scope** on.
3. In the new client, **Client scopes → Add client scope**: add the scopes the integration may ask for as **Optional**.
4. In the client, **Client scopes → `<client id>`-dedicated → Add mapper → By configuration → Audience**: name `audience-elysion-bff`,
   included client audience `elysion-bff`, **Add to access token** on. Without it the token is not meant for Elysion and is refused.
5. In the client, **Service accounts roles → Assign role**: the realm role `elysion-integration` (create it under **Realm roles** if the
   realm has none). **Do not leave it out:** without the role Elysion cannot tell the client from a person, so its token would be
   accepted on the browser's API as well and would have every scope.
6. **Credentials**: copy the client secret and give it to the integration.

The integration gets a token with the client-credentials grant, asking for the scopes it needs, and calls the API with it:

```sh
TOKEN=$(curl -s https://keycloak.example.com/realms/elysion/protocol/openid-connect/token \
  -d grant_type=client_credentials -d client_id=wiki-sync -d client_secret="$SECRET" \
  -d scope='boards:read' | jq -r .access_token)
curl -s -H "Authorization: Bearer $TOKEN" https://elysion.example.com/public/v1/me
# {"id":"…","name":"wiki-sync","kind":"integration","tokenId":null,"scopes":["boards:read"]}
```

- On its first call Elysion makes a user for the integration: no email, the client id as its name. It shows as **Integration** in the
  people search of the Share dialog and in Administration, **Users** ("Integrations").
- It has the **access of a member**: it sees only the boards and rooms it was added to, with the role it was given there. Add it like a
  person: Share, search for its name.
- Its token is accepted on `/public/v1` only; the browser's API refuses it (`403`).
- To stop it, deactivate it in Administration, **Users** (its next call is refused), or disable the client in Keycloak.

The development realm (`infra/keycloak`) has an example: the client `elysion-integration-example` with the secret
`elysion-integration-example-dev-secret` and the five scopes as optional scopes. It is for development only: the production realm
(`realm-elysion.production.json`, built by `scripts/build-realm.mjs`) leaves out every client whose id ends in `-example`, so create your own client there.

```sh
curl -s http://localhost:8081/realms/elysion/protocol/openid-connect/token \
  -d grant_type=client_credentials -d client_id=elysion-integration-example \
  -d client_secret=elysion-integration-example-dev-secret -d scope='boards:read'
```
