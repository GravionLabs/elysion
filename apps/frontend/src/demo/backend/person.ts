import type { SessionUser } from '../../app/auth/session.service';
import type { Route } from './http';
import { ok } from './http';

/** The made-up person who uses the demo. */
export const DEMO_PERSON: SessionUser = {
  id: '5b0c7a52-3f5e-4b1c-8d0e-2a9f6c1d7e01',
  name: 'Alex Example',
  email: 'alex@example.com',
  color: '#14b8a6',
};

export const personRoutes: Route[] = [
  {
    method: 'GET',
    path: '/api/auth/me',
    answer: () => ok({ id: DEMO_PERSON.id, email: DEMO_PERSON.email, isAdministrator: false }),
  },
  {
    // Nobody to share with yet (#1355).
    method: 'GET',
    path: '/api/users',
    answer: () => ok([]),
  },
];
