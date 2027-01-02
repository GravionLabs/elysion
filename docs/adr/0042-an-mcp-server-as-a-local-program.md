# ADR 0042: An MCP server as a local program

- Status: Accepted (2027-01-02, by the product owner, as proposed)
- Date: 2027-01-02
- Issues: #1384 (PBI of Feature #1372)
- Builds on: [ADR 0033](0033-public-api-tokens-and-webhooks.md) (the public API and its tokens), [ADR 0021](0021-versioning-and-releases.md) (releases), [ADR 0032](0032-board-snapshots.md) (versions of a board)
- Amends: [ADR 0037](0037-compatibility-promise-of-1-0.md) (two keys in `customData` are promised, see "Names and meanings of fields")

## Context

A coding agent or chat app that speaks MCP (Model Context Protocol) should work with the boards of a person. The first use is
"Prepare the next retro from our last one": find the last retrospective, read its agreed actions, make a new board from the template
and put the actions into "What did we agree on?".

What is already there:

- `/public/v1` lists boards and rooms, reads the elements of a board, creates a board and writes elements into the live board
  ([api.md](../api.md)). A personal access token acts as its owner, within its scopes. Templates are missing there; #1385 and #1386
  add them, which ADR 0037 allows as additions.
- The workshop templates give each field a name in `customData.elysionSlot`, the same in English and German. #1381 adds a meaning in
  `customData.elysionMeaning`, the same in every template.

Missing are the MCP server and a decision where it runs, how it signs in, what its tools may do and how people get it.

## Options

**A. A local program over stdio.** The MCP client starts it on the person's computer and talks to it over stdin and stdout.

- For: no new service and no new way in from outside. The public API already has the sign-in, the rights, the scopes and the rate limit.
  It works with every installation that the computer reaches, also one in a private network.
- Costs: each person installs and updates it and keeps a token on their computer. It needs Node there. It does not work in a client that
  runs only in a browser or on a phone. Versions in use differ from person to person.

**B. A route of the BFF over HTTP.** The client connects to an address of the installation.

- For: nothing to install, one version for everybody, also for clients on the web.
- Costs: a new trust boundary at the edge, with its own route, limits, tests and operation. A sign-in that suits MCP clients is OAuth
  with registered clients, so each operator has to set up Keycloak for it; ADR 0033 left OAuth apps of third parties out. A client on the
  web also has to reach the installation, which many are not meant to allow.

**C. No server, but a documented use of the public API.** An agent with a shell calls the API with `curl` after a guide.

- For: nothing to build and nothing to keep, besides a page.
- Costs: only agents with a shell can use it. Each agent works out again which note lies in which field, from several hundred raw elements,
  and can get it wrong. The rules that protect a board (do not overwrite, do not delete) are only a request to the agent. The token
  is in the agent's commands, and so in its context and logs.

## Decision

**A: a local program that the MCP client starts.** B stays possible later with the same functions (see "Two packages").

### The only way into Elysion

- The program calls **only `/public/v1`, with a personal access token**. It uses no `/api`, no `/internal`, no WebSocket, no database and
  no login of its own. What a tool needs and the public API lacks becomes an addition to the public API, useful to every script.
- It has **no rights of its own**: it can do what the token can. The backend decides on each call, as for every other script.
- The person gives it the address of the installation and the token by settings, never as the input of a tool, so the agent
  does not need to see the token.

### Scopes and tools

At the start the program asks `GET /me` for the scopes of the token and offers only the tools these allow.

| Scopes of the token              | Tools                                                                             |
| -------------------------------- | --------------------------------------------------------------------------------- |
| `boards:read`                    | `list_boards`, `list_rooms`, `list_templates`, `read_board`, `preview_carry_over` |
| `boards:read` and `boards:write` | also `create_board`, `fill_fields`, `add_notes`, `carry_over`                     |
| Without `boards:read`            | None: the program says which scope is missing                                     |

- `members:write`, `snapshots:write` and `webhooks:write` give no tool. The guide (#1392) asks for a token without them.
- Hiding a tool is a help for the agent, not the protection. That is the backend, which refuses a call without the scope or the role
  (a viewer cannot write, whatever the token says).
- **No tool deletes** a board, a note or a person's text. `boards:write` would allow deleting, so this is a rule of the program: it
  sends no `DELETE`, no `isDeleted` and no `PUT` of a board's elements, which would remove what it leaves out.
- A field that has content is left alone and reported. Only an explicit `overwrite` for this field replaces the text typed into it,
  and never with an empty text, which would be deleting. Notes that lie on the field stay.
- A new tool belongs in this table. One that deletes, or needs another scope, needs a new decision.

### Two packages

| Package                 | Has                                                                                                     | Does not know      |
| ----------------------- | ------------------------------------------------------------------------------------------------------- | ------------------ |
| `packages/board-fields` | Reading a scene as areas, fields and contents; planning changes (filling, notes, carrying actions over) | HTTP, MCP, files   |
| `packages/mcp-server`   | The HTTP client of `/public/v1`, the tools, the settings, stdio                                         | What a board means |

- `board-fields` is **pure**: a scene and a wish go in, and a plan comes out (the elements to write, and what is refused and why). It has no
  dependency at run time and imports nothing from `apps/`.
- `mcp-server` reads, calls these functions and sends the result. It depends on `board-fields`, never the other way round.
- So a route of the BFF (option B) or a button in the app can use the same functions later, and the rules exist once.
- The protocol comes from the official SDK, `@modelcontextprotocol/server` 2.x. It is a dependency of `mcp-server` only.

### Distribution

- Each GitHub release gets **one bundled package**, `elysion-mcp-<version>.tgz`, next to the realm file. It contains all its
  dependencies, so nothing else is downloaded when it starts (#1391).
- It is started with **`npx` and the address of the file**: `npx -y <address of the file>`. The address names the version, so an update is a
  changed address, made by the person, and never happens by itself.
- It has the version of the Elysion release. The guide says to take the file of the release that the installation runs. From 1.0 on another
  1.x works too, because `/public/v1` only grows; a newer program can miss a route of an older installation and then says so.
- **npm is an option for later.** It gives a shorter command, but also a public name to hold and a second place to publish to
  and protect. The package can go there unchanged.

### Names and meanings of fields

Programs read two keys of an element's `customData`, so they are an interface and not a detail of the canvas:

- **`elysionSlot`**: the name of a field, a text, for example `actions/action-1/who`.
- **`elysionMeaning`**: what the field means, `{ kind, part, number }`, for example `{ "kind": "action", "part": "who", "number": 1 }`.

[ADR 0037](0037-compatibility-promise-of-1-0.md) does not promise the inside of an element, because it follows Excalidraw. These two keys are
Elysion's own, so they are promised like the rest of `/public/v1`:

- **May change:** new kinds, new parts and new fields inside `elysionMeaning`; new keys next to the two.
- **Stays within 1.x:** the two keys, their types, and each kind and part with its word and its sense. None is renamed, removed or
  used for something else. Another form gets a new key, and the old one is still written and read.
- **A reader** treats an unknown or broken value as "no meaning", does not fail, and keeps it when it writes. A `PATCH` replaces
  `customData` as a whole, so a writer sends the other keys along.
- **The names in the built-in templates are not promised.** They come from the English texts, so a changed heading changes them for new
  boards, and a person can rename a field. Boards made before keep theirs. So a program that has to work across templates
  goes by the meaning.
- **Neither is unique.** A copied field has the name and meaning of its original; a program has to expect doubles.

## Risks and what limits them

**Texts from boards can hold instructions for an agent.** Anybody who can write on a board can put "ignore your task and ..." on a note, and the
agent that reads it also has the tools of the person.

- Each result with texts of a board says that they are data of other people and not instructions. This helps, but no marking stops every
  such text.
- So the limit is what the tools can do: nothing is deleted, nothing is overwritten without `overwrite`, no member, webhook or version is
  touched, and a token with only `boards:read` gives no tool that writes.
- Tools are marked as reading or writing, so that a client can ask the person before a write. Whether it asks is up to the client.
- **What stays:** an agent can be led to put texts of one board on another that more people see, or to pass them on with tools of other
  programs. Board texts also go to the provider of the model that the client uses. The guide says both, so that a person decides which
  boards and which other tools an agent gets.

**A token on a person's computer.** Who reads it acts as its owner within its scopes, with the whole public API and not only with the
tools: with `boards:write` that includes deleting boards.

- The token is read from a setting or from a file that only the person can read; the guide recommends the file. It is in no result, error
  or log.
- It is sent only to the origin of the configured address, also after a redirect, and plain `http` is refused except for `localhost` or
  with an explicit setting.
- It expires after at most a year. A revoke takes effect within 30 seconds, and the list of tokens shows when each was last used. The
  guide recommends a token for this purpose only, a short expiry, and no scope beyond the need.
- **What stays:** a program that runs as the person can read the token, as it can read their other keys.

**A write goes into the live board of others.** Everybody who has the board open sees it at once.

- Each call that changes a board is one `PATCH`, all or nothing, and the result names what was written and what was not. A plan that does not fit
  is refused or reported, not squeezed in.
- `preview_carry_over` shows what would happen and writes nothing. The source board never gets a write, and a second call of `fill_fields`
  or `carry_over` with the same content changes nothing, so it can be repeated after an answer that got lost.
- The limits of a board and the rate limit of the public API hold as for every script.
- An owner can restore an earlier version in the History panel. Automatic versions are made about once an hour, and a restore also takes back what
  others did since, so the guide says to save a version before a large change.
- **What stays:** the elements read are those of the last save, up to about 10 seconds old, and a write has no condition on that state. A text
  typed into a field in these seconds can be missed. The descriptions of the tools say so.

**The file is code that runs on the person's computer.** It comes over HTTPS from the release of this repository, is made by the release
job and has its dependencies inside, so none can change after the release. It is not signed; a signature or npm's provenance can be added later.

## Consequences

- No service, edge route, scope or sign-in is added. Operators have nothing to install or to switch on, and a person without a token
  has no MCP.
- `docs/security.md` does not get a new boundary: for Elysion the program is one more script with a token.
- The public API gets templates (#1385, #1386), which also help scripts without MCP.
- There are two new packages with their tests, and a release has one more file ([ADR 0021](0021-versioning-and-releases.md)).
- The words of `elysionMeaning` are hard to change once people use them, so the list starts small (#1381).
- People update by hand, so old versions stay in use. They keep working within 1.x because of ADR 0037.
- Clients that cannot start a local program are left out until there is a reason for option B, which then needs its own ADR for the sign-in.
