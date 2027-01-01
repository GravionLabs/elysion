import { describe, expect, it } from 'vitest';
import { de, en } from '../i18n';
import { type ApiVoting, NO_VOTING, snapshotOf } from './voting';
import { contentRights } from './voting-lock';

const voting = (status: ApiVoting['status']) =>
  snapshotOf(
    {
      id: 'v1',
      name: 'Pick one',
      votesPerPerson: 3,
      status,
      named: false,
      startedBy: { id: 'u1', name: 'Ada' },
      myVotes: 0,
      myElementVotes: {},
    },
    [],
  );

describe('what a person may do with the content of the board', () => {
  it.each([
    ['an editor without a voting', false, NO_VOTING, true, false],
    ['an editor while a voting is open', false, voting('open'), false, true],
    ['an editor once it is closed', false, voting('closed'), true, false],
    ['a viewer without a voting', true, NO_VOTING, false, false],
    ['a viewer while a voting is open', true, voting('open'), false, false],
  ])('%s', (_who, readOnly, snapshot, edit, locked) => {
    expect(contentRights(readOnly, snapshot)).toMatchObject({ edit, locked });
  });

  it('says why not: the open voting by its name, or the role', () => {
    expect(contentRights(false, voting('open')).refusal?.(en)).toBe(
      'The voting “Pick one” is open. The board can be changed again when it ends.',
    );
    expect(contentRights(false, voting('open')).refusal?.(de)).toContain('„Pick one“');
    expect(contentRights(true, voting('open')).refusal?.(en)).toBe('This board is read-only.');
    expect(contentRights(false, NO_VOTING).refusal).toBeNull();
  });
});
