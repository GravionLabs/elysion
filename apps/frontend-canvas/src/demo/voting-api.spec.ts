import { describe, expect, it } from 'vitest';
import { demoVotingApi, type DemoStorage } from './voting-api';

function memoryStorage(): DemoStorage {
  const data = new Map<string, string>();
  return {
    getItem: (key) => data.get(key) ?? null,
    setItem: (key, value) => void data.set(key, value),
    removeItem: (key) => void data.delete(key),
  };
}

describe('the demo VotingApi', () => {
  it('has no voting at first and starts one with the defaults', async () => {
    const api = demoVotingApi(memoryStorage());
    expect(await api.get()).toBeNull();

    const voting = await api.start({ votesPerPerson: 2 });

    expect(voting).toMatchObject({ name: 'Voting', status: 'open', named: false, myVotes: 0 });
    expect(voting.result).toBeUndefined();
    await expect(api.start({ votesPerPerson: 2 })).rejects.toThrow('already open');
  });

  it.each([0, 101, 1.5])('refuses %s votes per person', async (votesPerPerson) => {
    await expect(demoVotingApi(null).start({ votesPerPerson })).rejects.toThrow('1 to 100');
  });

  it('refuses a name over 80 characters and more than 500 elements', async () => {
    const api = demoVotingApi(null);
    await expect(api.start({ votesPerPerson: 1, name: 'x'.repeat(81) })).rejects.toThrow();
    const elementIds = Array.from({ length: 501 }, (_, i) => `e${i}`);
    await expect(api.start({ votesPerPerson: 1, elementIds })).rejects.toThrow();
  });

  it('counts votes up to the limit and takes them back', async () => {
    const api = demoVotingApi(memoryStorage());
    const { id } = await api.start({ votesPerPerson: 2 });
    await api.vote(id, 'a');

    const full = await api.vote(id, 'a');

    expect(full).toMatchObject({ myVotes: 2, myElementVotes: { a: 2 } });
    await expect(api.vote(id, 'b')).rejects.toThrow('No votes left');
    expect(await api.retract(id, 'a')).toMatchObject({ myVotes: 1, myElementVotes: { a: 1 } });
    expect(await api.retract(id, 'b')).toBeNull();
    expect(await api.vote(id, 'b')).toMatchObject({ myElementVotes: { a: 1, b: 1 } });
  });

  it('takes votes on the listed elements only', async () => {
    const api = demoVotingApi(null);
    const { id } = await api.start({ votesPerPerson: 3, elementIds: ['a'] });

    await expect(api.vote(id, 'b')).rejects.toThrow('not in this voting');
    expect((await api.vote(id, 'a')).myVotes).toBe(1);
  });

  it('shows the counts once closed, refuses votes then, and closes twice the same', async () => {
    const api = demoVotingApi(memoryStorage());
    const { id } = await api.start({ votesPerPerson: 3, named: true });
    await api.vote(id, 'a');

    const closed = await api.close(id);

    expect(closed.status).toBe('closed');
    expect(closed.myElementVotes).toEqual({});
    expect(closed.result).toEqual([
      { elementId: 'a', count: 1, voters: [{ id: 'demo-visitor', name: 'You' }] },
    ]);
    await expect(api.vote(id, 'a')).rejects.toThrow('closed');
    await expect(api.retract(id, 'a')).rejects.toThrow('closed');
    expect(await api.close(id)).toEqual(closed);
    expect(await api.get()).toEqual(closed);
  });

  it('clears the closed votings and keeps the open one', async () => {
    const api = demoVotingApi(memoryStorage());
    const first = await api.start({ votesPerPerson: 1 });
    await api.close(first.id);
    const second = await api.start({ votesPerPerson: 1 });

    await api.clear();

    expect((await api.get())?.id).toBe(second.id);
    await api.close(second.id);
    await api.clear();
    expect(await api.get()).toBeNull();
  });

  it('keeps the votings for another page on the same storage', async () => {
    const storage = memoryStorage();
    const { id } = await demoVotingApi(storage).start({ votesPerPerson: 1 });

    expect((await demoVotingApi(storage).get())?.id).toBe(id);
  });
});
