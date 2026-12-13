import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CodexAdapterRegistry } from '../../../src/providers/codex/codexAdapterRegistry.ts';
import { CodexCredentialStore } from '../../../src/accounts/codexCredentialStore.ts';
import type { SecretStore } from '../../../src/accounts/secretStore.types.ts';
import type { CodexAdapter } from '../../../src/providers/codex/codexAdapter.ts';

function createFakeSecretStore(): SecretStore {
  const map = new Map<string, string>();
  return {
    async get(key) {
      return map.get(key);
    },
    async store(key, value) {
      map.set(key, value);
    },
    async delete(key) {
      map.delete(key);
    },
  };
}

function createFakeAdapter(connectCalls: string[]): CodexAdapter {
  return {
    capabilities: {
      cancel: true,
      resumeSession: true,
      requestCompaction: true,
      readQuota: true,
      resolvePermissionRequest: true,
    },
    async connect() {
      connectCalls.push('connect');
    },
    async submitPrompt() {
      return { threadRef: 'thread-1' };
    },
    async *streamResponse() {},
    async cancel() {},
    async resumeSession() {},
    async requestCompaction() {},
    async readQuota() {
      return undefined;
    },
    async resolvePermissionRequest() {},
    dispose() {},
  } as unknown as CodexAdapter;
}

test('ensureConnected loads credentials, connects once, and caches the adapter', async () => {
  const credentials = new CodexCredentialStore(createFakeSecretStore());
  await credentials.save('acc-1', {
    accessToken: 'at',
    refreshToken: 'rt',
    expiresAt: 1,
    clientId: 'c',
  });

  const connectCalls: string[] = [];
  const registry = new CodexAdapterRegistry(credentials, () => createFakeAdapter(connectCalls));

  const [a, b] = await Promise.all([
    registry.ensureConnected('acc-1'),
    registry.ensureConnected('acc-1'),
  ]);

  assert.equal(a, b);
  assert.equal(connectCalls.length, 1);
  assert.equal(registry.resolve('acc-1'), a);
});

test('ensureConnected throws a clear error when no credentials are stored', async () => {
  const credentials = new CodexCredentialStore(createFakeSecretStore());
  const registry = new CodexAdapterRegistry(credentials, () => createFakeAdapter([]));
  await assert.rejects(() => registry.ensureConnected('missing'), /No stored Codex credentials/);
});

test('resolve throws before a connection has been established', () => {
  const credentials = new CodexCredentialStore(createFakeSecretStore());
  const registry = new CodexAdapterRegistry(credentials, () => createFakeAdapter([]));
  assert.throws(() => registry.resolve('acc-1'), /not connected/);
});

test('disconnect disposes and removes the cached adapter', async () => {
  const credentials = new CodexCredentialStore(createFakeSecretStore());
  await credentials.save('acc-1', {
    accessToken: 'at',
    refreshToken: 'rt',
    expiresAt: 1,
    clientId: 'c',
  });
  const disposeCalls: string[] = [];
  const registry = new CodexAdapterRegistry(credentials, () => {
    const adapter = createFakeAdapter([]);
    adapter.dispose = () => disposeCalls.push('dispose');
    return adapter;
  });

  await registry.ensureConnected('acc-1');
  registry.disconnect('acc-1');

  assert.equal(disposeCalls.length, 1);
  assert.throws(() => registry.resolve('acc-1'));
});

test('disposeAll disposes every cached adapter', async () => {
  const credentials = new CodexCredentialStore(createFakeSecretStore());
  await credentials.save('acc-1', {
    accessToken: 'a1',
    refreshToken: 'r',
    expiresAt: 1,
    clientId: 'c',
  });
  await credentials.save('acc-2', {
    accessToken: 'a2',
    refreshToken: 'r',
    expiresAt: 1,
    clientId: 'c',
  });
  const disposeCalls: string[] = [];
  const registry = new CodexAdapterRegistry(credentials, () => {
    const adapter = createFakeAdapter([]);
    adapter.dispose = () => disposeCalls.push('dispose');
    return adapter;
  });

  await registry.ensureConnected('acc-1');
  await registry.ensureConnected('acc-2');
  registry.disposeAll();

  assert.equal(disposeCalls.length, 2);
});
