import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { JsonRpcClient } from '../../../src/providers/codex/jsonRpcClient.ts';
import { resolveCodexBinaryPathForCurrentPlatform } from '../../../src/providers/codex/binaryResolver.ts';

// No authentication and no turn/start: these tests cannot consume inference quota.
for (const experimentalApi of [false, true]) {
  test(`pinned runtime enforces experimentalApi=${experimentalApi} for dynamic tool registration`, async () => {
    const dir = await mkdtemp(join(tmpdir(), 'orpheus-real-protocol-'));
    const client = new JsonRpcClient();
    const env: NodeJS.ProcessEnv = { ...process.env, CODEX_HOME: dir };
    delete env.OPENAI_API_KEY;
    delete env.CODEX_API_KEY;
    delete env.ACCESS_TOKEN;
    client.spawn(resolveCodexBinaryPathForCurrentPlatform(), ['app-server'], env, dir);
    try {
      await client.request('initialize', {
        clientInfo: { name: 'orpheus-test', version: '0.0.1' },
        capabilities: { experimentalApi, requestAttestation: false },
      });
      client.notify('initialized');
      const start = client.request<{
        thread: { id: string };
        activePermissionProfile: { id: string };
      }>('thread/start', {
        cwd: dir,
        ephemeral: true,
        approvalPolicy: 'never',
        permissions: experimentalApi ? 'orpheus-conversation' : undefined,
        config: {
          'permissions.orpheus-conversation': {
            filesystem: { ':minimal': 'read', [dir]: 'read' },
            network: { enabled: false },
          },
        },
        dynamicTools: [
          {
            type: 'function',
            name: 'delegate_to_agent',
            description: 'Protocol smoke test',
            inputSchema: { type: 'object', properties: {} },
          },
        ],
      });
      if (!experimentalApi)
        await assert.rejects(
          start,
          /error -32600: thread\/start.dynamicTools requires experimentalApi capability/,
        );
      else {
        const result = await start;
        assert.ok(result.thread.id);
        assert.equal(result.activePermissionProfile.id, 'orpheus-conversation');
      }
    } finally {
      client.dispose();
      await rm(dir, { recursive: true, force: true });
    }
  });
}

test('pinned native conversation profile reads its directory and denies an unrelated repository (no inference)', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'orpheus-native-boundary-'));
  const home = join(dir, 'runtime');
  const conversation = join(dir, 'conversation');
  const privateRepo = join(dir, 'private-repo');
  await Promise.all([home, conversation, privateRepo].map((path) => mkdir(path)));
  await writeFile(join(conversation, 'allowed.txt'), 'allowed');
  await writeFile(join(privateRepo, 'denied.txt'), 'private');
  const client = new JsonRpcClient();
  const env: NodeJS.ProcessEnv = { ...process.env, CODEX_HOME: home };
  delete env.OPENAI_API_KEY;
  delete env.CODEX_API_KEY;
  delete env.ACCESS_TOKEN;
  const filesystem = `{":minimal"="read",${JSON.stringify(conversation)}="read"}`;
  client.spawn(
    resolveCodexBinaryPathForCurrentPlatform(),
    [
      'app-server',
      '-c',
      'default_permissions="orpheus-conversation"',
      '-c',
      `permissions.orpheus-conversation.filesystem=${filesystem}`,
      '-c',
      'permissions.orpheus-conversation.network.enabled=false',
    ],
    env,
    conversation,
  );
  try {
    await client.request('initialize', {
      clientInfo: { name: 'orpheus-test', version: '0.0.1' },
      capabilities: { experimentalApi: true, requestAttestation: false },
    });
    client.notify('initialized');
    const allowed = await client.request<{ exitCode: number; stdout: string }>('command/exec', {
      command: ['/bin/cat', join(conversation, 'allowed.txt')],
      cwd: conversation,
      permissionProfile: 'orpheus-conversation',
    });
    assert.equal(allowed.exitCode, 0);
    assert.equal(allowed.stdout, 'allowed');
    const denied = await client.request<{ exitCode: number; stdout: string }>('command/exec', {
      command: ['/bin/cat', join(privateRepo, 'denied.txt')],
      cwd: conversation,
      permissionProfile: 'orpheus-conversation',
    });
    assert.notEqual(denied.exitCode, 0);
    assert.equal(denied.stdout, '');
  } finally {
    client.dispose();
    await rm(dir, { recursive: true, force: true });
  }
});
