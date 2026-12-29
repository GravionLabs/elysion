/** Yjs's own wire message type tags — see y-protocols and the (now-archived) y-websocket server reference implementation. */
export const MESSAGE_SYNC = 0;
export const MESSAGE_AWARENESS = 1;
/**
 * The server tells a client that the board is full (ADR 0026): an update was refused because the document is at its
 * size limit. No payload. A client that knows the type says so; one that does not ignores it.
 */
export const MESSAGE_BOARD_FULL = 4;
/**
 * The dot voting of the board changed (ADR 0029). Payload: one var string, the JSON of a `VotingBroadcast` (see
 * `voting/voting-broadcast.ts`). Server to client only; a client that does not know the type ignores it. A client never sends it.
 */
export const MESSAGE_VOTING = 5;
/**
 * A person restored a version of the board (ADR 0032, #847). Payload: one var string, the JSON
 * `{ by, at, snapshotId }` (`by` is the display name of the person, `at` the moment the version was made, ISO 8601). The
 * restore itself reaches the clients as an ordinary document update; this only says who did it. Server to client only; a
 * client that does not know the type ignores it.
 */
export const MESSAGE_RESTORED = 6;
/**
 * The role of the person behind this socket (#1076). Payload: one var string, the JSON `{ role }`. Sent once when the
 * socket is admitted and again when the membership check changes the role. It only says what the page should show: the
 * server drops a viewer's writes whatever the client does with it. Server to client only; a client that does not know
 * the type ignores it.
 */
export const MESSAGE_ROLE = 7;
/**
 * The save of the board keeps failing, or works again (#1091). Payload: one var string, the JSON `{ failing }`. Sent to every
 * client of the board, viewers included, when the third attempt in a row failed and when a save worked after that, and at
 * the admission while it is failing. Server to client only; a client that does not know the type ignores it.
 */
export const MESSAGE_SAVE_STATE = 8;
/**
 * The server is still there (#1204): a browser answers the WebSocket pings by itself and does not show them to the page.
 * Payload: one var string, the JSON `{ intervalMs }`, how often it comes. Sent once when the socket is admitted and then
 * with every ping, never when the pings are off. Server to client only; a client that does not know the type ignores it.
 */
export const MESSAGE_HEARTBEAT = 9;
