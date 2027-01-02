import { InjectionToken } from '@angular/core';

/** Parts of the shell that need a service behind them; a copy of the app without that service leaves them out (ADR 0041). */
export interface ShellParts {
  /** "Access tokens" in the user menu. */
  accessTokens: boolean;
  /** "Log out" in the user menu. */
  logout: boolean;
  /** The webhooks of a board or a room. */
  webhooks: boolean;
  /** A note in the Share dialog about what sharing does not do in this copy; its text comes with it, already translated. */
  shareNotice?: string;
}

/** Which parts the shell shows: all of them, unless the entry of the app provides something else. */
export const SHELL_PARTS = new InjectionToken<ShellParts>('SHELL_PARTS', {
  factory: () => ({ accessTokens: true, logout: true, webhooks: true }),
});
