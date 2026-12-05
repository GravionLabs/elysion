import { Component, effect, inject, untracked } from '@angular/core';
import {
  NavigationCancel,
  NavigationEnd,
  NavigationError,
  Router,
  RouterOutlet,
} from '@angular/router';
import { filter, take } from 'rxjs';
import { Account } from './auth/account';
import { SessionService } from './auth/session.service';

@Component({
  imports: [RouterOutlet],
  selector: 'app-root',
  styleUrl: './app.scss',
  templateUrl: './app.html',
})
export class App {
  constructor() {
    const session = inject(SessionService);
    const account = inject(Account);
    // Whether the person administers the instance (the menu entry), asked once as soon as somebody is signed in.
    effect(() => {
      if (session.user() !== null) {
        untracked(() => account.load());
      }
    });

    // The loading splash in index.html (#956) stays until the first route has rendered (or failed to).
    inject(Router)
      .events.pipe(
        filter(
          (event) =>
            event instanceof NavigationEnd ||
            event instanceof NavigationCancel ||
            event instanceof NavigationError,
        ),
        take(1),
      )
      .subscribe(() => document.getElementById('splash')?.remove());
  }
}
