import type { Routes } from '@angular/router';
import { buildRoutes } from '../app/app.routes';

/** Pages that are about running Elysion or about an account, which the demo has not (ADR 0041). */
const LEFT_OUT = ['settings/tokens', 'admin', 'deactivated'];

/** The routes of the app, open to everybody; what is left out falls to the route for unknown addresses, the board list. */
export const demoRoutes: Routes = buildRoutes(() => true).filter(
  ({ path }) => path === undefined || !LEFT_OUT.includes(path),
);
