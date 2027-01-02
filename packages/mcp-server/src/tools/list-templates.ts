import * as z from 'zod/v4';
import { CURSOR, defineTool, NEXT } from './tool.js';

export const listTemplates = defineTool({
  name: 'list_templates',
  title: 'List templates',
  description:
    'Lists the templates a new board can start from: those of Elysion first, then those of the person. Use it when the person asks which templates there are or which one suits a workshop.',
  scope: 'boards:read',
  input: z.object({
    language: z
      .enum(['en', 'de'])
      .optional()
      .describe(
        'The language of the templates of Elysion, English without it. Take the one the person writes in.',
      ),
    cursor: CURSOR,
  }),
  output: z.object({
    templates: z.array(
      z.object({
        id: z.string(),
        name: z.string(),
        description: z.string().describe('Empty when it has none.'),
        builtIn: z.boolean().describe('True for a template of Elysion, false for an own one.'),
      }),
    ),
    next: NEXT,
  }),
  async run(client, { language, cursor }) {
    const { items, next } = await client.listTemplates({ limit: 50, cursor, language });
    return { templates: items, next };
  },
});
