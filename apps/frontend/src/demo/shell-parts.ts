import type { Language } from '../app/shared/language';
import type { ShellParts } from '../app/shared/shell-parts';
import { DEMO_STRINGS } from './strings';

/** What the demo's shell has no service for, and what it says instead in the Share dialog. */
export function demoShellParts(language: Language): ShellParts {
  return {
    accessTokens: false,
    logout: false,
    webhooks: false,
    shareNotice: DEMO_STRINGS[language].shareNotice,
  };
}
