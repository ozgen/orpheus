import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { once } from 'node:events';
import { JsonRpcClient } from '../../../src/providers/codex/jsonRpcClient.ts';
import { resolveCodexBinaryPathForCurrentPlatform } from '../../../src/providers/codex/binaryResolver.ts';

const windowsSandboxArgs = process.platform === 'win32' ? ['-c', 'windows.sandbox="elevated"'] : [];

async function setupWindowsSandbox(client: JsonRpcClient): Promise<void> {
  if (process.platform !== 'win32') return;
  const completed = once(client, 'windowsSandbox/setupCompleted');
  const result = await client.request<{ started: boolean }>('windowsSandbox/setupStart', {
    mode: 'elevated',
  });
  assert.equal(result.started, true);
  const [notification] = await completed;
  assert.equal(notification.success, true, notification.error);
}

// No authentication and no turn/start: these tests cannot consume inference quota.
for (const experimentalApi of [false, true]) {
  test(`pinned runtime enforces experimentalApi=${experimentalApi} for dynamic tool registration`, async () => {
    const dir = await mkdtemp(join(tmpdir(), 'orpheus-real-protocol-'));
    const client = new JsonRpcClient();
    const env: NodeJS.ProcessEnv = { ...process.env, CODEX_HOME: dir };
    delete env.OPENAI_API_KEY;
    delete env.CODEX_API_KEY;
    delete env.ACCESS_TOKEN;
    client.spawn(
      resolveCodexBinaryPathForCurrentPlatform(),
      ['app-server', ...windowsSandboxArgs],
      env,
      dir,
    );
    try {
      await client.request('initialize', {
        clientInfo: { name: 'orpheus-test', version: '0.0.1' },
        capabilities: { experimentalApi, requestAttestation: false },
      });
      client.notify('initialized');
      if (experimentalApi) await setupWindowsSandbox(client);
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
      await client.close();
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
  const opensslConfig = join(conversation, 'openssl.cnf');
  await writeFile(opensslConfig, '');
  await writeFile(join(privateRepo, 'denied.txt'), 'private');
  const client = new JsonRpcClient();
  const env: NodeJS.ProcessEnv = { ...process.env, CODEX_HOME: home };
  delete env.OPENAI_API_KEY;
  delete env.CODEX_API_KEY;
  delete env.ACCESS_TOKEN;
  const binary = resolveCodexBinaryPathForCurrentPlatform();
  // Linux re-executes Codex inside its sandbox before launching the reader.
  const reads = [conversation, binary, process.execPath];
  const filesystem = `{":minimal"="read",${reads.map((path) => `${JSON.stringify(path)}="read"`).join(',')}}`;
  client.spawn(
    binary,
    [
      'app-server',
      ...windowsSandboxArgs,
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
    await setupWindowsSandbox(client);
    const read = (file: string) => [
      process.execPath,
      `--openssl-config=${opensslConfig}`,
      '-e',
      'process.stdout.write(require("node:fs").readFileSync(process.argv[1]))',
      file,
    ];
    const allowed = await client.request<{ exitCode: number; stdout: string; stderr: string }>(
      'command/exec',
      {
        command: read(join(conversation, 'allowed.txt')),
        cwd: conversation,
      },
    );
    assert.equal(allowed.exitCode, 0, allowed.stderr);
    assert.equal(allowed.stdout, 'allowed');
    const denied = await client.request<{ exitCode: number; stdout: string }>('command/exec', {
      command: read(join(privateRepo, 'denied.txt')),
      cwd: conversation,
    });
    assert.notEqual(denied.exitCode, 0);
    assert.equal(denied.stdout, '');
  } finally {
    await client.close();
    await rm(dir, { recursive: true, force: true });
  }
});
