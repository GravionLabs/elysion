import { inject } from '@angular/core';
import type { CanActivateFn, CanDeactivateFn, Routes, UrlMatcher } from '@angular/router';
import { Router } from '@angular/router';
import type { Board } from './board/board';
import { autoLoginPartialRoutesGuard } from 'angular-auth-oidc-client';
import { loadRoutePart } from './parts/part-loading';

/** A board id becomes a Yjs room name, so an empty or whitespace-only one is never usable. */
export const boardIdGuard: CanActivateFn = (route) =>
  route.paramMap.get('boardId')?.trim() ? true : inject(Router).createUrlTree(['/']);

/**
 * The board list and its views: `/` (all boards), `/favorites` (the starred ones; the view is `roomId` = `favorites`), `/rooms/none` (boards that are in no room) and `/rooms/:roomId`.
 * One route, so the same `BoardList` stays in place while the user moves between views (the list is not loaded
 * again); the matcher hands `roomId` to its input.
 */
export const boardListMatcher: UrlMatcher = (segments) => {
  if (segments.length === 0) {
    return { consumed: [] };
  }
  if (segments.length === 1 && segments[0].path === 'favorites') {
    return { consumed: segments, posParams: { roomId: segments[0] } };
  }
  if (segments.length === 2 && segments[0].path === 'rooms') {
    return { consumed: segments, posParams: { roomId: segments[1] } };
  }
  return null;
};

/**
 * Leaving a board draws the picture of its card first (#729): by the time the component is destroyed its canvas has already been
 * taken out of the page and cannot draw any more.
 */
export const boardLeaveGuard: CanDeactivateFn<Board> = (board) => board.prepareToLeave();

/**
 * The login guard with the address of a person who has just created their account (`?email=`) as Keycloak's `login_hint`, so the
 * login form has it filled in. The login library passes a route's `data` on as parameters of the authorization request.
 */
export function withLoginHint(loginGuard: CanActivateFn): CanActivateFn {
  return (route, state) => {
    const email = route.queryParamMap.get('email');
    if (!email || email.length > 254 || /\s/.test(email)) {
      return loginGuard(route, state);
    }
    const hinted = Object.assign(
      Object.create(Object.getPrototypeOf(route) as object) as object,
      route,
      {
        data: { ...route.data, login_hint: email },
      },
    ) as typeof route;
    return loginGuard(hinted, state);
  };
}

// The route param is called `boardId` so `withComponentInputBinding()` hands it to `Board.boardId`.
/**
 * The routes, behind a login guard. Everything needs a login: a user who is not signed in is sent to the identity
 * provider and comes back here. The guard is a parameter so the routes can be tested without the login library.
 */
export function buildRoutes(loginGuard: CanActivateFn): Routes {
  return [
    // Each page is a chunk of its own (#710): the first load holds the shell and the login, not the board and its dialogs.
    {
      matcher: boardListMatcher,
      loadComponent: () =>
        loadRoutePart(() => import('./board-list/board-list')).then((m) => m.BoardList),
      canActivate: [loginGuard],
    },
    {
      path: 'board/:boardId',
      loadComponent: () => loadRoutePart(() => import('./board/board')).then((m) => m.Board),
      canActivate: [boardIdGuard, loginGuard],
      canDeactivate: [boardLeaveGuard],
    },
    // An invitation link (#734). No login guard: somebody who is not signed in chooses between signing in and creating an account
    // (#957, ADR 0035). Signing in goes through `sign-in`, behind the login guard, so the link survives the round trip to the
    // identity provider; `?email=` (after a sign-up) becomes the login hint.
    {
      path: 'invite/:token',
      loadComponent: () => loadRoutePart(() => import('./invite/invite')).then((m) => m.Invite),
    },
    {
      path: 'invite/:token/sign-in',
      loadComponent: () => loadRoutePart(() => import('./invite/invite')).then((m) => m.Invite),
      canActivate: [withLoginHint(loginGuard)],
    },
    // Where a deactivated account lands (#668): a message and Log out, nothing else.
    {
      path: 'deactivated',
      loadComponent: () =>
        loadRoutePart(() => import('./deactivated/deactivated')).then((m) => m.Deactivated),
      canActivate: [loginGuard],
    },
    // The person's access tokens for the public API (ADR 0033, #851).
    {
      path: 'settings/tokens',
      loadComponent: () =>
        loadRoutePart(() => import('./settings/access-tokens')).then((m) => m.AccessTokens),
      canActivate: [loginGuard],
    },
    // The administration area (ADR 0027, #659): a lazy tree of its own; the frame tells a person who is not an administrator so.
    {
      path: 'admin',
      loadChildren: () =>
        loadRoutePart(() => import('./admin/admin.routes')).then((m) => m.ADMIN_ROUTES),
      canActivate: [loginGuard],
    },
    { path: '**', redirectTo: '' },
  ];
}

export const routes: Routes = buildRoutes(autoLoginPartialRoutesGuard);
