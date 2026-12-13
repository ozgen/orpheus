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
    const { threadId } = await client.request<{ threadId: string }>('thread/start', {});
    const deltas: string[] = [];
    const done = new Promise<void>((resolve) => {
      client.on('turn/output_delta', (params: { delta: string }) => deltas.push(params.delta));
      client.on('turn/completed', () => resolve());
    });

    await client.request('turn/start', { threadId });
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
