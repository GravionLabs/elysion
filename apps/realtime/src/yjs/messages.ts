import type { BoardRole } from '@elysion/shared-types';
import * as encoding from 'lib0/encoding';
import * as syncProtocol from 'y-protocols/sync';
import type * as Y from 'yjs';
import { MESSAGE_HEARTBEAT, MESSAGE_ROLE, MESSAGE_SAVE_STATE, MESSAGE_SYNC } from './protocol.js';

/** The messages the server writes in more than one place. */
export function syncStep1Message(doc: Y.Doc): Uint8Array {
  const encoder = encoding.createEncoder();
  encoding.writeVarUint(encoder, MESSAGE_SYNC);
  syncProtocol.writeSyncStep1(encoder, doc);
  return encoding.toUint8Array(encoder);
}

export function roleMessage(role: BoardRole): Uint8Array {
  const encoder = encoding.createEncoder();
  encoding.writeVarUint(encoder, MESSAGE_ROLE);
  encoding.writeVarString(encoder, JSON.stringify({ role }));
  return encoding.toUint8Array(encoder);
}

export function saveStateMessage(failing: boolean): Uint8Array {
  const encoder = encoding.createEncoder();
  encoding.writeVarUint(encoder, MESSAGE_SAVE_STATE);
  encoding.writeVarString(encoder, JSON.stringify({ failing }));
  return encoding.toUint8Array(encoder);
}

export function heartbeatMessage(intervalMs: number): Uint8Array {
  const encoder = encoding.createEncoder();
  encoding.writeVarUint(encoder, MESSAGE_HEARTBEAT);
  encoding.writeVarString(encoder, JSON.stringify({ intervalMs }));
  return encoding.toUint8Array(encoder);
}
