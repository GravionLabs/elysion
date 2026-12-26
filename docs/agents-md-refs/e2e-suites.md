# apps/e2e: what each suite checks

- `collaboration.spec.ts`: a board from a template, sharing, the shared timer, the dot voting (ending by itself when both have voted; a viewer votes too; a named voting shows the names), a viewer's limits.
- `comments.spec.ts`: a viewer comments (the one thing a viewer writes), the owner sees it at once, replies with a mention and resolves it, who may delete what, the comments survive a reload.
- `sharing.spec.ts`: the Share dialog: a person found by part of the name and added with the keyboard, Escape closing the list before the dialog, a group (made by the stand-in login of `erika`) with a role in a room, the board dialog's "Access through the room".
- `invitations.spec.ts`: an invitation link: the owner makes one for a Viewer (shown once), the second person joins by it and is a viewer, the use is counted, revoking ends it.
- `sign-up.spec.ts`: sign-up from an invitation link (#957, ADR 0035): Keycloak's own registration page creates nobody, an address with an account gets no second one, a new person creates an account on the link's page, signs in with it (the address filled in) and opens the board; `afterAll` deletes the account at Keycloak with the dev realm's `elysion-bff` service account.
- `sso.spec.ts`: signing in through the stand-in for Microsoft Entra ID (the realm `entra-stub`, ADR 0027): `erika` makes a board, signs out, signs in again and finds it (linked, not made twice).
- `files.spec.ts`: images: the bytes in the object store, the other person sees them, they survive a reload.
- `rooms.spec.ts`: a room, shared as editor, a board in it, moving it out, deleting the room (the boards stay).
- `templates.spec.ts`: the element count of each built-in template, adding one to a board, an own template (save, find, delete).
- `io.spec.ts`: importing `fixtures/sample.excalidraw`; PNG, SVG, PDF and Excalidraw export as downloads; exporting the selection only.
- `drawing.spec.ts`: rectangle, text, sticky note color, arrow, a connector from a connection point that follows its shape, undo and redo; B compares.
- `language.spec.ts`: German for `Accept-Language: de` ("Neues Board"), the user menu switch is remembered by cookie, English for other languages.
- `presenting.spec.ts`: following and presenting (#848): B follows A by the avatar button and stops with Esc, A presents and B follows without asking, steps out and back in, "Bring everyone to me" moves B once; the view is read from the grid dots.
- `agenda.spec.ts`: the agenda (#849): a board whose file carries an agenda, A starts an item and B sees the timer and is moved to its frame, Next moves both on, the agenda as the first PDF page, a template brings the agenda as a plan, a frame drawn with the toolbar's Frame tool is linked to an item.
- `restore.spec.ts`: restoring a version (#847): A saves a version, draws more and restores it, both end on the restored state without a reload and B is told who restored; "Before restore" is restorable; B (an editor) has no Restore but opens the version as a new board.
- `access-tokens.spec.ts`: personal access tokens (#851): A makes one under "Access tokens" (the secret once), it works on `/public/v1/me` and is 401 on `/api`, the list shows its use, `dev` finds it in the administration, A revokes it and the public API refuses it; the example integration of the realm is accepted on `/public/v1` only and listed as an integration.
- `visual.spec.ts`: visual regression (#969): screenshots of the board list (empty, filled), the New board dialog, a board with the top bar and its menu, and the share dialog, light and dark; dates and thumbnails masked, baselines in `tests/visual.spec.ts-snapshots/`, updated with `pnpm test:visual:update` (on Linux Chromium, as CI does).
- `reconnect.spec.ts`: the realtime service stopped and started (`compose` helper), drawing during the outage, a WS token of 5 seconds.
