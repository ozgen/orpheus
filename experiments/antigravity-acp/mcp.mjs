import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { randomUUID } from 'node:crypto';
import { createMcpServerHost } from '../../src/providers/mcp/mcpServerHost.ts';
import { FileStorage } from '../../src/storage/storage.ts';
import { AccountStore } from '../../src/accounts/accounts.ts';
import { AgentStore } from '../../src/agents/agents.ts';
import { SessionStore } from '../../src/sessions/sessions.ts';
import { Orchestration } from '../../src/orchestration/orchestration.ts';

export async function createProbeMcp(root, threadId) {
  const directory = join(root, `mcp-fixture-${randomUUID()}`);
  await mkdir(directory, { mode: 0o700 });
  const storage = new FileStorage(directory);
  const accounts = new AccountStore(storage);
  const agents = new AgentStore(storage, accounts);
  const sessions = new SessionStore(storage);
  // This fixture reuses an existing discriminator; no provider adapter is registered.
  await accounts.create({
    id: 'poc',
    provider: 'codex',
    label: 'MCP fixture',
    credentialHandle: {},
  });
  await agents.create({ id: 'poc', provider: 'codex', alias: 'poc', accountId: 'poc' });
  await sessions.create('poc');
  await sessions.setThreadRef('poc', 'poc', threadId);
  const orchestration = new Orchestration(
    agents,
    sessions,
    () => {
      throw new Error('Other provider execution is disabled in this PoC');
    },
    async () => [],
  );
  const messages = [];
  const host = createMcpServerHost(
    'poc',
    '',
    {
      agents,
      sessions,
      orchestration,
      listAvailableTeammates: async () => [],
      refresh: async () => {},
    },
    (message) => {
      messages.push(message);
      console.log(JSON.stringify({ mcpHost: message }));
    },
    threadId,
  );
  const { ipcPath, token } = await host.start();
  return {
    host,
    messages,
    server: {
      name: 'orpheus',
      command: process.execPath,
      args: [
        '--experimental-strip-types',
        fileURLToPath(new URL('../../src/providers/mcp/mcpBridge.ts', import.meta.url)),
        ipcPath,
      ],
      env: [{ name: 'ORPHEUS_MCP_TOKEN', value: token }],
    },
  };
}
