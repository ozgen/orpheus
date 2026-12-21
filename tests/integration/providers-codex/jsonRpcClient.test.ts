import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { JsonRpcClient } from '../../../src/providers/codex/jsonRpcClient.ts';

const fixturePath = fileURLToPath(
  new URL('../../fixtures/codex/fakeAppServer.ts', import.meta.url),
);

function spawnFixtureClient(): JsonRpcClient {
  const client = new JsonRpcClient();
  client.spawn(process.execPath, ['--experimental-strip-types', fixturePath], process.env);
  return client;
}

test('request/response correlation works over real stdio', async () => {
  const client = spawnFixtureClient();
  try {
    const result = await client.request<{ userAgent: string }>('initialize', {});
    assert.equal(result.userAgent, 'fake/0.0.0');
  } finally {
    client.dispose();
  }
});

test('notifications are emitted by method name while a request is pending', async () => {
  const client = spawnFixtureClient();
  try {
    await client.request('initialize', {});
    client.notify('initialized');
    const { thread } = await client.request<{ thread: { id: string } }>('thread/start', {});
    const deltas: string[] = [];
    const done = new Promise<void>((resolve) => {
      client.on('item/agentMessage/delta', (params: { delta: string }) =>
        deltas.push(params.delta),
      );
      client.on('turn/completed', () => resolve());
    });

    await client.request('turn/start', {
      threadId: thread.id,
      input: [{ type: 'text', text: 'hi', text_elements: [] }],
    });
    await done;

    assert.deepEqual(deltas, ['Hello ', 'from fake app-server']);
  } finally {
    client.dispose();
  }
});

test('an unknown method returns a rejected promise with the JSON-RPC error message', async () => {
  const client = spawnFixtureClient();
  try {
    await assert.rejects(() => client.request('nonexistent/method', {}), /Method not found/);
  } finally {
    client.dispose();
  }
});

test('process exit rejects any still-pending request', async () => {
  const client = spawnFixtureClient();
  const pending = client.request('initialize', {}).catch((err: Error) => err);
  client.dispose();
  const result = await pending;
  assert.ok(result instanceof Error);
});

test('spawn passes an explicit cwd through to the child process — never defaults to "/"', async () => {
  const { mkdtemp, rm, realpath } = await import('node:fs/promises');
  const { tmpdir } = await import('node:os');
  const { join } = await import('node:path');
  const dir = await realpath(await mkdtemp(join(tmpdir(), 'orpheus-spawn-cwd-')));
  const client = new JsonRpcClient();
  client.spawn(process.execPath, ['--experimental-strip-types', fixturePath], process.env, dir);
  try {
    const result = await client.request<{ cwd: string }>('test/inspect', {});
    assert.equal(await realpath(result.cwd), dir);
  } finally {
    await client.close();
    await rm(dir, { recursive: true, force: true });
  }
});

test('dynamic tools without experimentalApi reproduce the runtime -32600 error', async () => {
  const client = spawnFixtureClient();
  try {
    await client.request('initialize', { clientInfo: { name: 'test', version: '1' } });
    client.notify('initialized');
    await assert.rejects(
      client.request('thread/start', { dynamicTools: [] }),
      /error -32600: thread\/start.dynamicTools requires experimentalApi capability/,
    );
  } finally {
    client.dispose();
  }
});

test('configured protocol timeout rejects a stalled request and releases the pending client', async () => {
  const client = spawnFixtureClient();
  client.requestTimeoutMs = 20;
  try {
    await assert.rejects(client.request('test/stall'), /protocol request timed out/);
  } finally {
    client.dispose();
  }
});
