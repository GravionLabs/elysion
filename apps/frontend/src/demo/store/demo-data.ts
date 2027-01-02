import type { BoardInfo } from '../../app/board/board-api';
import type { BoardSnapshotInfo } from '../../app/board/canvas-element';
import type { RoomInfo } from '../../app/board/room-api';
import type { TemplateInfo } from '../../app/board/template-api';
import type { InvitationRole } from '../../app/share/invitations-api';
import type { MemberRole, MemberScope } from '../../app/share/members-api';

/**
 * The version of the stored data. Raise it with every change of {@link DemoData}: data of another version is removed and the
 * visitor starts again with the first visit.
 */
export const DEMO_DATA_VERSION = 6;

/** A board as the demo stores it. */
export interface DemoBoard extends BoardInfo {
  /**
   * Set for an example board until the visitor renames it: its name is then the one of this template in the language of the
   * running copy, and `name` is not shown.
   */
  exampleTemplateId?: string;
}

/** A dot voting as the demo stores it: only the demo person votes. */
export interface DemoVoting {
  id: string;
  name: string;
  votesPerPerson: number;
  named: boolean;
  status: 'open' | 'closed';
  startedAt: string;
  closedAt: string | null;
  /** The only elements that take votes, or `null` when every element does. */
  elementIds: string[] | null;
  /** The element of each vote, in the order they were placed. */
  votes: string[];
}

/** A room as the demo stores it: the demo person is the owner of every room. */
export type DemoRoom = Omit<RoomInfo, 'role'>;

/** A template the visitor saved. Its scene is a file of the store: it can be large, and the list is without it. */
export interface DemoTemplate extends TemplateInfo {
  /** The length of the scene in characters, which the quota counts. */
  sceneLength: number;
}

/** The role of a made-up person on a board or in a room. The demo person is the owner of all and is not stored. */
export interface DemoMember {
  scope: MemberScope;
  targetId: string;
  userId: string;
  role: MemberRole;
}

export interface DemoRoomGroup {
  roomId: string;
  groupId: string;
  role: MemberRole;
}

/** An invitation link, with its token: nothing leaves this browser. */
export interface DemoInvitation {
  id: string;
  scope: MemberScope;
  targetId: string;
  token: string;
  role: InvitationRole;
  createdAt: string;
  expiresAt: string;
  maxUses: number | null;
  uses: number;
  revokedAt: string | null;
}

/** One change of who has access to a board or a room. */
export interface DemoHistoryEntry {
  id: string;
  at: string;
  action: string;
  scope: MemberScope;
  targetId: string;
  actorId: string;
  details: Record<string, unknown>;
}

/** Everything the demo backend keeps, besides the bytes of files (`DemoStore.file`) and the documents of the boards. */
export interface DemoData {
  version: number;
  boards: DemoBoard[];
  rooms: DemoRoom[];
  /** The visitor's own templates; the built-in ones are part of the code. */
  templates: DemoTemplate[];
  /** The ids of the images on a board, by the id of the board. */
  images: Record<string, string[]>;
  members: DemoMember[];
  roomGroups: DemoRoomGroup[];
  invitations: DemoInvitation[];
  /** In the order the changes were made. */
  history: DemoHistoryEntry[];
  /** The votings of a board, oldest first, by the id of the board. */
  votings: Record<string, DemoVoting[]>;
  /** The versions of a board, newest first, by the id of the board. Their documents are files. */
  snapshots: Record<string, BoardSnapshotInfo[]>;
}
