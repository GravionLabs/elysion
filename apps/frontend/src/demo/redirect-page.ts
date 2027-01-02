import type * as language from './language';

/** What the page needs of `language.ts`; handed in, so that Node can load this file as it is (`write-index.ts`). */
export type RedirectParts = Pick<
  typeof language,
  'DEMO_LANGUAGE_KEY' | 'pickLanguage' | 'copyAddress'
>;

/** The `index.html` above the two copies of the demo: leads to one of them, and without JavaScript links to both. */
export function redirectPage({
  DEMO_LANGUAGE_KEY,
  pickLanguage,
  copyAddress,
}: RedirectParts): string {
  return `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>Elysion</title>
    <script>
      (() => {
        ${pickLanguage.toString()}
        ${copyAddress.toString()}
        let stored = null;
        try {
          stored = localStorage.getItem('${DEMO_LANGUAGE_KEY}');
        } catch {}
        // \`replace\`, so that "Back" does not lead here and forward again.
        location.replace(copyAddress(location.href, pickLanguage(stored, navigator.languages), './'));
      })();
    </script>
  </head>
  <body>
    <noscript>
      <ul>
        <li><a href="en/">Elysion in English</a></li>
        <li lang="de"><a href="de/">Elysion auf Deutsch</a></li>
      </ul>
    </noscript>
  </body>
</html>
`;
}
