import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { createServer } from 'node:http';
import { isBuiltin } from 'node:module';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';
import { Client } from '@modelcontextprotocol/client';
import { StdioClientTransport } from '@modelcontextprotocol/client/stdio';
import { afterAll, beforeAll, describe, expect, it, onTestFinished } from 'vitest';
import { bundledPackages, makePackage, manifestOf } from './package.mjs';

const VERSION = '1.2.3-beta.4';
const source = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));

describe('manifestOf', () => {
  it('has the public name, the version of the release, the command and nothing to install', () => {
    const manifest = manifestOf(source, VERSION);

    expect(manifest).toMatchObject({
      name: 'elysion-mcp',
      version: VERSION,
      bin: { 'elysion-mcp': 'dist/main.js' },
      engines: { node: '>=22' },
    });
    for (const key of ['dependencies', 'optionalDependencies', 'peerDependencies', 'scripts']) {
      expect(manifest).not.toHaveProperty(key);
    }
    expect(manifest).not.toHaveProperty('private');
  });

  it('refuses what is not a version', () => {
    expect(() => manifestOf(source, '../1')).toThrow('Not a version');
    expect(() => manifestOf(source, '')).toThrow('Not a version');
  });
});

describe('bundledPackages', () => {
  it('finds installed packages and those copied into their files', () => {
    const files = {
      'src/main.ts': '',
      '../../node_modules/.pnpm/a@1/node_modules/@x/a/dist/i.js':
        '//#region ../../node_modules/.pnpm/b@2/node_modules/b/index.js\n//#region src/own.ts\n',
    };

    const { installed, copied } = bundledPackages(Object.keys(files), (path) => files[path]);

    expect([...installed]).toEqual([['@x/a', '../../node_modules/.pnpm/a@1/node_modules/@x/a']]);
    expect(copied).toEqual(['b']);
  });
});

describe('the made file', () => {
  const folder = mkdtempSync(join(tmpdir(), 'elysion-mcp-spec-'));
  let file;

  beforeAll(async () => {
    file = await makePackage(VERSION, folder);
  }, 60_000);
  afterAll(() => rmSync(folder, { recursive: true, force: true }));

  const content = (path) =>
    execFileSync('tar', ['-xzOf', file, `package/${path}`], { encoding: 'utf8' });

  it('has the program, the licenses and no dependency', () => {
    expect(basename(file)).toBe(`elysion-mcp-${VERSION}.tgz`);
    const names = execFileSync('tar', ['-tzf', file], { encoding: 'utf8' }).trim().split('\n');
    expect(names.sort()).toEqual([
      'package/LICENSE-APACHE',
      'package/LICENSE-MIT',
      'package/THIRD-PARTY-LICENSES.txt',
      'package/dist/main.js',
      'package/package.json',
    ]);
    expect(JSON.parse(content('package.json'))).toEqual(manifestOf(source, VERSION));
    const licenses = content('THIRD-PARTY-LICENSES.txt');
    for (const name of ['@modelcontextprotocol/server ', 'zod ', 'ajv\n']) {
      expect(licenses).toContain(`\n${name}`);
    }
    // Only what Node brings is imported.
    const imports = [...content('dist/main.js').matchAll(/^import [^\n]*? from "([^"]+)";$/gm)];
    expect(imports.length).toBeGreaterThan(0);
    expect(imports.map(([, name]) => name).filter((name) => !isBuiltin(name))).toEqual([]);
  });

  // The file by its address, as the guide says, in a folder outside the workspace and with an empty cache. The registry is
  // this server too, which has only the file: a dependency to install would fail the start.
  it('starts with npx and the address of the file, and lists the tools', async () => {
    const requests = [];
    const server = createServer((request, response) => {
      requests.push(request.url);
      if (request.url === `/${basename(file)}`) {
        response.end(readFileSync(file));
      } else if (request.url === '/public/v1/me') {
        response.end(JSON.stringify({ scopes: ['boards:read'] }));
      } else {
        response.writeHead(404).end('{}');
      }
    });
    await new Promise((resolve) => server.listen(0, 'localhost', resolve));
    onTestFinished(() => void server.close());
    const address = `http://localhost:${server.address().port}`;

    // Without what pnpm puts into the environment of a script, which would send npm to its settings.
    const env = Object.fromEntries(
      Object.entries(process.env).filter(([name]) => !/^(npm|pnpm)_/i.test(name)),
    );
    const client = new Client({ name: 'test', version: '1.0.0' });
    await client.connect(
      new StdioClientTransport({
        command: 'npx',
        args: ['-y', `${address}/${basename(file)}`],
        cwd: folder,
        env: {
          ...env,
          npm_config_cache: join(folder, 'cache'),
          npm_config_userconfig: join(folder, 'npmrc'),
          npm_config_registry: address,
          npm_config_update_notifier: 'false',
          npm_config_audit: 'false',
          ELYSION_URL: address,
          ELYSION_TOKEN: 'elp_secret',
        },
      }),
    );
    onTestFinished(() => client.close());

    expect(client.getServerVersion()).toMatchObject({ name: 'elysion', version: VERSION });
    const { tools } = await client.listTools();
    expect(tools.map(({ name }) => name).sort()).toEqual([
      'list_boards',
      'list_rooms',
      'list_templates',
      'preview_carry_over',
      'read_board',
    ]);
    // npm may ask for the file more than once, but for nothing else.
    expect([...new Set(requests)]).toEqual([`/${basename(file)}`, '/public/v1/me']);
  }, 60_000);
});
