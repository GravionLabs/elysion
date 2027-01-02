/**
 * Writes the redirect page into the built demo (`postbuild:demo`). Run by Node, which only strips the types; no tsconfig
 * includes it, because the compiler of the app refuses imports that end in `.ts`.
 */
import { writeFileSync } from 'node:fs';
import * as language from './language.ts';
import { redirectPage } from './redirect-page.ts';

writeFileSync(new URL('../../dist/demo/index.html', import.meta.url), redirectPage(language));
