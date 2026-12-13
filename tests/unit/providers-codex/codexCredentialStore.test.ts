import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CodexCredentialStore } from '../../../src/accounts/codexCredentialStore.ts';
import type { SecretStore } from '../../../src/accounts/secretStore.types.ts';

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

test('save then load round-trips tokens for one account', async () => {
  const store = new CodexCredentialStore(createFakeSecretStore());
  await store.save('acc-1', {
    accessToken: 'at',
    refreshToken: 'rt',
    expiresAt: 123,
    clientId: 'client-1',
  });

  const loaded = await store.load('acc-1');
  assert.deepEqual(loaded, {
    accessToken: 'at',
    refreshToken: 'rt',
    expiresAt: 123,
    clientId: 'client-1',
  });
});

test('load returns undefined for an account with no stored tokens', async () => {
  const store = new CodexCredentialStore(createFakeSecretStore());
  assert.equal(await store.load('missing'), undefined);
});

test('delete removes the stored tokens', async () => {
  const store = new CodexCredentialStore(createFakeSecretStore());
  await store.save('acc-1', { accessToken: 'at', refreshToken: 'rt', expiresAt: 1, clientId: 'c' });
  await store.delete('acc-1');
  assert.equal(await store.load('acc-1'), undefined);
});

test('two accounts stay isolated from each other', async () => {
  const store = new CodexCredentialStore(createFakeSecretStore());
  await store.save('acc-1', { accessToken: 'a1', refreshToken: 'r1', expiresAt: 1, clientId: 'c' });
  await store.save('acc-2', { accessToken: 'a2', refreshToken: 'r2', expiresAt: 2, clientId: 'c' });

  assert.equal((await store.load('acc-1'))?.accessToken, 'a1');
  assert.equal((await store.load('acc-2'))?.accessToken, 'a2');
});
