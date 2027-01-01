import { existsSync, statSync } from 'node:fs';
import { posix, relative, resolve } from 'node:path';
import { visit } from 'unist-util-visit';
import { EXCLUDED, routeOf } from './pages.mts';

/** The repository on GitHub: links to files the site does not contain point there. */
export const REPOSITORY = 'https://github.com/GravionLabs/elysion';

/**
 * The public address of the live demo. The documents link to it in full, so the link works on GitHub; on the site it
 * becomes the demo below `base`.
 */
export const DEMO_URL = 'https://gravionlabs.github.io/elysion/demo/';

/** Where a path of the repository (relative to its top folder, with `/`) is on GitHub: a file or a folder. */
export function repoUrl(repoPath: string, isDirectory: boolean, hash = ''): string {
  return `${REPOSITORY}/${isDirectory ? 'tree' : 'blob'}/main/${repoPath}${hash}`;
}

/** What a link needs to know about the files of the repository; replaced in tests. */
export interface RepoFiles {
  /** `file`, `directory`, or null when there is nothing at that path of the repository. */
  kind(repoPath: string): 'file' | 'directory' | null;
}

/** The files of this repository on disk (`repoRoot` is its top folder). */
export function repoFilesOnDisk(repoRoot: string): RepoFiles {
  return {
    kind(repoPath) {
      const full = resolve(repoRoot, repoPath);
      if (!existsSync(full)) return null;
      return statSync(full).isDirectory() ? 'directory' : 'file';
    },
  };
}

/** Not a path of the repository: another site, an anchor, or an address on this site. */
const EXTERNAL = /^([a-z][a-z0-9+.-]*:|\/|#)/i;

/** Files of `docs/` the site serves as they are (scripts/prepare.mjs copies them to `public/`), at their path below `docs`. */
export const SERVED_FILES = ['api/openapi.v1.json'];

/** Whether a path of the repository (`docs/specs/bff.md`) is a page of the site. */
export function isSitePage(repoPath: string): boolean {
  return (
    /^docs\/.+\.mdx?$/.test(repoPath) &&
    !EXCLUDED.some((folder) => repoPath.startsWith(`docs/${folder}/`))
  );
}

/**
 * The address a link of a page should have. A link to another page of the site becomes its address
 * below `base` (Starlight does not resolve `.md` links). A link to anything else in the repository
 * (the README, an app's AGENTS.md, a folder of infra, a document the site leaves out) becomes a
 * GitHub address, so the Markdown works unchanged on GitHub and on the site. A link to something that
 * is not in the repository is left alone, and the link check fails the build. `page` is the page,
 * relative to `docs` (`specs/bff.md`).
 */
export function siteLink(href: string, page: string, files: RepoFiles, base: string): string {
  const prefix = base.replace(/\/$/, '');
  if (href.startsWith('/') && !href.startsWith('//')) {
    return href.startsWith(`${prefix}/`) ? href : `${prefix}${href}`;
  }
  if (href === DEMO_URL) return `${prefix}/demo/`;
  if (EXTERNAL.test(href)) return href;
  const [target = '', ...rest] = href.split(/(?=[?#])/);
  if (!target) return href;
  const suffix = rest.join('');
  const repoPath = posix.normalize(posix.join('docs', posix.dirname(page), decodeURI(target)));
  if (repoPath.startsWith('../')) return href;
  const path = repoPath.replace(/\/$/, '');
  const kind = files.kind(path);
  if (!kind) return href;
  if (kind === 'file' && SERVED_FILES.some((file) => path === `docs/${file}`)) {
    return `${prefix}/${path.slice('docs/'.length)}${suffix}`;
  }
  if (kind === 'file' && isSitePage(path)) {
    return `${prefix}${routeOf(path.slice('docs/'.length))}${suffix}`;
  }
  return `${REPOSITORY}/${kind === 'directory' ? 'tree' : 'blob'}/main/${path}${suffix}`;
}

/** The parts of the Markdown tree (mdast) that the plugin reads and changes. */
export interface MarkdownNode {
  type: string;
  depth?: number;
  url?: string;
  children?: MarkdownNode[];
}

/** The parts of the file (vfile) that the plugin reads and changes. */
export interface MarkdownFile {
  path?: string;
  data?: { astro?: { frontmatter?: Record<string, unknown> } };
}

export interface RepoLinksOptions {
  /** The top folder of the repository; the pages are below its `docs`. */
  repoRoot: string;
  /** The `base` of the site. */
  base: string;
  files?: RepoFiles;
}

/**
 * What starlight-links-validator reads from the front matter of a rendered page: `slug`, because it
 * takes the address of a page from its place below `src/content/docs` and these pages are elsewhere,
 * and the hero links with `base`, which the hero adds only when it renders.
 */
function prepareForLinkCheck(frontmatter: Record<string, unknown>, page: string, base: string) {
  frontmatter['slug'] = routeOf(page).slice(1) || '/';
  const hero = frontmatter['hero'] as { actions?: { link: string }[] } | undefined;
  if (!hero?.actions) return;
  const prefix = base.replace(/\/$/, '');
  const actions = hero.actions.map((action) =>
    action.link.startsWith('/') ? { ...action, link: `${prefix}${action.link}` } : action,
  );
  frontmatter['hero'] = { ...hero, actions };
}

/**
 * The remark plugin of the site: every link of a page goes through {@link siteLink}, and the first
 * `# ` heading is dropped, because Starlight renders the title of the page itself.
 */
export function remarkRepoLinks({ repoRoot, base, files }: RepoLinksOptions) {
  const repo = files ?? repoFilesOnDisk(repoRoot);
  const docs = resolve(repoRoot, 'docs');
  return (tree: MarkdownNode, file: MarkdownFile) => {
    if (!file.path) return;
    const page = relative(docs, file.path).replaceAll('\\', '/');
    if (page.startsWith('../')) return;
    const frontmatter = file.data?.astro?.frontmatter;
    if (frontmatter) prepareForLinkCheck(frontmatter, page, base);
    const children = tree.children ?? [];
    const title = children.findIndex((node) => node.type === 'heading' && node.depth === 1);
    if (title !== -1) children.splice(title, 1);
    visit(tree, (node: MarkdownNode) => {
      // `definition` is the target of a reference link (`[text][name]`).
      if ((node.type === 'link' || node.type === 'definition') && node.url) {
        node.url = siteLink(node.url, page, repo, base);
      }
    });
  };
}
