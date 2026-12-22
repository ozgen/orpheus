import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { FileStorage } from '../../../src/storage/storage.ts';
import { AccountStore } from '../../../src/accounts/accounts.ts';

async function withTempStorage(fn: (storage: FileStorage) => Promise<void>): Promise<void> {
  const dir = await mkdtemp(join(tmpdir(), 'orpheus-test-'));
  try {
    await fn(new FileStorage(dir));
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

test('rename updates the label and preserves the rest of the account', async () => {
  await withTempStorage(async (storage) => {
    const accounts = new AccountStore(storage);
    await accounts.create({
      id: 'acc-1',
      provider: 'codex',
      label: 'Old name',
      credentialHandle: {},
    });

    await accounts.rename('acc-1', 'New name');

    const updated = await accounts.get('acc-1');
    assert.equal(updated?.label, 'New name');
    assert.equal(updated?.provider, 'codex');
  });
});

test('rename throws for an unknown account id', async () => {
  await withTempStorage(async (storage) => {
    const accounts = new AccountStore(storage);
    await assert.rejects(() => accounts.rename('missing', 'New name'), /Unknown account/);
  });
});

test('migrateCodexToNative switches a Codex account to native authentication in place, preserving id and label', async () => {
  await withTempStorage(async (storage) => {
    const accounts = new AccountStore(storage);
    await accounts.create({
      id: 'acc-1',
      provider: 'codex',
      label: 'Old ChatGPT Account',
      credentialHandle: {},
    });

    const identity = { userId: 'user-1', accountId: 'workspace-1' };
    await accounts.migrateCodexToNative('acc-1', identity);

    const migrated = await accounts.get('acc-1');
    assert.equal(migrated?.id, 'acc-1');
    assert.equal(migrated?.label, 'Old ChatGPT Account');
    assert.equal(migrated?.provider, 'codex');
    assert.equal(migrated?.authenticationMethod, 'native');
    assert.deepEqual(migrated?.nativeIdentity, identity);
  });
});

test('migrateCodexToNative throws for an unknown account id', async () => {
  await withTempStorage(async (storage) => {
    const accounts = new AccountStore(storage);
    await assert.rejects(
      () => accounts.migrateCodexToNative('missing', { userId: 'u', accountId: 'w' }),
      /Unknown account/,
    );
  });
});

test('migrateCodexToNative refuses a non-Codex account', async () => {
  await withTempStorage(async (storage) => {
    const accounts = new AccountStore(storage);
    await accounts.create({
      id: 'acc-1',
      provider: 'claude',
      label: 'Claude',
      credentialHandle: {},
    });
    await assert.rejects(
      () => accounts.migrateCodexToNative('acc-1', { userId: 'u', accountId: 'w' }),
      /Only Codex accounts/,
    );
  });
});

test('migrateCodexToNative runs through beforeSecurityChange like other security-relevant account writes', async () => {
  await withTempStorage(async (storage) => {
    const accounts = new AccountStore(storage);
    await accounts.create({
      id: 'acc-1',
      provider: 'codex',
      label: 'Old ChatGPT Account',
      credentialHandle: {},
    });
    const reasons: string[] = [];
    accounts.beforeSecurityChange = async (id, reason) => {
      reasons.push(`${id}:${reason}`);
      return () => {};
    };
    await accounts.migrateCodexToNative('acc-1', { userId: 'u', accountId: 'w' });
    assert.deepEqual(reasons, ['acc-1:Codex account migrated from SIWC to native authentication']);
  });
});
