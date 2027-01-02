import type { Language } from '../app/shared/language';

/** The demo's own texts. Not in `src/locale/`, because `i18n:extract` reads the production entry only (ADR 0041). */
const en = {
  label: 'About this demo',
  info: 'This is a demo. Everything stays in this browser.',
  docs: 'Documentation',
  repository: 'Repository',
  reset: 'Reset demo',
  resetLabel: 'Confirm reset',
  resetQuestion:
    'Reset the demo? Your boards and settings in this browser are removed and the example boards come back. This cannot be undone.',
  resetFailed: 'The demo could not be reset. Try again.',
  cancel: 'Cancel',
  shareNotice:
    'This is a demo: nobody is told. An invitation link works in this browser only, and opening it lets a made-up person join.',
};

export type DemoStrings = typeof en;

const de: DemoStrings = {
  label: 'Über diese Demo',
  info: 'Das ist eine Demo. Alles bleibt in diesem Browser.',
  docs: 'Dokumentation',
  repository: 'Repository',
  reset: 'Demo zurücksetzen',
  resetLabel: 'Zurücksetzen bestätigen',
  resetQuestion:
    'Demo zurücksetzen? Deine Boards und Einstellungen in diesem Browser werden entfernt und die Beispiel-Boards kommen zurück. Das lässt sich nicht rückgängig machen.',
  resetFailed: 'Die Demo konnte nicht zurückgesetzt werden. Versuche es noch einmal.',
  cancel: 'Abbrechen',
  shareNotice:
    'Das ist eine Demo: Niemand wird benachrichtigt. Ein Einladungslink funktioniert nur in diesem Browser, und wer ihn öffnet, lässt eine erfundene Person beitreten.',
};

export const DEMO_STRINGS: Record<Language, DemoStrings> = { en, de };
