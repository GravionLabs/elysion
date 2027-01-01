import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { pageId, routeOf, titleOf } from '../src/lib/pages.mts';
import {
  DEMO_URL,
  REPOSITORY,
  remarkRepoLinks,
  repoFilesOnDisk,
  repoUrl,
  siteLink,
} from '../src/lib/repo-links.mts';
import { adrItems, adrTitle } from '../src/lib/sidebar.mts';

/** A small repository: docs/ with a page and an excluded folder, an app with a file, a folder of infra. */
function repository() {
  const root = mkdtempSync(join(tmpdir(), 'elysion-site-'));
  for (const folder of [
    'docs/adr',
    'docs/specs',
    'docs/brand',
    'docs/api',
    'apps/bff',
    'infra/helm',
  ]) {
    mkdirSync(join(root, folder), { recursive: true });
  }
  writeFileSync(join(root, 'docs/self-hosting.md'), '# Self-hosting\n');
  writeFileSync(join(root, 'docs/index.md'), '# Home\n');
  writeFileSync(join(root, 'docs/specs/bff.md'), '# BFF\n');
  writeFileSync(join(root, 'docs/api/reference.mdx'), '# Reference\n');
  writeFileSync(join(root, 'docs/api/openapi.v1.json'), '{}');
  writeFileSync(join(root, 'docs/brand/README.md'), '# Brand\n');
  writeFileSync(join(root, 'README.md'), '# Elysion\n');
  writeFileSync(join(root, 'apps/bff/AGENTS.md'), '# BFF agents\n');
  return root;
}

describe('siteLink', () => {
  const root = repository();
  const files = repoFilesOnDisk(root);
  const link = (href: string, base = '/') => siteLink(href, 'specs/bff.md', files, base);

  it('turns a link to another page of the site into its address', () => {
    expect(link('../self-hosting.md')).toBe('/self-hosting');
    expect(link('../self-hosting.md#images')).toBe('/self-hosting#images');
    expect(link('./bff.md')).toBe('/specs/bff');
    expect(link('../api/reference.mdx')).toBe('/api/reference');
    expect(link('../index.md')).toBe('/');
  });

  it('puts the base of GitHub Pages before the address of a page', () => {
    expect(link('../self-hosting.md', '/elysion/')).toBe('/elysion/self-hosting');
    expect(link('/self-hosting', '/elysion/')).toBe('/elysion/self-hosting');
    expect(link('/elysion/self-hosting', '/elysion/')).toBe('/elysion/self-hosting');
  });

  it('serves the OpenAPI document as a file of the site', () => {
    expect(link('../api/openapi.v1.json', '/elysion/')).toBe('/elysion/api/openapi.v1.json');
  });

  it('turns the public address of the demo into the demo below the base', () => {
    expect(link(DEMO_URL, '/elysion/')).toBe('/elysion/demo/');
    expect(link(DEMO_URL)).toBe('/demo/');
  });

  it('leaves addresses and anchors alone', () => {
    for (const href of [
      'https://example.com/x',
      'mailto:a@b.c',
      '#section',
      'http://localhost:4200',
    ]) {
      expect(link(href)).toBe(href);
    }
  });

  it('sends a link to a file of the repository outside docs to GitHub, with its anchor', () => {
    expect(link('../../README.md#what-is-missing')).toBe(
      `${REPOSITORY}/blob/main/README.md#what-is-missing`,
    );
    expect(link('../../apps/bff/AGENTS.md')).toBe(`${REPOSITORY}/blob/main/apps/bff/AGENTS.md`);
  });

  it('sends a link to a folder to its tree', () => {
    expect(link('../../infra/helm')).toBe(`${REPOSITORY}/tree/main/infra/helm`);
  });

  it('sends a link to a document the site leaves out to GitHub', () => {
    expect(link('../brand/README.md')).toBe(`${REPOSITORY}/blob/main/docs/brand/README.md`);
  });

  it('leaves a link to something that does not exist, for the link check to report', () => {
    expect(link('../../nowhere/missing.md')).toBe('../../nowhere/missing.md');
    expect(link('./missing.md')).toBe('./missing.md');
  });
});

describe('remarkRepoLinks', () => {
  it('rewrites the links of a page, drops its first heading and prepares the front matter', () => {
    const root = repository();
    const plugin = remarkRepoLinks({ repoRoot: root, base: '/elysion/' });
    const frontmatter: Record<string, unknown> = {
      hero: { actions: [{ link: '/self-hosting' }, { link: 'https://example.com' }] },
    };
    const tree = {
      type: 'root',
      children: [
        { type: 'heading', depth: 1, children: [] },
        { type: 'paragraph', children: [{ type: 'link', url: '../self-hosting.md' }] },
      ],
    };

    plugin(tree, { path: join(root, 'docs/specs/bff.md'), data: { astro: { frontmatter } } });

    expect(tree.children).toHaveLength(1);
    expect((tree.children[0] as { children: { url: string }[] }).children[0]?.url).toBe(
      '/elysion/self-hosting',
    );
    expect(frontmatter['slug']).toBe('specs/bff');
    expect(frontmatter['hero']).toEqual({
      actions: [{ link: '/elysion/self-hosting' }, { link: 'https://example.com' }],
    });
  });

  it('leaves a file outside docs alone', () => {
    const plugin = remarkRepoLinks({ repoRoot: repository(), base: '/' });
    const tree = { type: 'root', children: [{ type: 'heading', depth: 1, children: [] }] };

    plugin(tree, { path: '/elsewhere/page.md' });

    expect(tree.children).toHaveLength(1);
  });
});

describe('repoUrl', () => {
  it('points at a file or a folder on the main branch', () => {
    expect(repoUrl('a/b.md', false)).toBe(`${REPOSITORY}/blob/main/a/b.md`);
    expect(repoUrl('a', true, '#x')).toBe(`${REPOSITORY}/tree/main/a#x`);
  });
});

describe('the pages', () => {
  it('has the address of each file', () => {
    expect(pageId('specs/bff.md')).toBe('specs/bff');
    expect(pageId('api/reference.mdx')).toBe('api/reference');
    expect(routeOf('index.md')).toBe('/');
    expect(routeOf('user-guide.de.md')).toBe('/user-guide.de');
  });

  it('takes the title of a page from its first heading', () => {
    expect(titleOf('text\n# The `title`\n## Not this')).toBe('The title');
    expect(titleOf('no heading')).toBeUndefined();
  });
});

describe('the sidebar', () => {
  it('shortens the title of an ADR', () => {
    expect(adrTitle('ADR 0019: How boards are grouped')).toBe('0019 How boards are grouped');
    expect(adrTitle('Something else')).toBe('Something else');
  });

  it('lists every ADR of the repository in number order', () => {
    const items = adrItems(resolve(import.meta.dirname, '../../../docs'));

    expect(items.length).toBeGreaterThanOrEqual(21);
    expect(items[0]?.link).toBe('/adr/0001-gateway-and-bff');
    expect(items.map((item) => item.link)).toEqual(items.map((item) => item.link).sort());
    expect(items.at(-1)?.link).toMatch(/^\/adr\/\d{4}-/);
  });
});
