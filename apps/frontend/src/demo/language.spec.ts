import { DEMO_LANGUAGE_KEY, copyAddress, pickLanguage } from './language';
import * as language from './language';
import { redirectPage } from './redirect-page';

describe('pickLanguage', () => {
  it.each([
    ['en', ['de-DE'], 'en'],
    ['de', ['en-US'], 'de'],
    [null, ['de'], 'de'],
    [null, ['de-AT', 'en'], 'de'],
    [null, ['en-US', 'de-DE'], 'en'],
    [null, ['fr-FR', 'de'], 'en'],
    [null, ['den'], 'en'],
    [null, [], 'en'],
    ['fr', ['de-CH'], 'de'],
  ])('with %s stored and the browser languages %j is %s', (stored, languages, expected) => {
    expect(pickLanguage(stored, languages)).toBe(expected);
  });
});

describe('copyAddress', () => {
  it.each([
    ['https://host.test/en/#/board/1?x=2', 'de', '../', 'https://host.test/de/#/board/1?x=2'],
    [
      'https://host.test/a/sub/de/index.html#/favorites',
      'en',
      '../',
      'https://host.test/a/sub/en/#/favorites',
    ],
    ['https://host.test/en/de/#/', 'en', '../', 'https://host.test/en/en/#/'],
    ['https://host.test/#/favorites', 'de', './', 'https://host.test/de/#/favorites'],
    ['https://host.test/a/sub/index.html?q=1', 'en', './', 'https://host.test/a/sub/en/?q=1'],
    ['https://host.test/de/', 'de', './', 'https://host.test/de/de/'],
  ] as const)('from %s in %s (%s) is %s', (href, to, folder, expected) => {
    expect(copyAddress(href, to, folder)).toBe(expected);
  });
});

describe('the redirect page', () => {
  const page = () => new DOMParser().parseFromString(redirectPage(language), 'text/html');

  /** Runs the script of the page as a browser would and returns where it leads. */
  function leadsTo(storage: Pick<Storage, 'getItem'>, languages: string[], href: string): string {
    const replace = vi.fn();
    const script = page().querySelector('script')!.textContent;
    // oxlint-disable-next-line typescript/no-implied-eval -- the test runs the script of the generated page, which is our own source
    new Function('location', 'localStorage', 'navigator', script)({ href, replace }, storage, {
      languages,
    });
    expect(replace).toHaveBeenCalledOnce();
    return String(replace.mock.calls[0][0]);
  }

  const nothing = { getItem: () => null };

  it('leads to the language of the browser, on the same page of the app', () => {
    expect(leadsTo(nothing, ['de-DE'], 'https://host.test/sub/#/favorites')).toBe(
      'https://host.test/sub/de/#/favorites',
    );
  });

  it('leads to the language chosen before', () => {
    const storage = { getItem: (key: string) => (key === DEMO_LANGUAGE_KEY ? 'en' : null) };

    expect(leadsTo(storage, ['de-DE'], 'https://host.test/sub/')).toBe('https://host.test/sub/en/');
  });

  it('goes by the browser where the storage is blocked', () => {
    const blocked = {
      getItem: () => {
        throw new Error('blocked');
      },
    };

    expect(leadsTo(blocked, ['de'], 'https://host.test/')).toBe('https://host.test/de/');
  });

  it('links to both languages without JavaScript', () => {
    const links = [...page().querySelectorAll('noscript a')];

    expect(links.map((link) => link.getAttribute('href'))).toEqual(['en/', 'de/']);
  });
});
