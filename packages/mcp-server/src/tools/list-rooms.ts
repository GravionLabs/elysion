import * as z from 'zod/v4';
import { CURSOR, defineTool, NEXT } from './tool.js';

export const listRooms = defineTool({
  name: 'list_rooms',
  title: 'List rooms',
  description:
    'Lists the rooms of the person in Elysion, newest first. A room groups the boards of a team. Use it when the person names a team or a room, then give its id to list_boards.',
  scope: 'boards:read',
  input: z.object({ cursor: CURSOR }),
  output: z.object({
    rooms: z.array(
      z.object({
        id: z.string(),
        name: z.string(),
        createdAt: z.string(),
        role: z.string().describe('The role of the person in the room: Owner, Editor or Viewer.'),
      }),
    ),
    next: NEXT,
  }),
  async run(client, { cursor }) {
    const { items, next } = await client.listRooms({ limit: 50, cursor });
    return { rooms: items, next };
  },
});
