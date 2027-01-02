import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { createInterface } from 'node:readline';
import { fileURLToPath } from 'node:url';
import { expect, it, onTestFinished } from 'vitest';

// The built program, as an MCP client starts it: `pretest` builds it.
const PROGRAM = fileURLToPath(new URL('../dist/main.js', import.meta.url));
const TOKEN = 'elp_secret';

function start(env: Record<string, string>) {
  const program = spawn(process.execPath, [PROGRAM], { env: { ...process.env, ...env } });
  onTestFinished(() => void program.kill());
  let stderr = '';
  program.stderr.setEncoding('utf8').on('data', (chunk: string) => (stderr += chunk));
  const lines: string[] = [];
  const reader = createInterface({ input: program.stdout }).on('line', (line) => lines.push(line));
  const ended = once(program, 'close');
  return {
    lines,
    /** Sends a request and gives its answer. */
    async ask(message: { id: number; method: string; params: object }) {
      const line = once(reader, 'line');
      program.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', ...message })}\n`);
      const [answer] = (await line) as [string];
      return JSON.parse(answer) as { id: number; result: Record<string, unknown> };
    },
    tell: (method: string) =>
      program.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', method })}\n`),
    async end() {
      program.stdin.end();
      const [code] = (await ended) as [number];
      return { code, stderr };
    },
  };
}

it('answers over stdio with the boards of a server, and writes nothing else to stdout', async () => {
  const answers: Record<string, object> = {
    '/public/v1/me': { scopes: ['boards:read'] },
    '/public/v1/boards?limit=50': {
      items: [{ id: 'b1', name: 'Retro', createdAt: '2026-10-31T09:15:00Z', roomId: null }],
      next: null,
    },
  };
  const server = createServer((request, response) => {
    const answer = answers[request.url ?? ''];
    const allowed = request.headers.authorization === `Bearer ${TOKEN}`;
    response.writeHead(allowed ? (answer ? 200 : 404) : 401).end(JSON.stringify(answer ?? {}));
  });
  await new Promise<void>((resolve) => server.listen(0, 'localhost', resolve));
  onTestFinished(() => void server.close());

  const program = start({
    ELYSION_URL: `http://localhost:${(server.address() as AddressInfo).port}`,
    ELYSION_TOKEN: TOKEN,
  });
  await program.ask({
    id: 1,
    method: 'initialize',
    params: {
      protocolVersion: '2025-06-18',
      capabilities: {},
      clientInfo: { name: 'test', version: '1.0.0' },
    },
  });
  program.tell('notifications/initialized');
  const list = await program.ask({ id: 2, method: 'tools/list', params: {} });
  expect(list.result['tools']).toHaveLength(5);
  const call = await program.ask({
    id: 3,
    method: 'tools/call',
    params: { name: 'list_boards', arguments: {} },
  });
  expect(call.result['structuredContent']).toMatchObject({ boards: [{ id: 'b1' }], next: null });

  expect(await program.end()).toEqual({ code: 0, stderr: '' });
  expect(program.lines.map((line) => (JSON.parse(line) as { id: number }).id)).toEqual([1, 2, 3]);
});

it('ends with one sentence on stderr when a setting is missing', async () => {
  const program = start({ ELYSION_URL: 'https://elysion.example.com', ELYSION_TOKEN: '' });
  const { code, stderr } = await program.end();
  expect(code).toBe(1);
  expect(stderr).toMatch(/^The access token is missing: [^\n]+\n$/);
  expect(program.lines).toEqual([]);
});
