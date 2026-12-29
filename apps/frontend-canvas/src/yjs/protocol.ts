/** Must match apps/realtime/src/yjs/protocol.ts — the two sides of one wire format. */
/**
 * The number of the socket protocol this canvas speaks, sent as `?protocol=` with every connection. It goes up only for a
 * change an older tab cannot follow (docs/specs/realtime.md, "The protocol number").
 */
export const CLIENT_PROTOCOL = 1;

export const MESSAGE_SYNC = 0;
export const MESSAGE_AWARENESS = 1;
/** The server refused an update because the board is full (ADR 0026); no payload. */
export const MESSAGE_BOARD_FULL = 4;
/**
 * The realtime service tells the clients of a board that its voting changed (ADR 0029). The payload is the UTF-8 JSON
 * `{ event, voting }` (a `VotingBroadcast`); it follows the type as a length-prefixed string (`writeVarString`), a payload
 * that fills the rest of the message is read as well.
 */
export const MESSAGE_VOTING = 5;
/**
 * A person restored a version of the board (ADR 0032, #847). The payload is the UTF-8 JSON `{ by, at, snapshotId }` as a
 * length-prefixed string (`writeVarString`). The restored content itself arrives as an ordinary document update.
 */
export const MESSAGE_RESTORED = 6;
/**
 * The role of this person on the board (#1076): sent when the socket is admitted and when the role changes. The payload
 * is the UTF-8 JSON `{ role }` as a length-prefixed string (`writeVarString`).
 */
export const MESSAGE_ROLE = 7;
/**
 * The save of the board keeps failing, or works again (#1091). The payload is the UTF-8 JSON `{ failing }` as a
 * length-prefixed string (`writeVarString`); sent when that changes, and at the admission while it is failing.
 */
export const MESSAGE_SAVE_STATE = 8;
/**
 * The server is still there (#1204): sent when the socket is admitted and then with every ping of the service, which the
 * browser does not show to the page. The payload is the UTF-8 JSON `{ intervalMs }`, how often it comes, as a
 * length-prefixed string (`writeVarString`). A service whose pings are off sends none.
 */
export const MESSAGE_HEARTBEAT = 9;
