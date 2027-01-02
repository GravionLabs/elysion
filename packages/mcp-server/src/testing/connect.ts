import { Client, InMemoryTransport } from '@modelcontextprotocol/client';
import { onTestFinished } from 'vitest';
import type { ElysionClient } from '../elysion-client.js';
import { createServer, type Offer, offerOf } from '../server.js';

/** A client of Elysion that has only the named answers. */
export function fakeElysion(answers: Partial<ElysionClient>): ElysionClient {
  const missing = () => Promise.reject(new Error('This call was not expected.'));
  return {
    me: () => Promise.resolve({ scopes: ['boards:read'] }),
    listBoards: missing,
    listRooms: missing,
    listTemplates: missing,
    readElements: missing,
    createBoard: missing,
    writeElements: missing,
    ...answers,
  };
}

/** An MCP client that talks to the server in this process. */
export async function connect(elysion: ElysionClient, offer?: Offer): Promise<Client> {
  const server = createServer(elysion, offer ?? (await offerOf(elysion)));
  const client = new Client({ name: 'test', version: '1.0.0' });
  const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
  await Promise.all([server.connect(serverSide), client.connect(clientSide)]);
  onTestFinished(() => client.close());
  return client;
}

export async function call(elysion: ElysionClient, name: string, input: object = {}) {
  const client = await connect(elysion);
  const result = await client.callTool({ name, arguments: { ...input } });
  const [content] = result.content;
  return {
    isError: result.isError === true,
    text: content?.type === 'text' ? content.text : '',
    data: result.structuredContent as Record<string, unknown> | undefined,
  };
}
