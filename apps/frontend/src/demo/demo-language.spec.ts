import { DOCUMENT } from '@angular/common';
import { LOCALE_ID } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { LanguageService } from '../app/shared/language';
import { DemoLanguageService } from './demo-language';
import { DEMO_LANGUAGE_KEY } from './language';

describe('DemoLanguageService', () => {
  const assign = vi.fn();
  const page = {
    location: { href: 'https://host.test/sub/en/#/favorites', assign },
    cookie: '',
  };

  function service(): LanguageService {
    TestBed.configureTestingModule({
      providers: [
        { provide: LanguageService, useClass: DemoLanguageService },
        { provide: DOCUMENT, useValue: page },
        { provide: LOCALE_ID, useValue: 'en' },
      ],
    });
    return TestBed.inject(LanguageService);
  }

  beforeEach(() => {
    assign.mockReset();
    localStorage.clear();
  });
  afterEach(() => localStorage.clear());

  it('remembers the choice and opens the other copy on the same page, without a cookie', () => {
    service().use('de');

    expect(localStorage.getItem(DEMO_LANGUAGE_KEY)).toBe('de');
    expect(assign).toHaveBeenCalledExactlyOnceWith('https://host.test/sub/de/#/favorites');
    expect(page.cookie).toBe('');
  });

  it('does nothing for the language of the running copy', () => {
    service().use('en');

    expect(assign).not.toHaveBeenCalled();
    expect(localStorage.getItem(DEMO_LANGUAGE_KEY)).toBeNull();
  });

  it('switches although the choice cannot be saved', () => {
    const full = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('full');
    });

    service().use('de');

    expect(assign).toHaveBeenCalledOnce();
    full.mockRestore();
  });
});
