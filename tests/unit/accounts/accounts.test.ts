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
