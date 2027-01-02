import * as z from 'zod/v4';
import { defineTool } from './tool.js';

export const createBoard = defineTool({
  name: 'create_board',
  title: 'Create a board',
  description:
    'Makes a new board that belongs to the person, empty or from a template with its areas, fields and agenda. Use it when the person asks for a new board or wants to prepare a workshop; list_templates has the templates. Then read it with read_board to see its fields, and give the person the address. Each call makes another board.',
  scope: 'boards:write',
  input: z.object({
    name: z.string().trim().min(1).max(120).describe('The name of the new board.'),
    templateId: z
      .guid()
      .optional()
      .describe(
        'What the board starts with (an id of list_templates). Without it the board is empty.',
      ),
    language: z
      .enum(['en', 'de'])
      .optional()
      .describe(
        'The language of a template of Elysion, English without it. Take the one the workshop is held in. It does not change an own template.',
      ),
    roomId: z
      .guid()
      .optional()
      .describe(
        'The room to make the board in (an id of list_rooms): everybody in the room can then see it. Without it only the person can.',
      ),
  }),
  output: z.object({
    id: z.string(),
    name: z.string(),
    roomId: z.string().nullable().describe('The room the board is in, or null.'),
    url: z.string().describe('The address of the board in the app, for the person.'),
  }),
  async run(client, input) {
    const { id, name, roomId, url } = await client.createBoard(input);
    return { id, name, roomId, url };
  },
});
