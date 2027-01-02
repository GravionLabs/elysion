import { McpServer } from '@modelcontextprotocol/server';
import { type ElysionClient, ElysionError } from './elysion-client.js';
import { addNotes } from './tools/add-notes.js';
import { createBoard } from './tools/create-board.js';
import { fillFields } from './tools/fill-fields.js';
import { listBoards } from './tools/list-boards.js';
import { listRooms } from './tools/list-rooms.js';
import { listTemplates } from './tools/list-templates.js';
import { readBoard } from './tools/read-board.js';
import type { Tool } from './tools/tool.js';

const TOOLS: readonly Tool[] = [
  listBoards,
  listRooms,
  listTemplates,
  readBoard,
  createBoard,
  fillFields,
  addNotes,
];
const READ = 'boards:read';

export interface Offer {
  tools: readonly Tool[];
  /** What the person should know about the start, or nothing. */
  problem?: string;
}

/**
 * Asks Elysion what the token may do and chooses the tools. When there is no answer, those that read are offered all the
 * same: their results say what is wrong, and they work as soon as Elysion does.
 */
export async function offerOf(
  client: Pick<ElysionClient, 'me'>,
  tools: readonly Tool[] = TOOLS,
): Promise<Offer> {
  let scopes: readonly string[];
  try {
    ({ scopes } = await client.me());
  } catch (error) {
    if (!(error instanceof ElysionError)) throw error;
    return { tools: tools.filter(({ scope }) => scope === READ), problem: error.message };
  }
  if (!scopes.includes(READ)) {
    return {
      tools: [],
      problem: `The access token lacks the scope "${READ}", so there are no tools. The person has to make a token with this scope in Elysion (menu under their name, "Access tokens"), put it into the settings of this program and start it again.`,
    };
  }
  return { tools: tools.filter(({ scope }) => scopes.includes(scope)) };
}

export function createServer(client: ElysionClient, { tools, problem }: Offer): McpServer {
  const server = new McpServer(
    // The version is the one of the package, which a release sets (#1391).
    { name: 'elysion', title: 'Elysion', version: '0.0.0' },
    {
      // Also without a tool, so that the list is empty and not an error.
      capabilities: { tools: {} },
      instructions: [
        'Elysion is a whiteboard for workshops. These tools work with the boards of the person who set them up.',
        ...(problem ? [`At the start: ${problem}`] : []),
      ].join('\n'),
    },
  );
  for (const tool of tools) tool.register(server, client);
  return server;
}
