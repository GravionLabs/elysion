import type { BoardInfo } from '../../app/board/board-api';
import type { RoomInfo } from '../../app/board/room-api';
import type { AuditEntry } from '../../app/audit/audit';
import type { Invitation } from '../../app/share/invitations-api';
import type { Member } from '../../app/share/members-api';
import type { DirectoryUser } from '../../app/share/users-api';
import { GROUPS, PEOPLE } from '../people';
import { MemoryStore } from '../store/memory-store';
import { handle } from './handle';
import { MAX_ACTIVE_LINKS } from './invitations';
import { DEMO_PERSON } from './person';
import { firstVisit } from './seed';
import { testServices } from './testing';

const UNKNOWN_ID = '00000000-0000-4000-8000-000000000000';
const START = new Date('2027-01-02T10:00:00.000Z');
const at = (hours: number) => new Date(START.getTime() + hours * 3_600_000);

describe('demo backend: sharing', () => {
  let store: MemoryStore;
  let now: Date;
  let room: RoomInfo;
  let board: BoardInfo;

  const call = (method: string, address: string, body?: unknown) => {
    const [path, query] = address.split('?');
    return handle(
      { method, path, query: new URLSearchParams(query), body },
      testServices(store),
      now,
    );
  };
  const get = async <T>(path: string) => (await call('GET', path)).body as T;
  const names = async (base: string) =>
    (await get<Member[]>(`${base}/members`)).map((m) => `${m.displayName} ${m.role}`);
  const actions = async (base: string) =>
    (await get<AuditEntry[]>(`${base}/history`)).map((entry) => entry.action);

  beforeEach(async () => {
    store = new MemoryStore(() => firstVisit(START));
    now = at(1);
    [room] = await get<RoomInfo[]>('/api/rooms');
    board = (await get<BoardInfo[]>('/api/boards')).find(({ name }) => name === 'Sprint planning')!;
  });

  it('has members in the example room and on the retrospective board from the start', async () => {
    const retro = (await get<BoardInfo[]>('/api/boards')).find(
      (b) => b.name === 'Sailboat retrospective',
    )!;

    expect(await names(`/api/rooms/${room.id}`)).toEqual([
      'Alex Example Owner',
      'Bianca Berg Editor',
      'Chen Novak Viewer',
    ]);
    expect(await names(`/api/boards/${retro.id}`)).toEqual([
      'Alex Example Owner',
      'Dana Okafor Editor',
    ]);
    expect(await actions(`/api/rooms/${room.id}`)).toEqual(['member.added', 'member.added']);
  });

  it('finds the five made-up people by name or email', async () => {
    const found = await get<DirectoryUser[]>('/api/users?query=EXAMPLE.com');

    expect(found.map((user) => user.displayName)).toEqual(
      PEOPLE.map((person) => person.displayName),
    );
    expect(found.every((user) => user.email?.endsWith('@example.com'))).toBe(true);
    expect(await get('/api/users?query=nov')).toMatchObject([{ displayName: 'Chen Novak' }]);
    expect(await get('/api/users?query=dana.')).toMatchObject([{ displayName: 'Dana Okafor' }]);
    expect(await call('GET', '/api/users?query=a')).toMatchObject({
      status: 400,
      body: { message: 'Type 2 to 100 characters of the name or the email.' },
    });
  });

  it.each(['boards', 'rooms'])('adds, changes and removes a member of %s', async (kind) => {
    const id = kind === 'boards' ? board.id : room.id;
    const base = `/api/${kind}/${id}`;
    const [, , , emil, farah] = PEOPLE;

    const byId = await call('POST', `${base}/members`, { userId: emil.id, role: 'Viewer' });
    const byEmail = await call('POST', `${base}/members`, {
      email: ` ${farah.email.toUpperCase()} `,
      role: 'editor',
    });
    expect(byId).toMatchObject({ status: 201, body: { userId: emil.id, role: 'Viewer' } });
    expect(byEmail).toMatchObject({ status: 201, body: { userId: farah.id, role: 'Editor' } });

    now = at(2);
    const changed = await call('PATCH', `${base}/members/${emil.id}`, { role: 'Owner' });
    expect(changed).toMatchObject({ status: 200, body: { role: 'Owner' } });
    expect((await call('DELETE', `${base}/members/${farah.id}`)).status).toBe(204);

    const members = await names(base);
    expect(members).toContain('Emil Larsen Owner');
    expect(members.join()).not.toContain('Farah');
    const entries = await get<AuditEntry[]>(`${base}/history`);
    expect(entries.slice(0, 4).map((entry) => entry.action)).toEqual([
      'member.removed',
      'member.role_changed',
      'member.added',
      'member.added',
    ]);
    expect(entries[1]).toMatchObject({
      actor: { displayName: 'Alex Example' },
      target: { displayName: 'Emil Larsen' },
      details: { from: 'Viewer', to: 'Owner' },
    });
  });

  it.each([
    ['boards', 'board'],
    ['rooms', 'room'],
  ])('refuses on %s what the business backend refuses', async (kind, noun) => {
    const base = `/api/${kind}/${kind === 'boards' ? board.id : room.id}/members`;
    const [, , , emil] = PEOPLE;
    const creator = `The creator of a ${noun} stays its owner: their role cannot be changed or removed.`;
    const twice = `This user is a member of the ${noun} already; change their role instead.`;
    const refusal = (status: number, message: string) => ({ status, body: { message } });

    await call('POST', base, { userId: emil.id, role: 'Viewer' });

    expect(await call('POST', base, { userId: emil.id, role: 'Viewer' })).toEqual(
      refusal(409, twice),
    );
    expect(await call('POST', base, { userId: DEMO_PERSON.id, role: 'Viewer' })).toEqual(
      refusal(409, twice),
    );
    expect(await call('POST', base, { email: 'nobody@example.com', role: 'Viewer' })).toEqual(
      refusal(
        404,
        'No user with this email has logged in to Elysion yet. They have to log in once before they can be added.',
      ),
    );
    expect(await call('POST', base, { userId: UNKNOWN_ID, role: 'Viewer' })).toEqual(
      refusal(404, 'There is no such user.'),
    );
    expect(await call('POST', base, { userId: emil.id, role: 'Boss' })).toEqual(
      refusal(400, 'The role must be Owner, Editor or Viewer.'),
    );
    expect(await call('PATCH', `${base}/${DEMO_PERSON.id}`, { role: 'Viewer' })).toEqual(
      refusal(409, creator),
    );
    expect(await call('DELETE', `${base}/${DEMO_PERSON.id}`)).toEqual(refusal(409, creator));
    expect(await call('DELETE', `${base}/${UNKNOWN_ID}`)).toEqual(
      refusal(404, `This user is not a member of the ${noun}.`),
    );
    expect((await call('GET', `/api/${kind}/${UNKNOWN_ID}/members`)).status).toBe(404);
  });

  it('finds the group, gives it a role in the room and takes it out again', async () => {
    const [group] = GROUPS;
    const base = `/api/rooms/${room.id}`;

    expect(await get('/api/groups?query=design')).toEqual([{ ...group, source: 'Local' }]);
    expect((await call('GET', '/api/groups?query=d')).status).toBe(400);

    await call('PUT', `${base}/groups/${group.id}`, { role: 'Viewer' });
    await call('PUT', `${base}/groups/${group.id}`, { role: 'Editor' });
    expect(await get(`${base}/groups`)).toEqual([
      { groupId: group.id, name: group.name, role: 'Editor' },
    ]);

    expect((await call('DELETE', `${base}/groups/${group.id}`)).status).toBe(204);
    expect(await get(`${base}/groups`)).toEqual([]);
    expect((await call('DELETE', `${base}/groups/${group.id}`)).status).toBe(404);
    expect((await call('PUT', `${base}/groups/${UNKNOWN_ID}`, { role: 'Viewer' })).status).toBe(
      404,
    );
    expect((await actions(base)).slice(0, 3)).toEqual([
      'room.group_role_removed',
      'room.group_role_set',
      'room.group_role_set',
    ]);
  });

  it('keeps the history to the newest twenty entries', async () => {
    const [group] = GROUPS;
    for (let hour = 1; hour <= 25; hour++) {
      now = at(hour);
      await call('PUT', `/api/rooms/${room.id}/groups/${group.id}`, { role: 'Viewer' });
    }

    const entries = await get<AuditEntry[]>(`/api/rooms/${room.id}/history`);

    expect(entries).toHaveLength(20);
    expect(entries[0].at).toBe(at(25).toISOString());
    expect(entries[19].at).toBe(at(6).toISOString());
  });

  describe('invitation links', () => {
    const link = (extra: object = {}) => ({ role: 'Editor', expiresInHours: 24, ...extra });
    const make = async (base: string, extra: object = {}) =>
      (await call('POST', `${base}/invitations`, link(extra))).body as Invitation & {
        token: string;
      };
    const accept = (token: string) => call('POST', `/api/invitations/${token}/accept`);
    const listed = (base: string) => get<Invitation[]>(`${base}/invitations`);

    it.each(['boards', 'rooms'])('makes, lists, follows and revokes a link of %s', async (kind) => {
      const id = kind === 'boards' ? board.id : room.id;
      const base = `/api/${kind}/${id}`;
      const made = await make(base);

      expect(made.token).toMatch(/^[A-Za-z0-9_-]{43}$/);
      expect(await listed(base)).toEqual([expect.not.objectContaining({ token: made.token })]);

      expect(await accept(made.token)).toEqual({
        status: 200,
        body: { kind: kind.slice(0, -1), id, role: 'Editor' },
      });
      expect(await listed(base)).toMatchObject([{ uses: 1 }]);
      const joined = (await get<Member[]>(`${base}/members`)).at(-1)!;
      expect(joined.role).toBe('Editor');
      expect((await get<AuditEntry[]>(`${base}/history`))[0]).toMatchObject({
        action: 'invitation.accepted',
        actor: { id: joined.userId },
      });

      expect((await call('DELETE', `${base}/invitations/${made.id}`)).status).toBe(204);
      expect(await listed(base)).toEqual([]);
      expect((await accept(made.token)).status).toBe(410);
      expect((await actions(base)).slice(0, 3)).toEqual([
        'invitation.revoked',
        'invitation.accepted',
        'invitation.created',
      ]);
    });

    it('stops working when it expired or is used up', async () => {
      const base = `/api/boards/${board.id}`;
      const once = await make(base, { maxUses: 1 });
      const short = await make(base, { expiresInHours: 1 });

      await accept(once.token);
      now = at(2);

      const gone = {
        status: 410,
        body: { message: 'This invitation link has expired, was revoked or is used up.' },
      };
      expect(await accept(once.token)).toEqual(gone);
      expect(await accept(short.token)).toEqual(gone);
      expect(await listed(base)).toEqual([]);
      expect(await names(base)).toHaveLength(2);
    });

    it('counts no use once every made-up person is a member', async () => {
      const base = `/api/boards/${board.id}`;
      const made = await make(base);
      for (let use = 0; use < PEOPLE.length + 1; use++) {
        expect((await accept(made.token)).status).toBe(200);
      }

      expect(await listed(base)).toMatchObject([{ uses: PEOPLE.length }]);
    });

    it('does not know a link that was never made or whose board is gone', async () => {
      const made = await make(`/api/boards/${board.id}`);
      await call('DELETE', `/api/boards/${board.id}`);

      expect((await accept(made.token)).status).toBe(404);
      expect((await accept('nothing')).status).toBe(404);
    });

    it('refuses what the business backend refuses', async () => {
      const base = `/api/boards/${board.id}/invitations`;

      expect(await call('POST', base, { role: 'Owner', expiresInHours: 721, maxUses: 0 })).toEqual({
        status: 400,
        body: {
          message:
            'The role of a link must be Editor or Viewer. A link works for 1 to 720 hours (30 days). The number of uses must be from 1 to 1000, or left out.',
        },
      });
      for (let made = 0; made < MAX_ACTIVE_LINKS; made++) await call('POST', base, link());
      expect((await call('POST', base, link())).status).toBe(409);
      expect((await call('DELETE', `${base}/${UNKNOWN_ID}`)).status).toBe(404);
    });
  });
});
