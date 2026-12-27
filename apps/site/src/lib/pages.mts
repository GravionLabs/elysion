/** Which files of `docs/` are pages of the site, and at which address each one is. */

/** The documents of `docs/` the site does not contain; a link to one of them goes to GitHub. */
export const EXCLUDED = ['brand'];

/** The pages, relative to `docs`. */
export const PAGE_PATTERN = ['**/*.{md,mdx}', ...EXCLUDED.map((folder) => `!${folder}/**`)];

/** The id of the page of a file (`specs/bff.md` gives `specs/bff`). */
export function pageId(entry: string): string {
  return entry.replace(/\.mdx?$/, '');
}

/** The path of the page of a file below the `base`: `/`, `/specs/bff`. No trailing slash, as `trailingSlash: "never"`. */
export function routeOf(entry: string): string {
  return `/${pageId(entry).replace(/(^|\/)index$/, '$1')}`;
}

/** The title of a page without one in its front matter: its first `# ` heading. */
export function titleOf(markdown: string): string | undefined {
  return /^#\s+(.+?)\s*$/m.exec(markdown)?.[1]?.replaceAll('`', '');
}
