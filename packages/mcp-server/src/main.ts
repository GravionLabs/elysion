#!/usr/bin/env node
import { Console } from 'node:console';
import { readFileSync } from 'node:fs';
import { serveStdio } from '@modelcontextprotocol/server/stdio';
import { createElysionClient } from './elysion-client.js';
import { createServer, offerOf } from './server.js';
import { readSettings, type Settings, SettingsError } from './settings.js';

// stdout belongs to the protocol: what a library logs goes to stderr too.
globalThis.console = new Console(process.stderr, process.stderr);

async function start(): Promise<void> {
  let settings: Settings;
  try {
    settings = readSettings(process.env, (path) => readFileSync(path, 'utf8'));
  } catch (error) {
    if (!(error instanceof SettingsError)) throw error;
    console.error(error.message);
    process.exitCode = 1;
    return;
  }
  const client = createElysionClient(settings, fetch);
  const offer = await offerOf(client);
  if (offer.problem) console.error(offer.problem);
  serveStdio(() => createServer(client, offer), {
    // Only the kind of error: its message could have a part of a message of the protocol in it.
    onerror: (error) => console.error(`MCP: ${error.name}`),
  });
}

await start();
