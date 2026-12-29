import { Location } from '@angular/common';
import { Component, effect, inject, untracked } from '@angular/core';
import {
  NavigationCancel,
  NavigationEnd,
  NavigationError,
  Router,
  RouterOutlet,
} from '@angular/router';
import { filter, take } from 'rxjs';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { Account } from './auth/account';
import { SessionService } from './auth/session.service';
import { PartFailedBar } from './parts/part-failed-bar';
import { PartLoading } from './parts/part-loading';

@Component({
  imports: [PartFailedBar, RouterOutlet],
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

    // A page whose part could not be loaded has no component to say so (#1241): the reload opens the address it was for.
    const router = inject(Router);
    const parts = inject(PartLoading);
    const location = inject(Location);
    router.events.pipe(takeUntilDestroyed()).subscribe((event) => {
      if (event instanceof NavigationError) {
        parts.navigationFailed(location.prepareExternalUrl(event.url), event.error);
      } else if (event instanceof NavigationEnd) {
        parts.navigationSucceeded();
      }
    });

    // The loading splash in index.html (#956) stays until the first route has rendered (or failed to).
    router.events
      .pipe(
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
