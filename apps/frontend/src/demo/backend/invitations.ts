import type { Invitation, InvitationRole } from '../../app/share/invitations-api';
import type { MemberScope } from '../../app/share/members-api';
import { PEOPLE } from '../people';
import type { DemoData, DemoInvitation } from '../store/demo-data';
import type { DemoResponse, Route, RouteCall } from './http';
import { badRequest, created, noContent, notFound, ok, refused } from './http';
import { newId } from './new-id';
import type { Target } from './sharing';
import { findTarget, isMember, join, record, withTarget } from './sharing';

/** The limits of the business backend (`Invitation.cs`). */
export const MAX_ACTIVE_LINKS = 50;
const MAX_HOURS = 30 * 24;
const MAX_USES = 1000;
const HOUR_MS = 3_600_000;

const ROLES: readonly InvitationRole[] = ['Editor', 'Viewer'];

const unknownLink = () => refused(404, 'This invitation link does not exist.');

const isActive = (link: DemoInvitation, now: Date) =>
  link.revokedAt === null &&
  now.toISOString() < link.expiresAt &&
  (link.maxUses === null || link.uses < link.maxUses);

/** The link as the list shows it: never its token. */
const info = ({ id, role, expiresAt, maxUses, uses, createdAt }: DemoInvitation): Invitation => ({
  id,
  role,
  expiresAt,
  maxUses,
  uses,
  createdAt,
});

const of = (data: DemoData, target: Target) =>
  data.invitations.filter((link) => link.scope === target.scope && link.targetId === target.id);

/** 32 random bytes as 43 characters of base64url, as the business backend makes a token. */
function newToken(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  return btoa(String.fromCharCode(...bytes))
    .replaceAll('+', '-')
    .replaceAll('/', '_')
    .replaceAll('=', '');
}

export function createLink(data: DemoData, target: Target, body: unknown, now: Date): DemoResponse {
  const request = (body ?? {}) as Record<string, unknown>;
  const errors: string[] = [];
  const name = typeof request['role'] === 'string' ? request['role'].trim().toLowerCase() : '';
  const role = ROLES.find((candidate) => candidate.toLowerCase() === name);
  if (!role) errors.push('The role of a link must be Editor or Viewer.');
  const whole = (value: unknown, max: number): value is number =>
    Number.isInteger(value) && (value as number) >= 1 && (value as number) <= max;
  const hours = request['expiresInHours'];
  if (!whole(hours, MAX_HOURS)) errors.push(`A link works for 1 to ${MAX_HOURS} hours (30 days).`);
  const maxUses = request['maxUses'] ?? null;
  if (maxUses !== null && !whole(maxUses, MAX_USES)) {
    errors.push(`The number of uses must be from 1 to ${MAX_USES}, or left out.`);
  }
  if (!role || errors.length > 0) return badRequest(errors.join(' '));
  if (of(data, target).filter((link) => isActive(link, now)).length >= MAX_ACTIVE_LINKS) {
    return refused(
      409,
      `There are ${MAX_ACTIVE_LINKS} active links already. Revoke one before making another.`,
    );
  }
  const link: DemoInvitation = {
    id: newId(),
    scope: target.scope,
    targetId: target.id,
    token: newToken(),
    role,
    createdAt: now.toISOString(),
    expiresAt: new Date(now.getTime() + (hours as number) * HOUR_MS).toISOString(),
    maxUses: maxUses as number | null,
    uses: 0,
    revokedAt: null,
  };
  data.invitations.push(link);
  record(
    data,
    target,
    'invitation.created',
    { invitationId: link.id, role: link.role, expiresAt: link.expiresAt, maxUses: link.maxUses },
    now,
  );
  return created({ ...info(link), token: link.token });
}

export function listLinks(data: DemoData, target: Target, now: Date): Invitation[] {
  return of(data, target)
    .filter((link) => isActive(link, now))
    .map(info);
}

export function revokeLink(
  data: DemoData,
  target: Target,
  invitationId: string,
  now: Date,
): DemoResponse {
  const link = of(data, target).find(({ id }) => id === invitationId.toLowerCase());
  if (!link) return notFound();
  if (link.revokedAt === null) {
    link.revokedAt = now.toISOString();
    record(data, target, 'invitation.revoked', { invitationId: link.id }, now);
  }
  return noContent();
}

/**
 * Follows a link. The demo person opens it, who has every board and room already, so a made-up person who has no role there
 * joins in their place, which counts a use. When all of them are members, nothing changes.
 */
export function acceptLink(
  data: DemoData,
  token: string,
  { language, now }: Pick<RouteCall, 'language' | 'now'>,
): DemoResponse {
  const link = data.invitations.find((candidate) => candidate.token === token);
  const target = link && findTarget(data, link.scope, link.targetId, language);
  if (!link || !target) return unknownLink();
  if (!isActive(link, now)) {
    return refused(410, 'This invitation link has expired, was revoked or is used up.');
  }
  const guest = PEOPLE.find(({ id }) => !isMember(data, target, id));
  if (guest) {
    join(data, target, guest.id, link.role);
    link.uses++;
    record(
      data,
      target,
      'invitation.accepted',
      { invitationId: link.id, userId: guest.id, role: link.role },
      now,
      guest.id,
    );
  }
  return ok({ kind: target.scope, id: target.id, role: link.role });
}

function linkRoutes(scope: MemberScope): Route[] {
  const path = `/api/${scope}s/:id/invitations`;
  return [
    {
      method: 'GET',
      path,
      answer: (call) =>
        withTarget(call, scope, 'read', (data, target) => ok(listLinks(data, target, call.now))),
    },
    {
      method: 'POST',
      path,
      answer: (call) =>
        withTarget(call, scope, 'write', (data, target) =>
          createLink(data, target, call.body, call.now),
        ),
    },
    {
      method: 'DELETE',
      path: `${path}/:invitationId`,
      answer: (call) =>
        withTarget(call, scope, 'write', (data, target) =>
          revokeLink(data, target, call.params['invitationId'], call.now),
        ),
    },
  ];
}

export const invitationRoutes: Route[] = [
  ...linkRoutes('board'),
  ...linkRoutes('room'),
  {
    method: 'POST',
    path: '/api/invitations/:token/accept',
    answer: (call) =>
      call.store.transaction('write', (data) => acceptLink(data, call.params['token'], call)),
  },
];
