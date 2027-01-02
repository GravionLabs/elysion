import { describe, expect, it } from 'vitest';
import * as z from 'zod/v4';
import { ElysionError } from './elysion-client.js';
import { offerOf } from './server.js';
import { connect, fakeElysion } from './testing/connect.js';
import { defineTool } from './tools/tool.js';

const withScopes = (...scopes: string[]) => fakeElysion({ me: () => Promise.resolve({ scopes }) });
const namesOf = (tools: readonly { name: string }[]) => tools.map(({ name }) => name);
const READING = ['list_boards', 'list_rooms', 'list_templates', 'read_board'];

const tool = (name: string, scope: 'boards:read' | 'boards:write') =>
  defineTool({
    name,
    title: name,
    description: name,
    scope,
    input: z.object({}),
    output: z.object({}),
    run: () => Promise.resolve({}),
  });

describe('the tools on offer', () => {
  it('are described, with schemas and the mark for reading', async () => {
    const client = await connect(withScopes('boards:read'));
    const { tools } = await client.listTools();

    expect(namesOf(tools)).toEqual(READING);
    for (const { description, inputSchema, outputSchema, annotations } of tools) {
      expect(description).toMatch(/Use it (when|to)/);
      expect(inputSchema.type).toBe('object');
      expect(outputSchema?.['required']).toContain('notice');
      expect(annotations?.readOnlyHint).toBe(true);
    }
  });

  it('are none without boards:read, and the missing scope is named', async () => {
    const elysion = withScopes('boards:write');
    const offer = await offerOf(elysion);
    expect(offer.problem).toMatch(/lacks the scope "boards:read"/);

    const client = await connect(elysion, offer);
    expect((await client.listTools()).tools).toEqual([]);
    expect(client.getInstructions()).toContain('lacks the scope "boards:read"');
  });

  it('write only with boards:write', async () => {
    const tools = [tool('look', 'boards:read'), tool('change', 'boards:write')];
    const offered = async (...scopes: string[]) =>
      namesOf((await offerOf(withScopes(...scopes), tools)).tools);
    expect(await offered('boards:read')).toEqual(['look']);
    expect(await offered('boards:read', 'boards:write')).toEqual(['look', 'change']);

    const client = await connect(withScopes(), { tools });
    const marks = (await client.listTools()).tools.map((each) => each.annotations?.readOnlyHint);
    expect(marks).toEqual([true, false]);
  });

  it('read when the start got no answer, and the reason is named', async () => {
    const elysion = fakeElysion({ me: () => Promise.reject(new ElysionError('Nobody is there.')) });
    const offer = await offerOf(elysion);
    expect(namesOf(offer.tools)).toEqual(READING);
    expect(offer.problem).toBe('Nobody is there.');
  });
});
