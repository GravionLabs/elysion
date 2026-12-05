import { HttpErrorResponse } from '@angular/common/http';
import { Location } from '@angular/common';
import { Component, effect, inject, input, signal, untracked } from '@angular/core';
import { Title } from '@angular/platform-browser';
import { Router, RouterLink } from '@angular/router';
import { SessionService } from '../auth/session.service';
import { InvitationsApi } from '../share/invitations-api';
import { SignUpForm, type SignUpDeadEnd } from './sign-up-form';

export type InviteState = 'welcome' | 'sign-up' | 'joining' | 'gone' | 'unknown' | 'failed';

/** The path that signs in and comes back to the link (`invite/:token/sign-in`, behind the login guard). */
export function signInPath(token: string): string {
  return `/invite/${encodeURIComponent(token)}/sign-in`;
}

/**
 * The page behind an invitation link (`/invite/:token`, #734). A signed-in person uses the link at once and lands on the board or
 * room they now belong to; the token is taken out of the address first, so it does not stay in the history (the response header
 * `Referrer-Policy: no-referrer` keeps it from other sites); it is never logged.
 *
 * Somebody who is not signed in (#957, ADR 0035) is asked first: _Sign in_ (the login guard of `invite/:token/sign-in`, which
 * comes back here) or _Create an account_, which only a link makes possible: the realm has no registration of its own. After the
 * account is made the person signs in with it (the address is the login hint) and the link is used as for anybody.
 */
@Component({
  imports: [RouterLink, SignUpForm],
  selector: 'app-invite',
  styleUrl: './invite.scss',
  templateUrl: './invite.html',
})
export class Invite {
  readonly #api = inject(InvitationsApi);
  readonly #router = inject(Router);
  readonly #location = inject(Location);
  readonly #session = inject(SessionService);
  #started = false;

  /** The token of the link, from the route. */
  readonly token = input.required<string>();
  protected readonly state = signal<InviteState>('welcome');

  constructor() {
    inject(Title).setTitle($localize`:@@invite.pageTitle:Joining · Elysion`);
    effect(() => {
      const token = this.token();
      untracked(() => {
        if (this.#session.user() !== null) this.#join(token);
      });
    });
  }

  protected signInUrl(): string {
    return signInPath(this.token());
  }

  protected showSignUp(): void {
    this.state.set('sign-up');
  }

  /** The account exists: sign in with it, and the link is used when the person is back. */
  protected signIn(email: string): void {
    void this.#router.navigateByUrl(
      `${signInPath(this.token())}?email=${encodeURIComponent(email)}`,
    );
  }

  protected deadEnd(reason: SignUpDeadEnd): void {
    this.state.set(reason);
  }

  #join(token: string): void {
    if (this.#started) return;
    this.#started = true;
    this.state.set('joining');
    // A reload of /invite is the board list (the catch-all route), not a second use of the link.
    this.#location.replaceState('/invite');
    this.#api.accept(token).subscribe({
      next: ({ kind, id }) =>
        void this.#router.navigateByUrl(kind === 'room' ? `/rooms/${id}` : `/board/${id}`, {
          replaceUrl: true,
        }),
      error: (error: unknown) => {
        const status = error instanceof HttpErrorResponse ? error.status : 0;
        this.state.set(status === 410 ? 'gone' : status === 404 ? 'unknown' : 'failed');
      },
    });
  }
}
