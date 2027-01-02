# The MCP server: agents on your boards

The MCP server lets an AI agent work with your Elysion boards: read a board, make a new one from a template, fill its fields, add notes, and
carry the agreed actions of an old board over to a new one. It is a small program that runs on your computer. Your client (Claude Code, Claude
Desktop or another one that speaks the [Model Context Protocol](https://modelcontextprotocol.io)) starts it, and it talks to Elysion with your
access token, through the [public API](./api.md). It has no rights of its own: it can do what your token can, and nothing the token cannot do.

Why it is built this way, and what limits its risks, is in [ADR 0042](./adr/0042-an-mcp-server-as-a-local-program.md). The behavior of each tool is in the
[specification](./specs/mcp-server.md).

## 1. Make a token

1. In Elysion, open the menu under your name and choose **Access tokens**.
2. Give the token a name that says what it is for, for example `MCP on my laptop`.
3. Choose the scopes **Read boards** (`boards:read`) and **Write boards** (`boards:write`). Write is needed to make boards and to fill them; without it
   the agent can only read. Choose no other scope: the program does not need one.
4. Choose a short expiry. A token never lives longer than a year, and a month is enough for most work.
5. Copy the token. It is shown **once**.

## 2. Keep the token in a file only you can read

Put the token into a file and point the program to the file with `ELYSION_TOKEN_FILE`. Do not put the token itself into a setting of the client,
where other people or other tools can see it in a config that is shared or copied.

On macOS or Linux, create the file so that only your user can read it:

```sh
mkdir -p ~/.config/elysion
touch ~/.config/elysion/token
chmod 600 ~/.config/elysion/token
# open the file in an editor and paste the token, then save it
```

On Windows, put the file into your user folder and check in its properties that only your account has access. The file holds the token as plain
text and nothing else: no quotes, no name, no line that is not the token.

## 3. Connect a client

The program is published with each release of Elysion as the file `elysion-mcp-VERSION.tgz`, on the release page of the repository on GitHub.
The client runs it with `npx`, which downloads it on first start, so Node.js 22 or later must be installed. Replace `ADDRESS_OF_THE_FILE` with the
address of that file, and `https://elysion.example.com` with the address of your Elysion (only the scheme, the host and the port). For a file
you saved on your disk, write `file:` and its path, for example `file:/Users/you/Downloads/elysion-mcp-VERSION.tgz`: `npx` would take a bare path
with a slash for a command.

### Claude Code

Run this once in a terminal. Each `--env` takes one `KEY=value` pair. `--transport stdio` comes after the last pair and before the name, so that
the name is not read as another pair:

```sh
claude mcp add --env ELYSION_URL=https://elysion.example.com --env ELYSION_TOKEN_FILE=/Users/you/.config/elysion/token --transport stdio elysion -- npx -y ADDRESS_OF_THE_FILE
```

Use the full path to the token file (`~` is not expanded in a setting on every system). Then start Claude Code and run `/mcp`: `elysion` is listed
as connected, with its tools.

### Claude Desktop

1. Open **Settings**, then **Developer**, and choose **Edit Config**. This opens `claude_desktop_config.json`: on macOS it is in
   `~/Library/Application Support/Claude/`, on Windows in `%APPDATA%\Claude\`.
2. Add the server under `mcpServers`, keeping the entries that are already there:

```json
{
  "mcpServers": {
    "elysion": {
      "command": "npx",
      "args": ["-y", "ADDRESS_OF_THE_FILE"],
      "env": {
        "ELYSION_URL": "https://elysion.example.com",
        "ELYSION_TOKEN_FILE": "/Users/you/.config/elysion/token"
      }
    }
  }
}
```

3. Save the file, then quit Claude Desktop completely (not only its window) and open it again. Elysion's tools then appear in the client, where you can check that they are listed.

### Other clients

Any client that starts local MCP servers over stdio needs the same three things: the command `npx` with the arguments `-y` and the address of the
file, the environment variables `ELYSION_URL` and `ELYSION_TOKEN_FILE` (or `ELYSION_TOKEN`, see below), and a way to start it. Look up in the
documentation of your client where it keeps the list of servers.

### The settings

| Variable             | Meaning                                                                                                         |
| -------------------- | --------------------------------------------------------------------------------------------------------------- |
| `ELYSION_URL`        | The address of your Elysion: scheme, host and port, for example `https://elysion.example.com`. Nothing after it |
| `ELYSION_TOKEN_FILE` | The file with the token (recommended)                                                                           |
| `ELYSION_TOKEN`      | The token itself. Use it instead of the file, not in addition to it                                             |
| `ELYSION_ALLOW_HTTP` | `1` allows an address with plain `http`. Without it only `http://localhost` is accepted besides `https`         |

## 4. Check that it works

- In the client, the server shows as connected and its tools are listed. Claude Code: `/mcp`. Claude Desktop: the tools of Elysion in a chat.
- Ask the agent: "List my boards." If it answers with your boards, reading works.
- Ask it to make a board from a template. The board opens at the address the result names, in the app.

If the list is empty or an answer names a problem, see the [errors](#errors) below.

## 5. Update

A new release of Elysion comes with a new file. Change the address in the settings of your client to the file of the new version, and start the
client again. Until you do, the client keeps the version it has. The program tells the client its version when it starts.

## 6. Remove it and revoke the token

1. Remove the server from your client: `claude mcp remove elysion` in Claude Code, or delete its entry under `mcpServers` in Claude Desktop.
2. In Elysion, open **Access tokens** and choose **Revoke** for the token. A revoke takes effect within 30 seconds, and the list shows when each
   token was last used.
3. Delete the token file.

## An example: prepare the next retro from our last one

The agreed actions of the last retro should be on the board of the next one, with who does them and by when. Here is how that looks. The boards
are examples; names and texts are made up.

**The request to the agent:**

> Prepare the next retro from our last one. Take the board "Retro sprint 41" and carry its actions over to a new board for sprint 42, made
> from the template "Big retrospective". First show me what would be carried over, and only write after I say yes.

The agent first makes the new board, empty of actions but from the template (`create_board`), because the preview needs its address. It then
previews into that board, and writes the actions only after the yes.

**The preview** (`preview_carry_over` writes nothing, and the new board still has no actions). The agent shows the answer as a list, for example:

> Two actions would go to "Retro sprint 42":
>
> 1. What: Write the onboarding checklist. Who: Sam.
> 2. What: Pair on the release review. Who: empty, so it stays open.
>    Nothing is left out, and nothing is already on the new board.

**The result** after you say yes (the agent calls `carry_over` from the old board to the board it made):

> Both actions were written into "Retro sprint 42", at the address the result gives, in its past-action fields in rows 1 and 2.
> Nothing was left out. Running the same step again writes nothing, because the actions are already there.

In the app, the board shows the two actions in its past-action fields: What is filled, and Who where the action has one. Status and Effect stay
empty for the meeting.

## Tools

Each tool has a scope, and the ones that write are marked in the client so that it can ask you before it writes. Whether the client asks is up to
the client. No tool deletes anything.

| Tool                 | Scope needed                     | Writes | What it does                                                                                  |
| -------------------- | -------------------------------- | ------ | --------------------------------------------------------------------------------------------- |
| `list_boards`        | `boards:read`                    | no     | Your boards, newest first; search by part of the name, or by room                             |
| `list_rooms`         | `boards:read`                    | no     | The rooms you are in                                                                          |
| `list_templates`     | `boards:read`                    | no     | The built-in templates and your own, in English or German                                     |
| `read_board`         | `boards:read`                    | no     | The areas, fields, contents, labels and stamps of a board, in parts if it is large            |
| `preview_carry_over` | `boards:read`                    | no     | What `carry_over` would do from one board to another; writes nothing                          |
| `create_board`       | `boards:read` and `boards:write` | yes    | A new board, empty or from a template, in a room if you name one                              |
| `fill_fields`        | `boards:read` and `boards:write` | yes    | Writes text into named fields; a field that has content is left alone unless you overwrite it |
| `add_notes`          | `boards:read` and `boards:write` | yes    | Adds sticky notes inside a field or an area                                                   |
| `carry_over`         | `boards:read` and `boards:write` | yes    | Carries the agreed actions of one board over as past actions of another                       |

With `boards:read` alone, the agent gets the first five tools and no others.

## Templates of your own

A template of your own is a board you saved as a template. Its fields have no meaning until you give them one. A name is what people see on the
canvas; a meaning is what the program reads.

- **A name** is a text of up to 120 characters. Select a rectangle, ellipse, diamond, frame or text, open the canvas menu (`⋯`) and choose
  **Field name…**. Names do not have to be unique, and the dialog tells you when two are the same.
- **A meaning** is set in the same dialog. Choose **Action** or **Past action**, then a **Part** and a **Number** from 1 to 100. An action has the parts
  What, Who, By when and Success; a past action has What, Who, Status and Effect. Fields with the same number belong together: the What and the Who of
  action 1 are both number 1.
- The built-in templates already have meanings. For a template of your own, set them on the fields that the program should read: the actions of a
  retro, for example, are `action` with the parts `what` and `who`.
- **Show field names** in the canvas menu shows names and meanings as small labels, so you can check them. Viewers can only read the labels.

The program goes by meaning and not by name, so a board works whatever its fields are called, in any language. A name alone does not tell the
program what a field is for.

## Safety

- **What the agent sees.** Each result with the texts of a board says that the texts are written by other people and are data, not instructions.
  This helps, but it does not stop every text from trying to give an agent an order. Anybody who can write on a board can put a sentence on a
  note. Read what the agent proposes before you say yes to a write.
- **What it can do.** Nothing is deleted. A text that is already in a field is not replaced unless the agent sets `overwrite` for that field.
  Members, webhooks and versions are not touched. A token with only `boards:read` gives no tool that writes.
- **A write goes into the live board.** Everybody who has the board open sees it at once. A write takes all or nothing of one call, and the result
  says what was written and what was not. Ask the agent to preview first (`preview_carry_over`, or `read_board` before `fill_fields`).
- **The board may be a few seconds old.** A text typed into a field in the last ten seconds can be missed by a write. Do not write while somebody is
  typing in the same field.
- **How to bring an older version back.** Elysion keeps earlier states of a board. Open the **History** panel from the **Board** menu, or press
  **Alt+H**, choose a version, and **Restore**. Automatic versions are made about once an hour, and a restore also takes back what others did since
  then, so save a version with **Save version** before a large change. Each restore keeps a **Before restore** version, so you can undo the restore
  too.
- **Your token.** Whoever reads the token acts as you, within its scopes. Keep it in the file from step 2, give it a short expiry, and revoke it when
  you stop using the agent.
- **The program** is code that runs on your computer. Each release is published on GitHub; install only the file of a release you trust.
- **Board texts go to the model.** What an agent reads from a board is sent to the provider of the model your client uses. Choose boards and tools
  for the agent with that in mind.

## Errors

| What you see                                                                                                                 | What it means and what to do                                                                                                                                                                              |
| ---------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| The program ends at start with "ELYSION_URL is missing" or names another setting                                             | A setting is missing or empty. Set it in the client, and check that the file of the token exists and is not empty.                                                                                        |
| "Elysion cannot be reached. Check ELYSION_URL and the network connection"                                                    | Wrong address, or Elysion is not running there. Open the address of `ELYSION_URL` in a browser. Check the scheme, the port and that there is no path after it.                                            |
| "ELYSION_URL uses http, which would send your token unprotected"                                                             | Use `https`. Plain `http` is only accepted for `localhost`; for another plain address set `ELYSION_ALLOW_HTTP=1`, and only on a network you trust.                                                        |
| "does not accept the access token: it has expired, was revoked or is not complete"                                           | The token is expired, revoked, or not the whole token. Make a new one in **Access tokens**, put it into the file and start the client again.                                                              |
| The four writing tools are not in the list of tools                                                                          | The token has only `boards:read`, so `create_board`, `fill_fields`, `add_notes` and `carry_over` are not offered. Make a token with both scopes, put it into the file and start again.                    |
| The access token lacks the scope "boards:read", so there are no tools                                                        | The token has no `boards:read`, so the program offers no tool at all, and it says so when it starts. Make a token with `boards:read` (and `boards:write` to write), put it into the file and start again. |
| A tool answers that a board was not found                                                                                    | The board does not exist, or you are not a member of it. Check the address of the board in the app.                                                                                                       |
| `carry_over` reports a problem: "No field of the old board has the meaning of an action, so there is nothing to carry over." | The fields have no meanings. In the app, open **Field name…** on the action fields and set **Action**, the part and the number. Then try again.                                                           |
| A field is refused: "The board has nothing with this id, name or meaning."                                                   | A name, or a meaning with its part and number, is not on the board. Check them in the canvas with **Show field names**.                                                                                   |
| A wait of some seconds, named in the answer                                                                                  | Elysion limits the requests of a token (600 a minute). Wait for the number of seconds the answer names; the program does not repeat a request by itself.                                                  |

If none of these fits, the output of the client's log for the server has the reason. Claude Desktop writes it to `~/Library/Logs/Claude/` (macOS)
and `%APPDATA%\Claude\logs` (Windows).
