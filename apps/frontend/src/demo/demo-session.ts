import { computed, signal } from '@angular/core';
import type { SessionService, SessionUser } from '../app/auth/session.service';
import { DEMO_PERSON } from './backend/person';

/**
 * Takes the place of `SessionService` in the demo: the demo person is signed in from the start and stays so. No login library,
 * no token, and nothing a token would open (ADR 0041).
 */
export class DemoSession implements Pick<
  SessionService,
  'user' | 'isAuthenticated' | 'logout' | 'restartLogin'
> {
  readonly user = signal<SessionUser | null>(DEMO_PERSON).asReadonly();
  readonly isAuthenticated = computed(() => this.user() !== null);

  logout(): void {
    // The demo has no "Log out" (SHELL_PARTS) and no login to go back to.
  }

  restartLogin(): void {
    // See logout().
  }
}
