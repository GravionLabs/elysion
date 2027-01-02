import type { BoardVoting } from '../../app/board/canvas-element';
import type { DemoData, DemoVoting } from '../store/demo-data';
import type { DemoResponse, Route, RouteCall } from './http';
import { badRequest, created, noContent, notFound, ok, refused } from './http';
import { newId } from './new-board';
import { DEMO_PERSON } from './person';
import { withBoard } from './with-board';

/** The rules of the business backend (ADR 0029: `VotingRules`, `VotingSession`), for the one person of the demo. */
const MAX_NAME_LENGTH = 80;
const MAX_VOTES_PER_PERSON = 100;
const MAX_ELEMENTS = 500;
const MAX_ELEMENT_ID_LENGTH = 128;
const DEFAULT_NAME = 'Voting';

const ME = { id: DEMO_PERSON.id, name: DEMO_PERSON.name };

/** The id of an element as it is stored, or `null` when it is none. */
function elementIdOf(sent: unknown): string | null {
  const id = typeof sent === 'string' ? sent.trim() : '';
  return id.length >= 1 && id.length <= MAX_ELEMENT_ID_LENGTH ? id : null;
}

/** The elements a voting is limited to, each once; none when it is about all of them, `null` when the list is refused. */
function elementIdsOf(sent: unknown): string[] | null {
  if (sent === undefined || sent === null) return [];
  if (!Array.isArray(sent)) return null;
  const ids = new Set<string>();
  for (const item of sent) {
    const id = elementIdOf(item);
    if (id === null) return null;
    ids.add(id);
  }
  return ids.size <= MAX_ELEMENTS ? [...ids] : null;
}

/** The voting a request asks for, or why it is refused. */
function newVoting(body: unknown, now: Date): DemoVoting | { refusal: string } {
  const asked = (body ?? {}) as Record<string, unknown>;
  const sentName = asked['name'] ?? '';
  const name = typeof sentName === 'string' ? sentName.trim() : null;
  if (name === null || name.length > MAX_NAME_LENGTH) {
    return { refusal: `The name can have up to ${MAX_NAME_LENGTH} characters.` };
  }
  const votesPerPerson = asked['votesPerPerson'];
  if (
    typeof votesPerPerson !== 'number' ||
    !Number.isInteger(votesPerPerson) ||
    votesPerPerson < 1 ||
    votesPerPerson > MAX_VOTES_PER_PERSON
  ) {
    return {
      refusal: `The votes per person must be a whole number from 1 to ${MAX_VOTES_PER_PERSON}.`,
    };
  }
  const elementIds = elementIdsOf(asked['elementIds']);
  if (!elementIds) {
    return {
      refusal: `The element ids must be a list of up to ${MAX_ELEMENTS} ids of 1 to ${MAX_ELEMENT_ID_LENGTH} characters.`,
    };
  }
  return {
    id: newId(),
    name: name || DEFAULT_NAME,
    votesPerPerson,
    named: asked['named'] === true,
    status: 'open',
    startedAt: now.toISOString(),
    closedAt: null,
    elementIds: elementIds.length > 0 ? elementIds : null,
    votes: [],
  };
}

/** The voting as the API answers with it: the result only when it is closed. */
function view({ votes, elementIds, ...voting }: DemoVoting): BoardVoting {
  const counts = new Map<string, number>();
  for (const id of votes) counts.set(id, (counts.get(id) ?? 0) + 1);
  return {
    ...voting,
    startedBy: ME,
    ...(elementIds ? { elementIds } : {}),
    myVotes: votes.length,
    myElementVotes: Object.fromEntries(counts),
    ...(voting.status === 'open'
      ? { placed: votes.length > 0 ? { [ME.id]: votes.length } : {} }
      : {
          result: [...counts]
            .map(([elementId, count]) => ({
              elementId,
              count,
              ...(voting.named ? { voters: [ME] } : {}),
            }))
            .sort((a, b) => b.count - a.count || (a.elementId < b.elementId ? -1 : 1)),
        }),
  };
}

const closed = () => refused(409, 'This voting is closed.');

/** Why there can be no vote for this element, or `null`. The order is the one of ADR 0029. */
function refuseVote(voting: DemoVoting, elementId: string): DemoResponse | null {
  if (voting.status !== 'open') return closed();
  if (voting.votes.length >= voting.votesPerPerson) {
    return refused(409, `You have placed all ${voting.votesPerPerson} of your votes.`);
  }
  if (voting.elementIds && !voting.elementIds.includes(elementId)) {
    return refused(409, 'This voting is limited to other elements.');
  }
  return null;
}

/** Answers with what `change` makes of the voting in the address. Checked and stored in one transaction, as tabs vote together. */
const withVoting = (call: RouteCall, change: (voting: DemoVoting) => DemoResponse) =>
  withBoard(call, 'write', ({ id }, data) => {
    const voting = data.votings[id]?.find((candidate) => candidate.id === call.params['votingId']);
    return voting ? change(voting) : notFound();
  });

/** The votings of a board, oldest first, to be changed in place. */
const votingsOf = (data: DemoData, boardId: string): DemoVoting[] => (data.votings[boardId] ??= []);

export const votingRoutes: Route[] = [
  {
    // The open voting, else the one that was closed last: no other is started before it is closed.
    method: 'GET',
    path: '/api/boards/:id/voting',
    answer: (call) =>
      withBoard(call, 'read', ({ id }, data) => {
        const current = votingsOf(data, id).at(-1);
        return current ? ok(view(current)) : noContent();
      }),
  },
  {
    method: 'POST',
    path: '/api/boards/:id/votings',
    answer: (call) =>
      withBoard(call, 'write', ({ id }, data) => {
        const voting = newVoting(call.body, call.now);
        if ('refusal' in voting) return badRequest(voting.refusal);
        const votings = votingsOf(data, id);
        if (votings.some(({ status }) => status === 'open')) {
          return refused(409, 'A voting is already open on this board.');
        }
        votings.push(voting);
        return created(view(voting));
      }),
  },
  {
    method: 'DELETE',
    path: '/api/boards/:id/votings',
    answer: (call) =>
      withBoard(call, 'write', ({ id }, data) => {
        data.votings[id] = votingsOf(data, id).filter(({ status }) => status === 'open');
        return noContent();
      }),
  },
  {
    method: 'POST',
    path: '/api/boards/:id/votings/:votingId/votes',
    answer: (call) => {
      const elementId = elementIdOf((call.body as { elementId?: unknown } | null)?.elementId);
      return withVoting(call, (voting) => {
        if (elementId === null) {
          return badRequest(
            `The element id must be between 1 and ${MAX_ELEMENT_ID_LENGTH} characters.`,
          );
        }
        const refusal = refuseVote(voting, elementId);
        if (refusal) return refusal;
        voting.votes.push(elementId);
        return ok(view(voting));
      });
    },
  },
  {
    method: 'DELETE',
    path: '/api/boards/:id/votings/:votingId/votes/:elementId',
    answer: (call) => {
      const elementId = decodeURIComponent(call.params['elementId']);
      return withVoting(call, (voting) => {
        if (voting.status !== 'open') return closed();
        const index = voting.votes.lastIndexOf(elementId);
        if (index === -1) return noContent();
        voting.votes.splice(index, 1);
        return ok(view(voting));
      });
    },
  },
  {
    // Closing a closed voting is no error: two tabs may end it at the same moment.
    method: 'POST',
    path: '/api/boards/:id/votings/:votingId/close',
    answer: (call) =>
      withVoting(call, (voting) => {
        if (voting.status === 'open') {
          voting.status = 'closed';
          voting.closedAt = call.now.toISOString();
        }
        return ok(view(voting));
      }),
  },
];
