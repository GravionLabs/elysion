import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { titleOf } from './pages.mts';

export interface SidebarItem {
  label: string;
  link: string;
}

/** A short title for an ADR: "ADR 0019: How boards are grouped" becomes "0019 How boards are grouped". */
export function adrTitle(title: string): string {
  return title.replace(/^ADR\s+(\d+):\s*/i, '$1 ');
}

/** The ADRs of `docs/adr`, in number order. */
export function adrItems(docsDir: string): SidebarItem[] {
  const folder = join(docsDir, 'adr');
  return readdirSync(folder)
    .filter((file) => /^\d{4}-.+\.md$/.test(file))
    .sort()
    .map((file) => ({
      label: adrTitle(titleOf(readFileSync(join(folder, file), 'utf8')) ?? file),
      link: `/adr/${file.replace(/\.md$/, '')}`,
    }));
}

/** The specs, in the order they are best read. */
export const SPECS: readonly SidebarItem[] = [
  { label: 'Frontend and canvas', link: '/specs/frontend' },
  { label: 'BFF', link: '/specs/bff' },
  { label: 'Business backend', link: '/specs/business-backend' },
  { label: 'Realtime', link: '/specs/realtime' },
  { label: 'MCP server', link: '/specs/mcp-server' },
  { label: 'Gateway', link: '/specs/gateway' },
  { label: 'Identity', link: '/specs/identity' },
];

/** The sidebar of the site (Starlight items). */
export function sidebarOf(docsDir: string) {
  return [
    {
      label: 'Elysion',
      items: [
        { label: 'Overview', link: '/' },
        { label: 'User guide', link: '/user-guide' },
        { label: 'Benutzerhandbuch (Deutsch)', link: '/user-guide.de' },
        { label: 'Self-hosting', link: '/self-hosting' },
        { label: 'Public API', link: '/api' },
        { label: 'Public API reference', link: '/api/reference' },
        { label: 'MCP server (agents)', link: '/mcp' },
        { label: 'Webhooks', link: '/webhooks' },
        { label: 'Roadmap', link: '/roadmap' },
      ],
    },
    { label: 'Specifications', items: [...SPECS] },
    { label: 'Decisions (ADRs)', collapsed: true, items: adrItems(docsDir) },
  ];
}
