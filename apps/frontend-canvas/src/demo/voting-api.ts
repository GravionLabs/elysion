/**
 * The `VotingApi` of the demo: one person's votings, kept in the browser, with the rules of the server (ADR 0029). The
 * state is read and written on every call, so the tabs of the demo see the same votings.
 */
import {
  DEFAULT_SESSION_NAME,
  MAX_SESSION_NAME_LENGTH,
  MAX_VOTES_PER_PERSON,
  MAX_VOTING_ELEMENTS,
  type ApiVoting,
  type VotingApi,
} from '../facilitation/voting';

export const VOTING_STORAGE_KEY = 'elysion-demo:votings';

const MAX_ELEMENT_ID_LENGTH = 128;
const ME = { id: 'demo-visitor', name: 'You' };

interface Session {
  id: string;
  name: string;
  votesPerPerson: number;
  named: boolean;
  status: 'open' | 'closed';
  /** One element id per vote. */
  votes: string[];
  elementIds?: string[];
}

export type DemoStorage = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

function view(session: Session): ApiVoting {
  const counts: Record<string, number> = {};
  for (const id of session.votes) counts[id] = (counts[id] ?? 0) + 1;
  const open = session.status === 'open';
  return {
    id: session.id,
    name: session.name,
    votesPerPerson: session.votesPerPerson,
    status: session.status,
    named: session.named,
    startedBy: ME,
    ...(session.elementIds ? { elementIds: session.elementIds } : {}),
    myVotes: session.votes.length,
    myElementVotes: open ? counts : {},
    ...(open
      ? { placed: { [ME.id]: session.votes.length } }
      : {
          result: Object.entries(counts).map(([elementId, count]) => ({
            elementId,
            count,
            ...(session.named ? { voters: [ME] } : {}),
          })),
        }),
  };
}

export function demoVotingApi(storage: DemoStorage | null): VotingApi {
  // Holds the votings where the browser gives no storage.
  let memory: Session[] = [];
  const read = (): Session[] => {
    try {
      const stored = storage?.getItem(VOTING_STORAGE_KEY);
      if (stored) return JSON.parse(stored) as Session[];
    } catch {
      // Blocked or not ours: what this page knows.
    }
    return memory;
  };
  const write = (sessions: Session[]) => {
    memory = sessions;
    try {
      storage?.setItem(VOTING_STORAGE_KEY, JSON.stringify(sessions));
    } catch {
      // Full or blocked: the votings last as long as the page.
    }
  };
  const refuse = (message: string) => Promise.reject(new Error(message));
  /** Runs `change` on the voting `id` and stores it; a message it returns is the refusal. */
  const change = (id: string, run: (session: Session) => string | undefined) => {
    const sessions = read();
    const session = sessions.find((s) => s.id === id);
    if (!session) return refuse('There is no such voting.');
    const refusal = run(session);
    if (refusal) return refuse(refusal);
    write(sessions);
    return Promise.resolve(view(session));
  };

  return {
    get: () => {
      const sessions = read();
      const current = sessions.find((s) => s.status === 'open') ?? sessions.at(-1);
      return Promise.resolve(current ? view(current) : null);
    },
    start: (options) => {
      const sessions = read();
      const votes = options.votesPerPerson;
      const name = options.name?.trim() || DEFAULT_SESSION_NAME;
      const elementIds = [...new Set(options.elementIds)];
      if (sessions.some((s) => s.status === 'open')) return refuse('A voting is already open.');
      if (!Number.isInteger(votes) || votes < 1 || votes > MAX_VOTES_PER_PERSON)
        return refuse(`Votes per person are 1 to ${MAX_VOTES_PER_PERSON}.`);
      if (name.length > MAX_SESSION_NAME_LENGTH) return refuse('The name is too long.');
      if (
        elementIds.length > MAX_VOTING_ELEMENTS ||
        elementIds.some((id) => !id || id.length > MAX_ELEMENT_ID_LENGTH)
      )
        return refuse('These elements cannot be voted on.');
      const session: Session = {
        id: crypto.randomUUID(),
        name,
        votesPerPerson: votes,
        named: options.named === true,
        status: 'open',
        votes: [],
        ...(elementIds.length > 0 ? { elementIds } : {}),
      };
      write([...sessions, session]);
      return Promise.resolve(view(session));
    },
    vote: (id, elementId) =>
      change(id, (session) => {
        // A closed voting and no votes left are told before an element outside the list.
        if (session.status !== 'open') return 'The voting is closed.';
        if (session.votes.length >= session.votesPerPerson) return 'No votes left.';
        if (session.elementIds && !session.elementIds.includes(elementId))
          return 'Element not in this voting.';
        session.votes.push(elementId);
        return undefined;
      }),
    retract: (id, elementId) => {
      const session = read().find((s) => s.id === id);
      // Open and no vote of the person there: nothing to take back.
      if (session?.status === 'open' && !session.votes.includes(elementId))
        return Promise.resolve(null);
      return change(id, (s) => {
        if (s.status !== 'open') return 'The voting is closed.';
        s.votes.splice(s.votes.lastIndexOf(elementId), 1);
        return undefined;
      });
    },
    close: (id) =>
      change(id, (session) => {
        session.status = 'closed';
        return undefined;
      }),
    clear: () => {
      write(read().filter((s) => s.status === 'open'));
      return Promise.resolve();
    },
  };
}
