import type { Messages } from '../i18n';
import type { VotingSnapshot } from './voting';

/**
 * What a person may do with the content of the board (#1306). The role alone decides about everything else (starting and
 * ending a voting, the timer, the agenda, presenting): an open voting takes none of that away.
 */
export interface ContentRights {
  /** The elements can be changed: an editor or owner, and no voting is open. */
  edit: boolean;
  /** An editor or owner who cannot change the elements because a voting is open. Never true for a viewer. */
  locked: boolean;
  /** Why the elements cannot be changed, in the words of the interface; `null` when they can. */
  refusal: ((t: Messages) => string) | null;
}

/**
 * The lock of an open voting. Derived from the role and the voting as the server told it, each time it is asked for and never
 * stored, so that an end, a clear or a reconnect cannot leave it behind. A rule of the interface, not of the server.
 */
export function contentRights(readOnly: boolean, voting: VotingSnapshot): ContentRights {
  if (readOnly) return { edit: false, locked: false, refusal: (t) => t.errorReadOnly };
  if (voting.openSessionId === null) return { edit: true, locked: false, refusal: null };
  const name = voting.view?.name ?? '';
  return { edit: false, locked: true, refusal: (t) => t.errorVotingOpen(name) };
}
