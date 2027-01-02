import * as z from 'zod/v4';
import { CURSOR, defineTool, NEXT } from './tool.js';

const PAGE = 50;
/** A search reads large pages, and not more than these in one call: each counts against the rate limit. */
const SEARCH_PAGE = 200;
const SEARCH_REQUESTS = 10;

const comparable = (text: string) => text.normalize('NFKC').toLowerCase();

export const listBoards = defineTool({
  name: 'list_boards',
  title: 'List boards',
  description:
    'Lists the boards of the person in Elysion, newest first, with their ids. Use it to find a board by its name, such as the last retrospective, before you read it with read_board. A search can end with a `next` and few or no boards: older boards are then not searched yet.',
  scope: 'boards:read',
  input: z.object({
    search: z
      .string()
      .max(200)
      .optional()
      .describe('Only boards with this text in their name; upper and lower case do not matter.'),
    roomId: z.guid().optional().describe('Only boards of this room (an id of list_rooms).'),
    cursor: CURSOR,
  }),
  output: z.object({
    boards: z.array(
      z.object({
        id: z.string(),
        name: z.string(),
        createdAt: z.string(),
        roomId: z.string().nullable().describe('The room the board is in, or null.'),
      }),
    ),
    next: NEXT,
  }),
  async run(client, { search, roomId, cursor }) {
    const wanted = comparable(search?.trim() ?? '');
    if (wanted === '') {
      const { items, next } = await client.listBoards({ limit: PAGE, cursor, roomId });
      return { boards: items, next };
    }
    const boards = [];
    let next: string | null = cursor ?? null;
    for (let request = 0; request < SEARCH_REQUESTS && boards.length < PAGE; request++) {
      // One after the other: each page has the cursor of the next one.
      // oxlint-disable-next-line no-await-in-loop -- see above
      const page = await client.listBoards({
        limit: SEARCH_PAGE,
        cursor: next ?? undefined,
        roomId,
      });
      boards.push(...page.items.filter(({ name }) => comparable(name).includes(wanted)));
      next = page.next;
      if (next === null) break;
    }
    return { boards, next };
  },
});
