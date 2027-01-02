import type { Language } from '../app/shared/language';

/**
 * Where the choice of the language is kept. Below `elysion.`, so that "Reset demo" removes it too. Only the switch in the
 * user menu writes it; the redirect page reads it.
 */
export const DEMO_LANGUAGE_KEY = 'elysion.demo-language';

/*
 * The two functions below are also written into the redirect page as their source text (`write-index.ts`), so each of them
 * must do without anything outside its own body.
 */

/** The language chosen before, else German when it is the first language of the browser, else English. */
export function pickLanguage(stored: string | null, languages: readonly string[]): Language {
  if (stored === 'en' || stored === 'de') return stored;
  return /^de(-|$)/i.test(languages[0] ?? '') ? 'de' : 'en';
}

/**
 * The address of the copy in `language`, on the same page of the app (the hash). `folder` says where the copies are seen
 * from the current address: `./` from the redirect page above them, `../` from one of the copies.
 */
export function copyAddress(href: string, language: Language, folder: './' | '../'): string {
  const current = new URL(href);
  const copy = new URL(`${folder}${language}/`, current);
  copy.search = current.search;
  copy.hash = current.hash;
  return copy.href;
}
