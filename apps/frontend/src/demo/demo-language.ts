import { DOCUMENT } from '@angular/common';
import { Injectable, inject } from '@angular/core';
import { LanguageService } from '../app/shared/language';
import type { Language } from '../app/shared/language';
import { DEMO_LANGUAGE_KEY, copyAddress } from './language';
import { localStorageOrNull } from './reset';

/**
 * Takes the place of `LanguageService` in the demo: a static host ignores the cookie of the installed app, so a switch opens
 * the folder of the other copy.
 */
@Injectable()
export class DemoLanguageService extends LanguageService {
  readonly #page = inject(DOCUMENT);

  override use(language: Language): void {
    if (language === this.current) return;
    try {
      localStorageOrNull()?.setItem(DEMO_LANGUAGE_KEY, language);
    } catch {
      // The storage is full or blocked: the address of the other copy is the choice, for as long as the page is open.
    }
    const { location } = this.#page;
    location.assign(copyAddress(location.href, language, '../'));
  }
}
