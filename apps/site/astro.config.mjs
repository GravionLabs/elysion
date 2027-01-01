// The documentation site: Astro Starlight with the Helix theme, reading `docs/` in place
// (docs/adr/0022-documentation-site.md).
import { fileURLToPath } from 'node:url';
import { unified } from '@astrojs/markdown-remark';
import starlight from '@astrojs/starlight';
import helixStarlight from '@gravionlabs/helix-starlight';
import { defineConfig } from 'astro/config';
import starlightLinksValidator from 'starlight-links-validator';
import { remarkRepoLinks, REPOSITORY } from './src/lib/repo-links.mts';
import { sidebarOf } from './src/lib/sidebar.mts';

const repoRoot = fileURLToPath(new URL('../..', import.meta.url));
const docsRoot = fileURLToPath(new URL('../../docs', import.meta.url));
// `/<repository>/` on GitHub Pages; the workflow sets SITE_BASE.
const base = process.env['SITE_BASE'] ?? '/';

export default defineConfig({
  base,
  // The addresses of the pages have no trailing slash (`/specs/bff` is `specs/bff.html`). Not
  // `format: "file"`: with it Starlight writes `.html` into every link.
  build: { format: 'preserve' },
  trailingSlash: 'never',
  markdown: {
    // Astro 7 defaults to Sätteri; remark plugins need the unified processor.
    processor: unified({ remarkPlugins: [[remarkRepoLinks, { repoRoot, base }]] }),
  },
  integrations: [
    starlight({
      title: 'Elysion',
      description: 'An open-source collaborative whiteboard you can self-host.',
      favicon: '/icon.svg',
      social: [{ icon: 'github', label: 'GitHub', href: REPOSITORY }],
      // The pages are outside the app, so Starlight's path to one is `../../docs/<page>.md`, from `apps/site/`.
      editLink: { baseUrl: `${REPOSITORY}/edit/main/apps/site/` },
      sidebar: sidebarOf(docsRoot),
      plugins: [
        helixStarlight({
          // The icon of the app, from where it is (it is also the favicon, copied to public/ by scripts/prepare.mjs).
          logo: '../frontend/public/icon.svg',
          nav: [
            // The demo is not a page of the site: the build of the canvas in `public/demo` (scripts/prepare.mjs).
            { text: 'Live demo', link: '/demo/' },
            { text: 'User guide', link: '/user-guide' },
            { text: 'Self-hosting', link: '/self-hosting' },
            { text: 'Specifications', link: '/specs/frontend' },
            { text: 'Decisions', link: '/adr/0001-gateway-and-bff' },
            { text: 'Roadmap', link: '/roadmap' },
            { text: 'Releases', link: `${REPOSITORY}/releases` },
          ],
          footer: 'A pre-release. Released under the MIT or Apache-2.0 license.',
        }),
        // A link that leads nowhere fails the build. The `localhost` addresses are examples of a
        // local run. The demo is a folder of files, which the check does not know as a page; the build's test
        // checks that it is there.
        starlightLinksValidator({
          errorOnLocalLinks: false,
          exclude: [`${base.replace(/\/$/, '')}/demo/`],
        }),
      ],
    }),
  ],
});
