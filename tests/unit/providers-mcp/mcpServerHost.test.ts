import { test } from 'node:test';
import assert from 'node:assert/strict';
import { connect } from 'node:net';
import { once } from 'node:events';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { FileStorage } from '../../../src/storage/storage.ts';
import { AccountStore } from '../../../src/accounts/accounts.ts';
import { AgentStore } from '../../../src/agents/agents.ts';
import { SessionStore } from '../../../src/sessions/sessions.ts';
import { Orchestration } from '../../../src/orchestration/orchestration.ts';
import { createFakeCodexAdapter } from '../orchestration/fakes/fakeCodexAdapter.ts';
import { createMcpServerHost } from '../../../src/providers/mcp/mcpServerHost.ts';
import { SocketTransport } from '../../../src/providers/mcp/socketTransport.ts';
import type { McpToolDeps } from '../../../src/providers/mcp/orpheusMcpTools.ts';

async function setup(boundThreadId?: string) {
  const dir = await mkdtemp(join(tmpdir(), 'orpheus-test-'));
  const storage = new FileStorage(dir);
  const accounts = new AccountStore(storage);
  const agents = new AgentStore(storage, accounts);
  const sessions = new SessionStore(storage);
  await accounts.create({ id: 'acc-1', provider: 'codex', label: 'Primary', credentialHandle: {} });
  await agents.create({ id: 'agent-1', alias: 'coder', accountId: 'acc-1', provider: 'codex' });
  await agents.create({
    id: 'agent-2',
    alias: 'reviewer',
    accountId: 'acc-1',
    provider: 'codex',
    delegationAuthorization: 'allow',
  });
  await sessions.create('session-1');
  await sessions.setThreadRef('session-1', 'agent-1', 'thread-caller');
  const adapter = createFakeCodexAdapter();
  const orchestration = new Orchestration(
    agents,
    sessions,
    () => adapter,
    async () => [],
    async () => true,
  );
  const toolDeps: McpToolDeps = {
    agents,
    sessions,
    orchestration,
    listAvailableTeammates: async (excludingAgentId) =>
      (await agents.list())
        .filter((a) => a.id !== excludingAgentId)
        .map((a) => ({ alias: a.alias, displayName: a.displayName, role: a.role })),
    refresh: async () => {},
  };
  const logs: string[] = [];
  const host = createMcpServerHost(
    'acc-1',
    dir,
    toolDeps,
    (message) => logs.push(message),
    boundThreadId,
  );
  return { dir, host, logs };
}

async function connectAuthenticatedClient(ipcPath: string, token: string) {
  const socket = connect(ipcPath);
  await new Promise<void>((resolve, reject) => {
    socket.once('connect', () => resolve());
    socket.once('error', reject);
  });
  socket.write(token + '\n');
  const transport = new SocketTransport(socket);
  const client = new Client({ name: 'test-client', version: '0.0.1' });
  await client.connect(transport as unknown as Parameters<typeof client.connect>[0]);
  return { client, socket };
}

test('a correctly authenticated connection can list tools and call one', async () => {
  const { dir, host } = await setup();
  try {
    const { ipcPath, token } = await host.start();
    const { client, socket } = await connectAuthenticatedClient(ipcPath, token);
    try {
      const tools = await client.listTools();
      assert.deepEqual(tools.tools.map((t) => t.name).sort(), [
        'delegate_task',
        'get_plan',
        'list_teammates',
        'propose_plan',
      ]);
      const result = await client.callTool({
        name: 'list_teammates',
        arguments: {},
        _meta: { threadId: 'thread-caller' },
      });
      assert.equal(result.isError, undefined);
    } finally {
      socket.destroy();
    }
  } finally {
    await host.stop();
    await rm(dir, { recursive: true, force: true });
  }
});

test('a connection with no token is rejected — the listener never processes MCP protocol bytes', async () => {
  const { dir, host, logs } = await setup();
  try {
    const { ipcPath } = await host.start();
    const socket = connect(ipcPath);
    await new Promise<void>((resolve, reject) => {
      socket.once('connect', () => resolve());
      socket.once('error', reject);
    });
    socket.write(JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list' }) + '\n');
    await new Promise<void>((resolve) => socket.once('close', () => resolve()));
    assert.ok(logs.some((m) => m.includes('rejected an unauthenticated connection')));
  } finally {
    await host.stop();
    await rm(dir, { recursive: true, force: true });
  }
});

test('a connection with the wrong token is rejected', async () => {
  const { dir, host } = await setup();
  try {
    const { ipcPath } = await host.start();
    const socket = connect(ipcPath);
    await new Promise<void>((resolve, reject) => {
      socket.once('connect', () => resolve());
      socket.once('error', reject);
    });
    socket.write('not-the-real-token\n');
    await new Promise<void>((resolve) => socket.once('close', () => resolve()));
  } finally {
    await host.stop();
    await rm(dir, { recursive: true, force: true });
  }
});

test('a stale token from a previous generation is rejected after the host restarts (token rotation)', async () => {
  const { dir, host } = await setup();
  try {
    const first = await host.start();
    const second = await host.start();
    assert.notEqual(first.token, second.token);
    const socket = connect(second.ipcPath);
    await new Promise<void>((resolve, reject) => {
      socket.once('connect', () => resolve());
      socket.once('error', reject);
    });
    socket.write(first.token + '\n');
    await new Promise<void>((resolve) => socket.once('close', () => resolve()));
  } finally {
    await host.stop();
    await rm(dir, { recursive: true, force: true });
  }
});

test('malformed bytes after a valid token close only that connection, never crash the host', async () => {
  const { dir, host } = await setup();
  try {
    const { ipcPath, token } = await host.start();
    const bad = connect(ipcPath);
    await new Promise<void>((resolve, reject) => {
      bad.once('connect', () => resolve());
      bad.once('error', reject);
    });
    bad.write(token + '\nthis is not json at all\n');
    await new Promise<void>((resolve) => bad.once('close', () => resolve()));

    const { client, socket } = await connectAuthenticatedClient(ipcPath, token);
    try {
      const result = await client.callTool({
        name: 'list_teammates',
        arguments: {},
        _meta: { threadId: 'thread-caller' },
      });
      assert.equal(result.isError, undefined);
    } finally {
      socket.destroy();
    }
  } finally {
    await host.stop();
    await rm(dir, { recursive: true, force: true });
  }
});

test('two concurrent authenticated connections are handled independently, with no cross-talk', async () => {
  const { dir, host } = await setup();
  try {
    const { ipcPath, token } = await host.start();
    const a = await connectAuthenticatedClient(ipcPath, token);
    const b = await connectAuthenticatedClient(ipcPath, token);
    try {
      const [resultA, resultB] = await Promise.all([
        a.client.callTool({
          name: 'list_teammates',
          arguments: {},
          _meta: { threadId: 'thread-caller' },
        }),
        b.client.callTool({
          name: 'list_teammates',
          arguments: {},
          _meta: { threadId: 'thread-caller' },
        }),
      ]);
      assert.equal(resultA.isError, undefined);
      assert.equal(resultB.isError, undefined);
    } finally {
      a.socket.destroy();
      b.socket.destroy();
    }
  } finally {
    await host.stop();
    await rm(dir, { recursive: true, force: true });
  }
});

test('stop() closes every live connection, not just the listener', async () => {
  const { dir, host } = await setup();
  try {
    const { ipcPath, token } = await host.start();
    const { socket } = await connectAuthenticatedClient(ipcPath, token);
    const closed = new Promise<void>((resolve) => socket.once('close', () => resolve()));
    await host.stop();
    await closed;
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('binds successfully even when codexHome is a realistically deep VS Code globalStorage path that alone would exceed the Unix socket path limit', async () => {
  // A realistic globalStorage account path exceeds the 103-byte socket path limit.
  const accountId = 'a1b2c3d4-e5f6-47a8-9b0c-1d2e3f4a5b6c';
  const codexHome = join(
    '/Users/mehmetozgen/Library/Application Support/Code - Insiders/User/globalStorage',
    'orpheus-project.orpheus',
    'codex',
    accountId,
  );
  assert.ok(
    Buffer.byteLength(join(codexHome, 'mcp.sock'), 'utf8') > 103,
    'test setup sanity check: this path must actually be long enough to have triggered the original bug',
  );

  const toolDeps: McpToolDeps = {
    agents: { list: async () => [] } as never,
    sessions: { list: async () => [] } as never,
    orchestration: {} as never,
    listAvailableTeammates: async () => [],
    refresh: async () => {},
  };
  const host = createMcpServerHost(accountId, codexHome, toolDeps);
  try {
    const { ipcPath } = await host.start();
    assert.ok(
      Buffer.byteLength(ipcPath, 'utf8') <= 103,
      `resolved socket path must fit within the Unix socket limit, got ${ipcPath}`,
    );
    assert.equal(ipcPath.startsWith(codexHome), false);
  } finally {
    await host.stop();
  }
});

test('assertUnixSocketPathFits rejects an over-limit path with an actionable error, before anything binds', async () => {
  const { assertUnixSocketPathFits } = await import('../../../src/providers/mcp/mcpServerHost.ts');
  const tooLong = '/'.repeat(104);
  assert.throws(() => assertUnixSocketPathFits(tooLong), /104 bytes.*103-byte limit/);
  assert.doesNotThrow(() => assertUnixSocketPathFits('/'.repeat(103)));
});

test('stop() removes the IPC endpoint and any private temp directory', async () => {
  const { stat } = await import('node:fs/promises');
  const toolDeps: McpToolDeps = {
    agents: { list: async () => [] } as never,
    sessions: { list: async () => [] } as never,
    orchestration: {} as never,
    listAvailableTeammates: async () => [],
    refresh: async () => {},
  };
  const host = createMcpServerHost('acc-1', '/unused', toolDeps);
  const { ipcPath } = await host.start();
  try {
    if (process.platform !== 'win32') await stat(join(ipcPath, '..'));
    await host.stop();
    if (process.platform === 'win32')
      await assert.rejects(once(connect(ipcPath), 'connect'), /ENOENT/);
    else await assert.rejects(() => stat(join(ipcPath, '..')), /ENOENT/);
  } finally {
    await host.stop();
  }
});

test('a restart (token rotation) cleans up the previous temp directory, not just the previous listener', async () => {
  const { stat } = await import('node:fs/promises');
  const toolDeps: McpToolDeps = {
    agents: { list: async () => [] } as never,
    sessions: { list: async () => [] } as never,
    orchestration: {} as never,
    listAvailableTeammates: async () => [],
    refresh: async () => {},
  };
  const host = createMcpServerHost('acc-1', '/unused', toolDeps);
  try {
    const first = await host.start();
    const firstDir = join(first.ipcPath, '..');
    const second = await host.start();
    assert.notEqual(first.ipcPath, second.ipcPath);
    if (process.platform === 'win32')
      await assert.rejects(once(connect(first.ipcPath), 'connect'), /ENOENT/);
    else await assert.rejects(() => stat(firstDir), /ENOENT/);
  } finally {
    await host.stop();
  }
});

test('a tool call reaching the handler is logged (sanitized: tool name and account only) on both success and failure, with the specific reason on failure', async () => {
  const { dir, host, logs } = await setup();
  try {
    const { ipcPath, token } = await host.start();

    const ok = await connectAuthenticatedClient(ipcPath, token);
    try {
      await ok.client.callTool({
        name: 'list_teammates',
        arguments: {},
        _meta: { threadId: 'thread-caller' },
      });
    } finally {
      ok.socket.destroy();
    }
    assert.ok(
      logs.some((m) => m.includes('received tools/call "list_teammates"') && m.includes('acc-1')),
    );
    assert.ok(
      logs.some((m) => m.includes('tools/call "list_teammates"') && m.includes('succeeded')),
    );

    const failing = await connectAuthenticatedClient(ipcPath, token);
    try {
      // Omit threadId to verify that the specific rejection reason is logged.
      await failing.client.callTool({ name: 'list_teammates', arguments: {} });
    } finally {
      failing.socket.destroy();
    }
    assert.ok(
      logs.some(
        (m) =>
          m.includes('tools/call "list_teammates"') &&
          m.includes('failed') &&
          m.includes('did not carry a thread identity'),
      ),
    );
  } finally {
    await host.stop();
    await rm(dir, { recursive: true, force: true });
  }
});

test('session-bound MCP ignores missing or forged provider metadata', async () => {
  const { dir, host } = await setup('thread-caller');
  try {
    const { ipcPath, token } = await host.start();
    assert.equal(host.isConnected?.(), false);
    const { client, socket } = await connectAuthenticatedClient(ipcPath, token);
    try {
      for (const meta of [undefined, { threadId: 'forged-thread' }]) {
        const result = await client.callTool({
          name: 'list_teammates',
          arguments: {},
          _meta: meta,
        });
        assert.equal(result.isError, undefined);
        assert.equal(host.isConnected?.(), true);
        assert.match(JSON.stringify(result.content), /reviewer/);
      }
    } finally {
      await client.close();
      socket.destroy();
    }
  } finally {
    await host.stop();
    assert.equal(host.isConnected?.(), false);
    await rm(dir, { recursive: true, force: true });
  }
});
