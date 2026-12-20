import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { once } from 'node:events';
import { JsonRpcClient, JsonRpcError } from '../../../src/providers/codex/jsonRpcClient.ts';
import { resolveCodexBinaryPathForCurrentPlatform } from '../../../src/providers/codex/binaryResolver.ts';

const windowsSandboxArgs = process.platform === 'win32' ? ['-c', 'windows.sandbox="elevated"'] : [];
const offlineArgs = ['-c', 'features.plugins=false'];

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
      ['app-server', ...offlineArgs, ...windowsSandboxArgs],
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
        permissions: experimentalApi ? 'orpheus-protocol' : undefined,
        config: {
          'permissions.orpheus-protocol': {
            filesystem: { ':root': 'read' },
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
        assert.equal(result.activePermissionProfile.id, 'orpheus-protocol');
      }
    } finally {
      await client.close();
      await rm(dir, { recursive: true, force: true });
    }
  });
}

test('pinned native filesystem policy reads its directory and denies an unrelated repository (no inference)', async () => {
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
  const filesystem =
    process.platform === 'win32'
      ? `{":root"="read",${JSON.stringify(privateRepo)}="deny"}`
      : `{":minimal"="read",${reads.map((path) => `${JSON.stringify(path)}="read"`).join(',')}}`;
  client.spawn(
    binary,
    [
      'app-server',
      ...offlineArgs,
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
    if (process.platform === 'win32') {
      // The pinned elevated sandbox rejects default-deny reads; verify it fails closed.
      await assert.rejects(
        client.request('thread/start', {
          cwd: conversation,
          ephemeral: true,
          approvalPolicy: 'never',
          permissions: 'orpheus-minimal',
          config: {
            'permissions.orpheus-minimal': {
              filesystem: { ':minimal': 'read', [conversation]: 'read' },
              network: { enabled: false },
            },
          },
        }),
        /elevated Windows sandbox requires effective `:root` read access/,
      );
    }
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
    const deniedFile = join(privateRepo, 'denied.txt');
    const denied = client.request<{ exitCode: number; stdout: string }>('command/exec', {
      command: read(deniedFile),
      cwd: conversation,
    });
    if (process.platform === 'win32') {
      await assert.rejects(denied, (error) => {
        assert.ok(error instanceof JsonRpcError);
        assert.equal(error.code, -32603);
        assert.match(error.message, /sandbox denied exec error, exit code: 1, stdout: , stderr:/);
        assert.ok(error.message.includes(`EPERM: operation not permitted, open '${deniedFile}'`));
        return true;
      });
    } else {
      const result = await denied;
      assert.notEqual(result.exitCode, 0);
      assert.equal(result.stdout, '');
    }
  } finally {
    await client.close();
    await rm(dir, { recursive: true, force: true });
  }
});
