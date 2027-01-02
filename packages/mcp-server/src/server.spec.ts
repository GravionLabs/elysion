import { describe, expect, it } from 'vitest';
import { ElysionError } from './elysion-client.js';
import { offerOf } from './server.js';
import { connect, fakeElysion } from './testing/connect.js';

const withScopes = (...scopes: string[]) => fakeElysion({ me: () => Promise.resolve({ scopes }) });
const namesOf = (tools: readonly { name: string }[]) => tools.map(({ name }) => name);
const READING = ['list_boards', 'list_rooms', 'list_templates', 'read_board', 'preview_carry_over'];
const WRITING = ['create_board', 'fill_fields', 'add_notes', 'carry_over'];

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

  it('write only with boards:write, with the mark that they do and do not destroy', async () => {
    const client = await connect(withScopes('boards:read', 'boards:write'));
    const { tools } = await client.listTools();

    expect(namesOf(tools)).toEqual([...READING, ...WRITING]);
    for (const { name, description, annotations } of tools) {
      expect(description).toMatch(/Use it (when|to)/);
      if (WRITING.includes(name)) {
        expect(annotations).toMatchObject({ readOnlyHint: false, destructiveHint: false });
      }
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

  it('read when the start got no answer, and the reason is named', async () => {
    const elysion = fakeElysion({ me: () => Promise.reject(new ElysionError('Nobody is there.')) });
    const offer = await offerOf(elysion);
    expect(namesOf(offer.tools)).toEqual(READING);
    expect(offer.problem).toBe('Nobody is there.');
  });
});
