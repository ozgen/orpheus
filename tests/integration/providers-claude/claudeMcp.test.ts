import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { ClaudeAdapter } from '../../../src/providers/claude/claudeAdapter.ts';
import { createMcpServerHost } from '../../../src/providers/mcp/mcpServerHost.ts';
import { FileStorage } from '../../../src/storage/storage.ts';
import { AccountStore } from '../../../src/accounts/accounts.ts';
import { AgentStore } from '../../../src/agents/agents.ts';
import { SessionStore } from '../../../src/sessions/sessions.ts';
import { Orchestration } from '../../../src/orchestration/orchestration.ts';

const fixture = fileURLToPath(new URL('../../fixtures/claude/fakeClaude.ts', import.meta.url));
const bridge = fileURLToPath(new URL('../../../src/providers/mcp/mcpBridge.ts', import.meta.url));

test('fake Claude uses the existing bridge with host-bound identity and no approval tool', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'orpheus-claude-mcp-'));
  const storage = new FileStorage(dir);
  const accounts = new AccountStore(storage),
    agents = new AgentStore(storage, accounts),
    sessions = new SessionStore(storage);
  let stops = 0;
  const orchestration = new Orchestration(
    agents,
    sessions,
    () => {
      throw new Error('No provider execution');
    },
    async () => [],
  );
  const adapter = new ClaudeAdapter(
    (request) =>
      spawn(process.execPath, ['--experimental-strip-types', fixture, ...request.args], {
        stdio: ['pipe', 'pipe', 'pipe'],
        env: { CLAUDE_CONFIG_DIR: dir },
      }),
    async (id) => {
      const host = createMcpServerHost(
        'claude',
        '',
        {
          agents,
          sessions,
          orchestration,
          listAvailableTeammates: async () => [],
          refresh: async () => {},
        },
        () => {},
        id,
      );
      const { ipcPath, token } = await host.start();
      return {
        servers: {
          orpheus: {
            command: process.execPath,
            args: ['--experimental-strip-types', bridge, ipcPath],
            env: { ORPHEUS_MCP_TOKEN: token },
          },
        },
        stop: async () => {
          stops++;
          await host.stop();
        },
      };
    },
  );
  try {
    await accounts.create({
      id: 'claude',
      provider: 'claude',
      label: 'Offline',
      credentialHandle: {},
    });
    await agents.create({ id: 'c', alias: 'claude', provider: 'claude', accountId: 'claude' });
    await sessions.create('s');
    await adapter.connect({ executable: '/fake-only', configDirectory: dir });
    for (let attempt = 0; attempt < 2; attempt++) {
      const ref = await sessions.getThreadRef('s', 'c');
      const { threadRef } = await adapter.submitPrompt(ref, 'mcp', {
        onThreadReady: (id) => sessions.setThreadRef('s', 'c', id),
      });
      const text: string[] = [];
      for await (const event of adapter.streamResponse(threadRef)) {
        assert.notEqual(event.type, 'error');
        if (event.type === 'delta') text.push(event.text);
      }
      const result = JSON.parse(text.join(''));
      assert.deepEqual(result.tools.sort(), [
        'delegate_task',
        'get_plan',
        'list_teammates',
        'propose_plan',
      ]);
      assert.equal(
        result.found.isError,
        undefined,
        'forged metadata must not override the bound identity',
      );
      assert.equal(result.denied.isError, true);
      assert.equal(stops, attempt + 1);
    }
  } finally {
    await adapter.shutdown();
    await rm(dir, { recursive: true, force: true });
  }
});
