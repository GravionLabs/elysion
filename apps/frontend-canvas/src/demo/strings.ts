import type { Locale } from '../i18n';

// The words of the demo page. Not in `src/i18n.tsx`: that is the canvas's, and the element bundle would carry them.
const en = {
  title: 'Elysion Whiteboard demo',
  info: 'This board stays in this browser. Login, board overview, rooms and sharing exist in the installed Elysion only.',
  tabsHint: 'Open this page in a second tab to see changes and cursors live.',
  otherTab: 'Open in another tab too: its changes and cursor show here.',
  timer: 'Timer',
  minutes: 'Minutes',
  start: 'Start',
  pause: 'Pause',
  resume: 'Resume',
  addMinute: 'Add 1 minute',
  stop: 'Stop',
  timeUp: 'Time is up',
  voting: 'Voting',
  votes: 'Votes per person',
  startVoting: 'Start voting',
  votingHint:
    'Click an element to vote. Elements selected before the start are the only ones that take votes.',
  used: (used: number, of: number) => `${used} of ${of} votes used`,
  endVoting: 'End voting',
  results: 'Results',
  noVotes: 'No votes were cast.',
  clearResults: 'Clear results',
  export: 'Export',
  import: 'Import',
  importFile: 'Import an .excalidraw file',
  nothingToExport: 'There is nothing to export.',
  darkMode: 'Dark mode',
  language: 'Language',
  reset: 'Reset board',
  resetQuestion: 'Reset the board?',
  resetWarning: 'Your changes are removed and the example board comes back. This cannot be undone.',
  cancel: 'Cancel',
  noticeTitle: 'This is a demo',
  noticeText:
    'It has a limited scope: the board stays in this browser. Login, board overview, rooms, sharing, images and version history are part of the installed Elysion only.',
  noticeClose: 'Got it',
  docs: 'Documentation',
  repository: 'Repository',
};

export type Strings = typeof en;

const de: Strings = {
  title: 'Elysion Whiteboard Demo',
  info: 'Dieses Board bleibt in diesem Browser. Anmeldung, Board-Übersicht, Räume und Teilen gibt es nur im installierten Elysion.',
  tabsHint: 'Öffne diese Seite in einem zweiten Tab, um Änderungen und Cursor live zu sehen.',
  otherTab: 'Auch in einem anderen Tab offen: dessen Änderungen und Cursor erscheinen hier.',
  timer: 'Timer',
  minutes: 'Minuten',
  start: 'Starten',
  pause: 'Anhalten',
  resume: 'Fortsetzen',
  addMinute: '1 Minute mehr',
  stop: 'Beenden',
  timeUp: 'Die Zeit ist um',
  voting: 'Abstimmung',
  votes: 'Stimmen pro Person',
  startVoting: 'Abstimmung starten',
  votingHint:
    'Klicke ein Element an, um abzustimmen. Vor dem Start ausgewählte Elemente sind die einzigen zur Wahl.',
  used: (used, of) => `${used} von ${of} Stimmen vergeben`,
  endVoting: 'Abstimmung beenden',
  results: 'Ergebnis',
  noVotes: 'Es wurden keine Stimmen abgegeben.',
  clearResults: 'Ergebnis löschen',
  export: 'Exportieren',
  import: 'Importieren',
  importFile: 'Eine .excalidraw-Datei importieren',
  nothingToExport: 'Es gibt nichts zu exportieren.',
  darkMode: 'Dunkler Modus',
  language: 'Sprache',
  reset: 'Board zurücksetzen',
  resetQuestion: 'Board zurücksetzen?',
  resetWarning:
    'Deine Änderungen werden entfernt und das Beispiel-Board kommt zurück. Das lässt sich nicht rückgängig machen.',
  cancel: 'Abbrechen',
  noticeTitle: 'Das ist eine Demo',
  noticeText:
    'Sie hat einen begrenzten Umfang: Das Board bleibt in diesem Browser. Anmeldung, Board-Übersicht, Räume, Teilen, Bilder und Versionsverlauf gibt es nur im installierten Elysion.',
  noticeClose: 'Verstanden',
  docs: 'Dokumentation',
  repository: 'Repository',
};

export const STRINGS: Record<Locale, Strings> = { en, de };
